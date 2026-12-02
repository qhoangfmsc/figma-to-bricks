#!/usr/bin/env node
// ONE template. Desktop URL in, a Bricks template out. The other URLs are that frame at the other widths.
// A blank slot is skipped. Nothing here assembles a WordPress page (that is process/auto.mjs).
//
//   node process/template.mjs read --desktop URL [--widescreen URL] [--tablet URL] [--landscape URL] [--mobile URL]
//   node process/template.mjs build --desktop URL --answers '<json>'
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveWorkspace, startSession, useLatestSession } from './modules/common/workspace.mjs';
import { parseFigmaUrl } from './modules/read-figma/url.mjs';
import { fetchStep } from './modules/build-steps/01-fetch.mjs';
import { treeStep } from './modules/build-steps/02-tree.mjs';
import { detectStep } from './modules/build-steps/03-detect.mjs';
import { decide, writeDecisionReport } from './modules/missing-content/decide/index.mjs';
import { discoverFormErrors } from './modules/read-figma/discover.mjs';
import { signOff } from './modules/sign-off/index.mjs';
import { figmaGet, enableRunCache, refreshRunCache } from './modules/read-figma/api.mjs';
import { groupQuestions, GROUPS, keyOf, figmaLink, applyAnswers, shareAccordionAnswers } from './modules/missing-content/index.mjs';
import { attachWidgetData } from './modules/write-bricks/components/price-data.mjs';
import { attachCompareData } from './modules/write-bricks/components/compare-data.mjs';
import { readServicePrice, readCompareTable } from './modules/write-bricks/bridge.mjs';
import { resolvePlan } from './modules/missing-content/choices.mjs';
import { runLines } from './modules/common/spawn-lines.mjs';
import { parseFrameInput, SLOTS } from './modules/build-steps/template/frames.mjs';
import { sectionBlocks } from './modules/build-steps/template/parts.mjs';
import { templatePlanPath, writeTemplatePlan } from './modules/build-steps/template/plan-doc.mjs';
import { PLAN_MODEL, applyAiLook, carryPicture, holdForPicture, lookReport, saveSectionShot, writeLook } from './modules/build-steps/template/look.mjs';
import { recheckAttrs } from './modules/build-steps/template/recheck-attrs.mjs';
import { reviewFrame } from './modules/build-steps/template/review.mjs';
import { attachFilledFrames } from './modules/build-steps/template/filled.mjs';
import { outcomeOf, readyForUser } from './modules/build-steps/template/outcome.mjs';
import { requireSiteEnv } from './modules/common/env.mjs';
import { need } from './modules/common/env.mjs';
import { bridge } from './modules/write-bricks/bridge.mjs';
import { frontendCheckUrl } from './modules/build-steps/07-verify.mjs';
import { writeSourceCheck } from './modules/maintenance/source-check.mjs';
import { auditAndReport } from './modules/breakpoints/intent/report.mjs';

import { contentLost, framesToRemedy, missingCount, remedyHelped } from './modules/breakpoints/remedy.mjs';
import { diagnoseOverflow, plan as overflowPlan } from './modules/visual-check/overflow.mjs';

const ROUNDS = 3;
const CONFIRMED = /^(có|co|yes)$/i;

export function planIsConfirmed(dir) {
  const file = templatePlanPath(dir);
  if (!existsSync(file)) return false;
  const flag = /^Xác nhận:[ \t]*(.*)$/m.exec(readFileSync(file, 'utf8'))?.[1] ?? '';
  return CONFIRMED.test(flag.trim());
}

function clearPlanConfirmation(dir) {
  const file = templatePlanPath(dir);
  if (!existsSync(file)) return;
  const text = readFileSync(file, 'utf8');
  if (!/^Xác nhận:/m.test(text)) return;
  writeFileSync(file, text.replace(/^Xác nhận:[ \t]*.*$/m, 'Xác nhận: không'));
}
const runner = join(dirname(new URL(import.meta.url).pathname), 'run.mjs');

function bricksHash(base) {
  if (!base.has('bricks.json')) return '';
  return createHash('sha1').update(readFileSync(base.file('bricks.json'))).digest('hex');
}

function measuredFrames(base, responsive, verified) {
  const frames = [{ key: 'desktop', verify: verified && base.has('verify.json') ? base.readJson('verify.json') : null }];
  for (const v of responsive.variants) {
    const file = `verify.${v.key}.json`;
    frames.push({ key: v.key, verify: verified && base.has(file) ? base.readJson(file) : null });
  }
  return frames;
}

export function readFlag(args, name) {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
  return '';
}

async function prepareFrame(url, { variant, formErrors }) {
  const ws = await fetchStep(url);
  treeStep(ws.dir);
  const prev = ws.readJson('detections.json', null);
  if (prev) {
    prev.components = prev.components.filter((c) => !String(c.note ?? '').startsWith('autopilot'));
    ws.writeJson('detections.json', prev);
  }
  detectStep(ws.dir);
  const measured = ws.readJson('detections.json');
  holdForPicture(measured.components);
  ws.writeJson('detections.json', measured);
  return { ws, result: { questions: [], designer: [], decisions: [], needs: [] } };
}

function frameWidth(ws) {
  const box = ws.readJson('tree.json').box;
  return box?.w ?? null;
}

// look and build work in the session the owner just read (the newest one with this desktop frame). A session is never found by an older run.
function enterSession(desktopUrl) {
  const ref = parseFigmaUrl(desktopUrl);
  if (!useLatestSession(ref.fileKey, ref.nodeId)) throw new Error('Chưa có lần read nào cho frame này. Chạy read trước (mỗi template mới là một lần read mới).');
}

export async function readTemplate(frames, { log = () => {} } = {}) {
  enableRunCache();
  const desktop = frames.desktop;
  // Every read is a new template made from Figma alone: a new folder history/{timestamp}-{name}, nothing carried from an older one.
  const node = (await figmaGet(`/v1/files/${desktop.fileKey}/nodes?ids=${encodeURIComponent(desktop.nodeId)}&depth=1`)).nodes?.[desktop.nodeId]?.document;
  log(`Phiên mới: ${startSession(node?.name ?? desktop.nodeId)}`);
  await refreshRunCache(desktop.fileKey);
  let formErrors = {};
  try {
    formErrors = await discoverFormErrors(desktop.fileKey, desktop.nodeId);
  } catch (e) {
    log(`Không đọc được error message cạnh frame: ${e.message}`);
  }
  const designName = (await figmaGet(`/v1/files/${desktop.fileKey}?depth=1`)).name;
  const prepared = {};
  for (const slot of SLOTS) {
    const frame = frames[slot.id];
    if (!frame) continue;
    log(`Đọc ${frame.label} ${frame.nodeId}`);
    prepared[slot.id] = await prepareFrame(frame.url, { variant: slot.id !== 'desktop', formErrors: slot.id === 'desktop' ? formErrors : {} });
    log(`${frame.label}: ${prepared[slot.id].ws.readJson('tree.json').name} ${frameWidth(prepared[slot.id].ws) ?? '?'}px`);
  }
  const base = prepared.desktop.ws;
  const tree = base.readJson('tree.json');
  const title = `${designName} - ${tree.name}`;
  const ov = base.readJson('overrides.json', {});
  ov.template = { ...(ov.template ?? {}), title, reason: 'naming convention: "<design name> - <section>"' };
  base.writeJson('overrides.json', ov);
  const variants = SLOTS.filter((slot) => slot.id !== 'desktop' && prepared[slot.id]).map((slot) => {
    const width = frameWidth(prepared[slot.id].ws);
    if (!Number.isFinite(width)) throw new Error(`${slot.label}: không đọc được bề rộng của khung.`);
    return {
      key: slot.key,
      ...(slot.wide ? { minWidth: Math.round(width) } : { maxWidth: slot.maxWidth }),
      workspace: relative(dirname(base.dir), prepared[slot.id].ws.dir),
      width,
    };
  });
  base.writeJson('responsive.json', {
    note: 'breakpoint frames pasted on /generate-template-from-figma (process/template.mjs). A blank slot is not a variant. Widescreen is min-width from that frame\'s width.',
    variants: variants.map(({ width, ...v }) => v),
  });
  base.writeJson('context.json', { bg: { base: null } });
  const det = base.readJson('detections.json');
  const questions = planQuestions(prepared.desktop.result.questions, desktop.fileKey);
  const parts = [];
  const blocks = sectionBlocks(tree, desktop.fileKey);
  const repeats = [];
  const open = [];
  const typeQuestion = questions.find((q) => q.group === 'type');
  let shot = { shot: '', shotError: '' };
  try {
    const version = base.readJson('raw.json', {}).version ?? null;
    shot = await saveSectionShot(base, desktop.fileKey, tree.id, version);
  } catch (e) {
    shot = { shot: '', shotError: e.message };
    log(`Không chụp được ảnh section: ${e.message}`);
  }
  const look = writeLook(base, det.components, shot);
  const shown = {
    title,
    name: tree.name,
    width: frameWidth(base),
    variants: variants.map((v) => ({ label: SLOTS.find((s) => s.key === v.key)?.label ?? v.key, width: v.width })),
    parts,
    blocks,
    fileKey: desktop.fileKey,
    questions,
    open: [],
    repeats: [],
    templateType: {
      key: typeQuestion ? keyOf('type', typeQuestion.node) : `type:${tree.id}`,
      value: typeQuestion?.value || 'section',
      reason: typeQuestion?.label || '',
    },
    look: lookReport(look),
  };
  base.writeJson(PLAN_MODEL, shown);
  const planFile = writeTemplatePlan(base.dir, shown);
  log(`Plan: ${planFile}`);
  return {
    fileKey: desktop.fileKey,
    nodeId: desktop.nodeId,
    url: desktop.url,
    designName,
    title,
    name: tree.name,
    width: frameWidth(base),
    dir: base.dir,
    planFile,
    becomes: 'chờ ảnh',
    questions,
    parts,
    repeats,
    open,
    variants: variants.map((v) => ({ key: v.key, width: v.width })),
    designer: [...new Set(prepared.desktop.result.designer)],
  };
}

function planQuestions(raw, fileKey) {
  return groupQuestions(raw ?? []).filter((group) => group.group !== 'confirm').flatMap((group) => group.items.map((item) => ({
    group: group.group,
    title: GROUPS[group.group].title(1).replace(/ 1 /, ' '),
    summary: GROUPS[group.group].summary,
    node: item.node,
    label: item.label,
    key: item.key || keyOf(group.group, item.node),
    value: item.value != null && item.value !== '' ? String(item.value) : (GROUPS[group.group].value ?? ''),
    figma: figmaLink(fileKey, item.node),
  })));
}

export function recordLook(desktopUrl, groups) {
  enterSession(desktopUrl);
  const base = resolveWorkspace(desktopUrl);
  const shown = applyAiLook(base, groups);
  const asked = decide(base, { namedOnly: true });
  writeDecisionReport(base, asked, base.readJson('tree.json').name);
  shown.questions = planQuestions(asked.questions, shown.fileKey);
  base.writeJson(PLAN_MODEL, shown);
  const planFile = writeTemplatePlan(base.dir, shown);
  return { planFile, ready: shown.look.ready === true };
}

export async function buildTemplate(desktopUrl, answers, { log = () => {} } = {}) {
  enterSession(desktopUrl);
  const base = resolveWorkspace(desktopUrl);
  if (!base.has('tree.json')) throw new Error('Chưa đọc Figma. Chạy read trước.');
  if (base.has('look.json') && !lookReport(base.readJson('look.json')).ready) {
    throw new Error('Plan chưa đủ chứng cứ. Ảnh phải được đọc trước khi xây dựng.');
  }
  if (!planIsConfirmed(base.dir)) {
    throw new Error('Plan chưa được xác nhận. Đổi dòng Xác nhận thành có rồi mới xây dựng.');
  }
  carryPicture(base);
  const stored = base.has('choices.json') ? base.readJson('choices.json') : {};
  const { ready, open } = resolvePlan(answers ?? {}, stored, (group) => GROUPS[group]?.value ?? '');
  if (open.length) {
    const err = new Error(open.map((row) => `${row.key}: "${row.text}" chưa có choice`).join('\n'));
    err.open = open;
    throw err;
  }
  const applied = applyAnswers(base, ready);
  const priceErrors = await attachWidgetData(base, readServicePrice);
  if (priceErrors.length) throw new Error(priceErrors.join('\n'));
  const compareErrors = await attachCompareData(base, readCompareTable);
  if (compareErrors.length) throw new Error(compareErrors.join('\n'));
  const shared = shareAccordionAnswers(base);
  log(`Đã gắn ${applied.applied.length} giá trị${shared.copied ? `, chép ${shared.copied} nội dung sang khung khác` : ''}`);
  await attachFilledFrames(base, { log });
  const note = 'the owner set Xác nhận: có in plan.md';
  const responsive = base.readJson('responsive.json', { variants: [] });
  const variants = responsive.variants.map((v) => resolveWorkspace(join(dirname(base.dir), v.workspace)));
  for (const variant of variants) {
    await attachFilledFrames(variant, { log });
    signOff(variant, { by: 'owner (chat)', note });
  }
  signOff(base, { by: 'owner (chat)', note });
  const pipe = (args) => runLines('node', [runner, desktopUrl, ...args, '--no-cross'], (line) => {
    if (line.trim()) log(line.trim().slice(0, 180));
  });
  // Create, upload, check. A heavy miss rebuilds this template only and checks again.
  // The same file is not uploaded a second time: another check would see the same result.
  let frames = [];
  let seen = '';
  let verifyStatus = 0;
  let phoneChecks = [];
  for (let round = 1; round <= ROUNDS; round++) {
    if (round > 1) {
      log('Kiểm tra còn lệch. Dựng lại đúng template này từ quyết định đã chốt.');
      const built = await pipe(['--only=build']);
      if (built.status) throw new Error(`${built.stderr}\n${built.stdout}`.trim().slice(-800) || 'Chưa sửa được template.');
      const next = bricksHash(base);
      if (next === seen) {
        log('Template không đổi sau khi sửa. Dừng vòng kiểm tra.');
        break;
      }
    } else {
      log('Đang tạo template, đẩy lên WordPress và kiểm tra.');
    }
    const run = await pipe([round === 1 ? '--from=export' : '--from=push']);
    verifyStatus = run.status;
    const stateNow = base.readJson('state.json', {});
    const outcome = outcomeOf({ status: run.status, stdout: run.stdout, stderr: run.stderr, templateId: stateNow.templateId });
    if (!outcome.ok) throw outcome.error;
    seen = bricksHash(base);
    frames = measuredFrames(base, responsive, outcome.verified);
    // Render the pushed template at every audited width and list what breaks. Report only: nothing is repaired from it and nothing is read back.
    const preview = await bridge('POST', `/preview/${stateNow.templateId}`);
    const audited = await auditAndReport(base, frontendCheckUrl(preview.url, need('WP_URL')));
    log(`Bộ đo responsive: ${audited.total} lỗi ở ${Object.keys(audited.result).length} độ rộng (chỉ báo cáo, không tự sửa).`);
    phoneChecks = audited.phone;
    log(`Điện thoại bắt buộc: ${phoneChecks.map((p) => `${p.size} ${p.issues} lỗi`).join(', ')}.`);
    if (readyForUser(frames)) break;
    if (round === 1) {
      const repaired = recheckAttrs(base);
      log(repaired.fixed
        ? `Đã ghi ${repaired.fixed} attribute Figma còn thiếu vào style của element.`
        : 'Lệch không phải attribute style còn thiếu. Custom CSS chỉ giữ chỗ element không có control.');
    }
  }
  if (!readyForUser(frames)) log('Đã kiểm tra và sửa template này. Link là bản vừa kiểm tra.');
  // Lost content at a breakpoint is a severe miss, not a style gap. Try the data remedy (responsive.json `whole: true`: the frame is built by itself)
  // once per frame, keep it only when the frame shows more of Figma's text and no other frame shows less, else put the file back. Both runs are of this build.
  const remedies = [];
  for (const target of framesToRemedy(frames, responsive.variants)) {
    const before = frames;
    const cfg = base.readJson('responsive.json', { variants: [] });
    const entry = cfg.variants.find((v) => v.key === target.key);
    if (!entry) continue;
    entry.whole = true;
    base.writeJson('responsive.json', cfg);
    log(`Mất nội dung ở ${target.key} (${missingCount(target)} chữ Figma không hiện). Thử whole: true cho khung này.`);
    const runWith = async () => {
      const built = await pipe(['--only=build']);
      if (built.status) throw new Error(`${built.stderr}\n${built.stdout}`.trim().slice(-800) || 'Chưa sửa được template.');
      const run = await pipe(['--from=push']);
      const outcome = outcomeOf({ status: run.status, stdout: run.stdout, stderr: run.stderr, templateId: base.readJson('state.json', {}).templateId });
      if (!outcome.ok) throw outcome.error;
      verifyStatus = run.status;
      return measuredFrames(base, cfg, outcome.verified);
    };
    const after = await runWith();
    const kept = remedyHelped(before, after, target.key);
    remedies.push({ key: target.key, flag: 'whole', kept, missingBefore: missingCount(target), missingAfter: missingCount(after.find((f) => f.key === target.key)) });
    if (kept) {
      frames = after;
      log(`whole: true giữ lại: ${target.key} còn thiếu ${remedies.at(-1).missingAfter} chữ (trước ${remedies.at(-1).missingBefore}).`);
    } else {
      delete entry.whole;
      base.writeJson('responsive.json', cfg);
      log(`whole: true không giúp ${target.key}. Bỏ cờ và dựng lại như trước.`);
      frames = await runWith();
    }
  }
  // Horizontal overflow of this build's render: detect at several widths, judge intended or not, name the cause, and where the cause is clear write the
  // remedy into overrides.json, build again and keep it only when fewer unintended overflows remain. Evidence is this render only.
  const overflowWidths = [320, 375, 425, 768, 991, 992, 1024, 1100, 1280, 1440];
  const previewOf = async () => frontendCheckUrl((await bridge('POST', `/preview/${base.readJson('state.json', {}).templateId}`)).url, need('WP_URL'));
  const overflowNow = async () => overflowPlan(await diagnoseOverflow(await previewOf(), overflowWidths));
  const spaces = () => [{ ws: base, map: base.readJson('mapping.json', {}) }, ...responsive.variants.map((v) => ({ ws: resolveWorkspace(join(dirname(base.dir), v.workspace)), map: base.readJson(`mapping.${v.key}.json`, {}) }))];
  const writeFixes = (fixes, on) => {
    for (const f of fixes) {
      for (const sp of spaces()) {
        const node = Object.entries(sp.map).find(([, m]) => m?.bricksId === f.id)?.[0];
        if (!node) continue;
        const ov = sp.ws.readJson('overrides.json', { nodes: {} });
        ov.nodes ??= {};
        const cur = (ov.nodes[node] ??= {});
        if (on) {
          cur.settings = { ...(cur.settings ?? {}), ...f.settings };
          cur.reason ??= `overflow repair (this build's render): ${Object.keys(f.settings).join(', ')} so the element shrinks inside its parent instead of pushing past the screen. Not a number Figma draws.`;
        } else {
          for (const k of Object.keys(f.settings)) delete cur.settings?.[k];
          if (cur.settings && !Object.keys(cur.settings).length) delete cur.settings;
          if (!cur.settings && !Object.keys(cur).filter((k) => k !== 'reason').length) delete ov.nodes[node];
        }
        sp.ws.writeJson('overrides.json', ov);
        break;
      }
    }
  };
  let overflow = await overflowNow();
  const overflowRepairs = [];
  if (overflow.fixes.length) {
    const before = overflow;
    log(`Tràn ngang không cố ý: ${before.lines.map((x) => `${x.id}@${x.width}px (${x.cause})`).slice(0, 8).join(', ')}. Thử khắc phục ${before.fixes.length} phần tử.`);
    writeFixes(before.fixes, true);
    const built = await pipe(['--only=build']);
    if (built.status) throw new Error(`${built.stderr}\n${built.stdout}`.trim().slice(-800) || 'Chưa sửa được template.');
    const run = await pipe(['--from=push']);
    const outcome = outcomeOf({ status: run.status, stdout: run.stdout, stderr: run.stderr, templateId: base.readJson('state.json', {}).templateId });
    if (!outcome.ok) throw outcome.error;
    verifyStatus = run.status;
    frames = measuredFrames(base, base.readJson('responsive.json', { variants: [] }), outcome.verified);
    overflow = await overflowNow();
    const kept = overflow.lines.length < before.lines.length;
    overflowRepairs.push({ fixes: before.fixes, kept, before: before.lines.length, after: overflow.lines.length });
    if (kept) log(`Khắc phục tràn ngang giữ lại: còn ${overflow.lines.length} (trước ${before.lines.length}).`);
    else {
      writeFixes(before.fixes, false);
      log('Khắc phục tràn ngang không giúp. Bỏ và dựng lại như trước.');
      const rebuilt = await pipe(['--only=build']);
      if (rebuilt.status) throw new Error(`${rebuilt.stderr}\n${rebuilt.stdout}`.trim().slice(-800) || 'Chưa sửa được template.');
      const again = await pipe(['--from=push']);
      const outcome2 = outcomeOf({ status: again.status, stdout: again.stdout, stderr: again.stderr, templateId: base.readJson('state.json', {}).templateId });
      if (!outcome2.ok) throw outcome2.error;
      verifyStatus = again.status;
      frames = measuredFrames(base, base.readJson('responsive.json', { variants: [] }), outcome2.verified);
      overflow = await overflowNow();
    }
  }
  if (overflow.lines.length) log(`TRÀN NGANG còn lại: ${overflow.lines.map((x) => `${x.id}@${x.width}px (${x.cause})`).slice(0, 8).join(', ')}.`);
  const lost = contentLost(frames);
  if (lost.length) log(`MẤT NỘI DUNG: ${lost.map((x) => `${x.key} thiếu ${x.missing}/${x.total} chữ`).join('; ')}. Template CHƯA đạt.`);
  // Source check: every size in the template must come from Figma. Listed in source-check.md, never hidden.
  const sourceCheck = writeSourceCheck(base.dir);
  if (sourceCheck.unsourced != null) log(sourceCheck.unsourced ? `Kiểm nguồn Figma: ${sourceCheck.unsourced} giá trị không có trong Figma (xem source-check.md).` : 'Kiểm nguồn Figma: mọi kích thước đều có trong Figma.');
  clearPlanConfirmation(base.dir);
  const state = base.readJson('state.json', {});
  return {
    templateId: state.templateId,
    builderUrl: state.builderUrl,
    title: base.readJson('overrides.json', {}).template?.title ?? base.readJson('tree.json').name,
    frames: frames.map((f) => ({
      key: f.key,
      verdict: f.verify?.verdict ?? null,
      look: f.verify ? Math.round(f.verify.visualMean * 100) / 100 : null,
      review: reviewFrame(f.verify, f.key),
    })),
    phoneChecks,
    sourceCheck: { unsourced: sourceCheck.unsourced, file: sourceCheck.file },
    contentLost: lost,
    remedies,
    overflow: { remaining: overflow.lines, repairs: overflowRepairs },
    verifyStatus,
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try { requireSiteEnv(); } catch (e) { console.error(e.message); process.exit(1); }
  const args = process.argv.slice(2);
  const cmd = args[0];
  const input = { desktop: readFlag(args, 'desktop'), widescreen: readFlag(args, 'widescreen'), tablet: readFlag(args, 'tablet'), landscape: readFlag(args, 'landscape'), mobile: readFlag(args, 'mobile') };
  const parsed = parseFrameInput(input);
  if (!cmd || !parsed.ok) {
    if (!parsed.ok) for (const e of parsed.errors) console.error(e);
    console.error('usage: node process/template.mjs read|look|build --desktop URL [--widescreen URL] [--tablet URL] [--landscape URL] [--mobile URL] [--answers JSON] [--ai file]');
    process.exit(1);
  }
  const log = (line) => console.log(line);
  try {
    if (cmd === 'read') {
      console.log(JSON.stringify(await readTemplate(parsed.frames, { log }), null, 2));
    } else if (cmd === 'look') {
      const file = readFlag(args, 'ai');
      if (!file) throw new Error('thiếu --ai <file json>');
      console.log(JSON.stringify(recordLook(parsed.frames.desktop.url, JSON.parse(readFileSync(file, 'utf8'))), null, 2));
    } else if (cmd === 'build') {
      const raw = readFlag(args, 'answers');
      const answers = raw ? JSON.parse(raw) : {};
      console.log(JSON.stringify(await buildTemplate(parsed.frames.desktop.url, answers, { log }), null, 2));
    } else {
      throw new Error(`unknown command ${cmd}`);
    }
  } catch (e) {
    console.error(e.problems ? e.problems.join('\n') : e.message);
    process.exit(1);
  }
}
