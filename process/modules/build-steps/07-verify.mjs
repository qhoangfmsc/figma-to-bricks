#!/usr/bin/env node
// STEP 7  Check the REAL render against Figma, with headless Playwright on this machine (qa.mjs, visual-check/check.mjs). The page is WP_URL.
//   node process/modules/build-steps/07-verify.mjs <figma-url | workspace-dir> [--tol=1] [--no-cross]
// One run renders the template at the width of every Figma frame (the base frame and each breakpoint variant of responsive.json), in a frozen,
// animation-free page, and checks per frame:
//   boxes      every mapped node: position / size relative to the root and the CSS values the tree demands (tolerance 1px, never loosened)
//   look       the screenshot against Figma's own render of that frame, region by region (a missing text, a wrong crop or a covered layer fails here)
//   covered    every text / button / image must be the element on top at its own center
//   overflow   no horizontal scroll at the frame's width, and at 991 / 767 / 320 when that band had no pasted frame (text stays inside too)
//   weight     images the page really downloads stay inside the budget (qa/budgets.json); an image hidden by CSS must not be downloaded
//   engines    the base frame again in WebKit and Firefox, compared with Chromium
// Writes verify.md / verify.png / verify.diff.png / verify.json (base) and verify.<key>.* (variants). Exit 1 on any mismatch.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { resolveWorkspace } from '../common/workspace.mjs';
import { requireSignOff } from '../sign-off/index.mjs';
import { bridge } from '../write-bricks/bridge.mjs';
import { runQa } from '../common/qa.mjs';
import { tierOf, TIER_NAME, verdictOf } from '../common/severity.mjs';
import { settleMeasuredRows } from '../visual-check/settle.mjs';
import { computeStates, fingerprintOf, frameDone, summarize } from '../common/node-state.mjs';
import { download, getRenders } from '../read-figma/api.mjs';
import { screensToProve } from '../breakpoints/phone.mjs';
import { frameCoverage } from '../visual-check/coverage.mjs';
import { need, requireSiteEnv } from '../common/env.mjs';

// View on frontend is the template path plus bricks_preview. The host is the WP_URL in .env.
export function frontendCheckUrl(permalink, site) {
  if (!site) throw new Error('Missing WP_URL. Set WP_URL in .env to the site you are on.');
  const page = new URL(permalink);
  const home = new URL(site);
  page.protocol = home.protocol;
  page.hostname = home.hostname;
  page.port = home.port;
  if (page.searchParams.get('bricks') === 'run' || page.searchParams.has('brickspreview')) {
    throw new Error('Check URL is the Bricks editor. Compare View on frontend.');
  }
  if (!page.searchParams.get('bricks_preview')) {
    throw new Error('Check URL is not View on frontend. It needs bricks_preview.');
  }
  return page.toString();
}

export function externalCssUrl(origin, fileName) {
  if (!origin) throw new Error('Missing WP_URL. Set WP_URL in .env to the site you are on.');
  return `${String(origin).replace(/\/$/, '')}/wp-content/uploads/bricks/css/${fileName}`;
}

export function externalCssReady(css) {
  return css?.css_loading === 'file' && !!css.generated && !!css.file_name;
}

const BUDGETS = JSON.parse(readFileSync(new URL('../visual-check/budgets.json', import.meta.url), 'utf8'));
const FREEZE = '2026-10-27T03:00:00Z'; // fixed "now": the live countdown renders the same numbers on every run
const overlaps = (c, b) => Math.min(c.x + c.w, b.x + b.w) - Math.max(c.x, b.x) > 0 && Math.min(c.y + c.h, b.y + b.h) - Math.max(c.y, b.y) > 0;
function partsLine(visual, limit, items) {
  if (!visual) return '**Từng phần:** chưa có ảnh Figma để so';
  const off = visual.cells.filter((c) => c.diff > limit);
  if (!off.length) return '**Từng phần:** ảnh khớp, không có vùng cần xét lại';
  const names = new Set();
  for (const c of off) for (const it of items) {
    if (!it.expect || !(it.expect.w > 0) || !overlaps(c, it.expect)) continue;
    names.add(it.component ? `${it.component} [${it.figmaId}]` : `${it.element} [${it.figmaId}]`);
  }
  const list = [...names].slice(0, 12);
  return `**Từng phần trên ảnh lệch:** ${list.length ? list.join(', ') : 'vùng lệch không đè lên node đã map'}`;
}

const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function canon(prop, v) {
  v = String(v).trim().replace(/#([0-9a-f]{6})\b/gi, (h) => `rgb(${hex2rgb(h).join(', ')})`); // hex anywhere (e.g. inside box-shadow)
  if (/color$/.test(prop) || prop === 'color') {
    let m = v.match(/^#([0-9a-f]{6})$/i);
    if (m) return `rgb(${hex2rgb(v).join(', ')})`;
    m = v.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      const p = m[1].split(',').map((x) => Number(x.trim()));
      return p.length === 4 && p[3] !== 1 ? `rgba(${p[0]}, ${p[1]}, ${p[2]}, ${Math.round(p[3] * 100) / 100})` : `rgb(${p[0]}, ${p[1]}, ${p[2]})`;
    }
  }
  return v;
}
const numeric = (v) => (/^-?[\d.]+px$/.test(v) ? parseFloat(v) : null);
// Figma ids whose center lies outside the clip box of an ancestor with "clip content" (a collapsed list cut to 300px, a carousel track): Figma does not show them
// either, so "on top at its center" cannot be expected of them. Counted in verify.md, and the look check against Figma's render still sees the picture.
export function clippedAway(tree) {
  const out = new Set();
  (function walk(n, clip) {
    const b = n.box;
    const cx = b.absX + b.w / 2, cy = b.absY + b.h / 2;
    if (clip && (cx < clip.x1 || cx > clip.x2 || cy < clip.y1 || cy > clip.y2)) out.add(n.id);
    const next = n.clip && n !== tree ? (() => { const r = { x1: b.absX, y1: b.absY, x2: b.absX + b.w, y2: b.absY + b.h }; return clip ? { x1: Math.max(clip.x1, r.x1), y1: Math.max(clip.y1, r.y1), x2: Math.min(clip.x2, r.x2), y2: Math.min(clip.y2, r.y2) } : r; })() : clip;
    for (const c of n.children ?? []) walk(c, next);
  })(tree, null);
  return out;
}
// Layers that Figma paints ABOVE a node and that overlap its center: later in paint order (pre-order of the tree), not inside it, painting something themselves
// (fill, stroke, svg, text), and built as an element of their own. Returns Map(figmaId -> [bricksId]) for the ids asked for.
export function paintedAbove(tree, mapping, ids) {
  const order = [];
  (function walk(n) { if (n.visible === false) return; order.push(n); for (const c of n.children ?? []) walk(c); })(tree);
  const paints = (n) => (n.fills ?? []).length > 0 || !!n.stroke || !!n.svg || n.type === 'TEXT';
  const within = (n, x, y) => x >= n.box.absX && x <= n.box.absX + n.box.w && y >= n.box.absY && y <= n.box.absY + n.box.h;
  const inside = (root, n) => { let found = false; (function w(x) { if (x === n) found = true; (x.children ?? []).forEach(w); })(root); return found; };
  const out = new Map();
  for (const id of ids) {
    const i = order.findIndex((n) => n.id === id);
    if (i < 0) continue;
    const n = order[i], cx = n.box.absX + n.box.w / 2, cy = n.box.absY + n.box.h / 2;
    const above = order.slice(i + 1).filter((x) => mapping[x.id]?.bricksId && paints(x) && within(x, cx, cy) && !inside(n, x)).map((x) => mapping[x.id].bricksId);
    if (above.length) out.set(id, above);
  }
  return out;
}
// content the eye must be able to see: text, buttons, links, images with an alt, svgs with a label. Decoration (alt="", aria-hidden, backgrounds) may sit under other layers.
const isContent = (m, el) => ['text-basic', 'heading', 'button', 'text-link', 'countdown'].includes(m.element) || (m.element === 'image' && !!el?.settings?.altText) || (m.element === 'svg' && !!(el?.settings?._attributes ?? []).find((a) => a.name === 'aria-label'));

export async function verifyStep(urlOrDir, { tol = 1, cross = true } = {}) {
  const ws = resolveWorkspace(urlOrDir);
  requireSignOff(ws, 'verify'); // the owner must have reviewed detections.md first
  const state = ws.readJson('state.json');
  const baseTree = ws.readJson('tree.json');
  const elements = new Map(ws.readJson('bricks.json').content.map((e) => [e.id, e]));
  const responsive = ws.readJson('responsive.json', { variants: [] });
  const context = ws.readJson('context.json', { bg: {} });

  // frames: the base frame, then every breakpoint variant (same template, rendered at that frame's width)
  const frames = [{ key: 'base', suffix: '', tree: baseTree, mapping: ws.readJson('mapping.json') }];
  for (const v of responsive.variants) {
    frames.push({ key: v.key, suffix: `.${v.key}`, tree: resolveWorkspace(join(dirname(ws.dir), v.workspace)).readJson('tree.json'), mapping: ws.readJson(`mapping.${v.key}.json`) });
  }
  const rootId = `brxe-${frames[0].mapping[baseTree.id].bricksId}`;
  const rootOf = (f) => {
    const id = f.mapping[f.tree.id]?.bricksId;
    return id ? `brxe-${id}` : rootId;
  };
  const preview = await bridge('POST', `/preview/${state.templateId}`);
  const url = frontendCheckUrl(preview.url, need('WP_URL'));
  state.frontendUrl = url;
  ws.writeJson('state.json', state);
  // Push already writes the file. Verify asks again, then checks the file is actually served.
  // A missing file means the page fell back to inline styles.
  const css = await bridge('POST', '/css-file', { template_id: state.templateId });
  if (!externalCssReady(css)) {
    throw new Error(`template ${state.templateId}: post-${state.templateId}.min.css was not written. Bricks defaults to inline styles; this site stays on External files.`);
  }
  const served = await fetch(externalCssUrl(need('WP_URL'), css.file_name), { method: 'HEAD' });
  if (!served.ok) throw new Error(`template ${state.templateId}: ${css.file_name} was not served (${served.status}).`);

  // Figma's own render of every frame = what the eye should see
  const figmaErr = {};
  const fileVersion = ws.readJson('raw.json').version; // Figma's render of a node is fixed for a given file version: reuse it instead of asking the rate-limited images API again
  for (const f of frames) {
    const pngFile = ws.file(`verify${f.suffix}.figma.png`), stamp = `figma-render${f.suffix}.json`;
    const cached = ws.readJson(stamp, null);
    if (ws.has(`verify${f.suffix}.figma.png`) && cached?.version === fileVersion && cached?.node === f.tree.id) { f.figmaPng = pngFile; continue; }
    for (let attempt = 1; attempt <= 4; attempt++) { // a dropped connection ("terminated") must not turn into an unmeasured frame
      try {
        const r = await getRenders(ws.ref.fileKey, [f.tree.id], 'png', { scale: 1 });
        const file = ws.file(`verify${f.suffix}.figma.png`);
        writeFileSync(file, await download(r[f.tree.id]));
        f.figmaPng = file;
        ws.writeJson(stamp, { version: fileVersion, node: f.tree.id });
        delete figmaErr[f.key];
        break;
      } catch (e) {
        figmaErr[f.key] = e.message;
        if (attempt < 4) await new Promise((res) => setTimeout(res, 3000 * attempt));
      }
    }
  }

  const clippedCache = new Map();
  const clipped = (f) => clippedCache.get(f) ?? clippedCache.set(f, clippedAway(f.tree)).get(f);
  const job = {
    url, rootId, freezeTime: FREEZE,
    frames: frames.map((f, i) => {
      const entries = Object.entries(f.mapping).filter(([, m]) => m.bricksId && m.verify);
      const items = entries.map(([fid, m]) => ({ f: fid, b: m.bricksId, a: Object.keys(m.expect.attrs ?? {}) }));
      f.nClipped = entries.filter(([fid, m]) => isContent(m, elements.get(m.bricksId)) && clipped(f).has(fid)).length;
      return {
        key: f.key, width: Math.round(f.tree.box.w), rootId: rootOf(f), items,
        props: [...new Set(entries.flatMap(([, m]) => Object.keys(m.expect.css)))],
        hit: (() => { const hits = entries.filter(([fid, m]) => isContent(m, elements.get(m.bricksId)) && !clipped(f).has(fid)); const above = paintedAbove(f.tree, f.mapping, hits.map(([fid]) => fid)); return hits.map(([fid, m]) => ({ f: fid, b: m.bricksId, name: m.element, over: above.get(fid) ?? [] })); })(),
        maskIds: entries.filter(([, m]) => m.element === 'countdown').map(([fid]) => fid),
        figmaPng: f.figmaPng ?? null,
        figmaBg: context.bg?.[f.key] ?? null,
        crossBrowsers: cross && i === 0,
      };
    }),
  };
  // A band with no pasted frame is still a screen the page can be opened at. Text and the page stay inside it.
  const prove = screensToProve(responsive.variants ?? []);
  for (const s of prove) {
    job.frames.push({ key: `fit-${s.width}`, width: s.width, rootId, items: [], props: [], hit: [], maskIds: [], figmaPng: null, fitOnly: true });
  }
  const { result, outDir } = runQa(ws, job);

  const summary = [];
  let anyBad = false;
  for (const f of frames) {
    const r = result.frames[f.key];
    if (!r || r.error) throw new Error(`QA ${f.key}: ${r?.error ?? 'no result'}`);
    const m = r.measured;
    const rows = [];
    // text-engine class: Figma and the browser measure text differently (1 to 2.5px per label, measured on 6 strings: -1.2..+1.6px). A width or an x that
    // follows from text (a text node, a hugging box, a box in a horizontal flow) within SOFT_PX is reported on its own, not as a failure. Heights and
    // line breaks are never soft: a different number of lines is a real difference.
    const info = new Map(), parentOf = new Map();
    (function rec(n, p) { info.set(n.id, n); if (p) parentOf.set(n.id, p); (n.children ?? []).forEach((c) => rec(c, n)); })(f.tree, null);
    const SOFT_PX = 2.5;
    const isSoft = (fid, check, delta) => {
      if (!['x', 'w'].includes(check) || Math.abs(delta) > SOFT_PX) return false;
      const n = info.get(fid);
      if (!n) return false;
      const hasText = (m) => m.type === 'TEXT' || (m.children ?? []).some(hasText);
      if (check === 'w') return n.type === 'TEXT' || n.sizing?.h === 'HUG' || hasText(n);
      const p = parentOf.get(fid);
      return n.type === 'TEXT' || p?.layout?.mode === 'HORIZONTAL' || hasText(n);
    };
    const items = Object.entries(f.mapping).filter(([, x]) => x.bricksId && x.verify).map(([figmaId, x]) => ({ figmaId, element: x.element, component: x.component, expect: x.expect }));

    for (const it of items) {
      const got = m.nodes[it.figmaId];
      const label = `${it.figmaId} ${it.element}${it.component ? ` (${it.component})` : ''}`;
      if (!got) { rows.push({ id: it.figmaId, label, check: 'exists', want: 'in DOM', got: 'missing', ok: false }); continue; }
      const e = it.expect;
      for (const [k, want, have] of [['x', e.x, got.x], ['y', e.y, got.y], ['w', e.w, got.w], ['h', e.h, got.h]]) {
        { const ok = Math.abs(want - have) <= tol; rows.push({ id: it.figmaId, label, check: k, want: `${want}`, got: `${Math.round(have * 100) / 100}`, ok, soft: !ok && isSoft(it.figmaId, k, have - want) }); }
      }
      for (const [a, want] of Object.entries(e.attrs ?? {})) rows.push({ id: it.figmaId, label, check: `attr ${a}`, want: String(want), got: String(got.attrs?.[a]), ok: got.attrs?.[a] === want });
      for (const [p, wantRaw] of Object.entries(e.css)) {
        const want = canon(p, wantRaw), have = canon(p, got.css[p]);
        const wn = numeric(want), gn = numeric(have);
        rows.push({ id: it.figmaId, label, check: p, want, got: have, ok: wn !== null && gn !== null ? Math.abs(wn - gn) <= Math.max(0.5, tol / 2) : want === have });
      }
    }
    // look vs Figma's render
    const limit = BUDGETS.visualCellLimit;
    // a region of the picture that lies on text boxes whose width / x are only off by the text-engine amount is that same class (glyph edges of 40px
    // bold text move by a few px over a long line); a region with no text on it, or text off by more, is a real difference
    const textBoxes = items.filter((it) => info.get(it.figmaId)?.type === 'TEXT' && m.nodes[it.figmaId]).map((it) => ({ b: m.nodes[it.figmaId], e: it.expect }));
    const onText = (c) => {
      const hit = textBoxes.filter(({ b }) => Math.min(c.x + c.w, b.x + b.w) - Math.max(c.x, b.x) > 0 && Math.min(c.y + c.h, b.y + b.h) - Math.max(c.y, b.y) > 0);
      const area = hit.reduce((s, { b }) => s + (Math.min(c.x + c.w, b.x + b.w) - Math.max(c.x, b.x)) * (Math.min(c.y + c.h, b.y + b.h) - Math.max(c.y, b.y)), 0);
      return area >= 0.5 * c.w * c.h && hit.every(({ b, e }) => Math.abs(b.x - e.x) <= SOFT_PX && Math.abs(b.w - e.w) <= SOFT_PX && Math.abs(b.y - e.y) <= SOFT_PX && Math.abs(b.h - e.h) <= SOFT_PX);
    };
    const nodeUnder = (cell) => items.filter((item) => {
      const box = item.expect;
      if (!box) return false;
      const width = Math.min(cell.x + cell.w, box.x + box.w) - Math.max(cell.x, box.x);
      const height = Math.min(cell.y + cell.h, box.y + box.h) - Math.max(cell.y, box.y);
      return width > 0 && height > 0;
    }).sort((a, b) => (a.expect.w * a.expect.h) - (b.expect.w * b.expect.h))[0];
    const imageFill = (id) => [...(info.get(id)?.fills ?? [])].reverse().find((fill) => fill.type === 'IMAGE' && fill.visible !== false);
    if (r.visual) for (const c of r.visual.cells.filter((c) => c.diff > limit)) {
      const under = nodeUnder(c);
      const picture = under ? imageFill(under.figmaId) : null;
      const diff = `${Math.round(c.diff * 10) / 10}/255`;
      rows.push({
        id: under?.figmaId,
        label: `${under?.figmaId ?? 'frame'} sai so với Figma ${c.x},${c.y} ${c.w}×${c.h}`,
        check: picture ? `ảnh scaleMode ${picture.scaleMode || 'IMAGE'}` : 'sai so với Figma',
        want: picture ? `Figma ${picture.scaleMode || 'IMAGE'}${picture.imageTransform ? ' + imageTransform' : ''}` : `≤ ${limit}`,
        got: picture ? `preview lệch ${diff}` : diff,
        ok: false,
        soft: onText(c),
      });
    }
    // Figma's picture is clear over a large area and no page-frame fill is known: the template would show the page's white there (Problems: white text on white)
    if (r.visual && r.visual.transparent > 0.05 && !context.bg?.[f.key]) rows.push({ label: `frame ${f.key}`, check: 'transparent area without a background', want: 'a page-frame fill behind it', got: `${Math.round(r.visual.transparent * 100)}% of Figma's picture is clear`, ok: false });
    // covered layers
    for (const c of m.covered) rows.push({ id: c.f, label: `${c.f} ${c.name}`, check: 'on top at its center', want: 'itself', got: `covered by ${c.on_top}`, ok: false });
    // horizontal overflow
    if (m.overflow.over) rows.push({ label: `page @${m.overflow.innerWidth}px`, check: 'horizontal scroll', want: 'none', got: `scrollWidth ${m.overflow.scrollWidth}`, ok: false });
    // image weight and hidden images that still download
    const loaded = m.images.filter((i) => i.loaded && i.bytes);
    const visibleBytes = loaded.filter((i) => !i.hidden).reduce((s, i) => s + i.bytes, 0);
    const hiddenLoaded = loaded.filter((i) => i.hidden);
    const hiddenBytes = hiddenLoaded.reduce((s, i) => s + i.bytes, 0);
    if (visibleBytes > BUDGETS.imageBytesPerFrame) rows.push({ label: `images @${f.tree.box.w}px`, check: 'image weight', want: `≤ ${Math.round(BUDGETS.imageBytesPerFrame / 1024)} KB`, got: `${Math.round(visibleBytes / 1024)} KB`, ok: false });
    if (hiddenBytes > BUDGETS.hiddenImageBytesLoaded) rows.push({ label: `images @${f.tree.box.w}px`, check: 'hidden images downloaded', want: `${BUDGETS.hiddenImageBytesLoaded} KB`, got: `${Math.round(hiddenBytes / 1024)} KB in ${hiddenLoaded.length} image(s)`, ok: false });
    if (m.h1 > 1) rows.push({ label: `page @${f.tree.box.w}px`, check: 'visible h1 (at most one per section; the page has exactly one, in the Hero)', want: '≤ 1', got: String(m.h1), ok: m.h1 <= 1 });
    for (const msg of r.log.failed) rows.push({ label: 'request', check: 'failed', want: 'ok', got: msg, ok: false });

    settleMeasuredRows(rows, r.visual?.mean ?? null);
    for (const x of rows) if (!x.ok) { x.tier = tierOf(x); if (x.tier === 4) x.soft = true; } // tier 4 = negligible: listed, not counted as a failure
    const soft = rows.filter((x) => !x.ok && x.soft);
    const bad = rows.filter((x) => !x.ok && !x.soft);
    // state of every checked node (ok / minor / limit / fail) and whether the frame is done: what todo.mjs reads, so that only what is still wrong gets looked at
    const stateFile = ws.readJson('nodes.state.json', { frames: {} });
    const limits = (ws.readJson('limits.json', { accepted: [] }).accepted ?? []).filter((l) => !l.frame || l.frame === f.key);
    const fps = Object.fromEntries(items.map((it) => { const el = elements.get(f.mapping[it.figmaId]?.bricksId); return [it.figmaId, fingerprintOf(info.get(it.figmaId), el, elements.get(el?.parent))]; }));
    const nodeStates = computeStates({ rows, items, fingerprints: fps, limits, previous: stateFile.frames[f.key]?.nodes ?? {} });
    const nodeSummary = summarize(nodeStates);
    const doneInfo = frameDone({ nodes: nodeStates, rows, limits, visualMean: r.visual?.mean ?? null });
    stateFile.frames[f.key] = { nodes: nodeStates, summary: nodeSummary, done: doneInfo.done, look: r.visual?.mean ?? null };
    ws.writeJson('nodes.state.json', stateFile);
    const tiers = { 1: 0, 2: 0, 3: 0, 4: soft.length };
    for (const x of bad) tiers[x.tier]++;
    anyBad ||= bad.some((x) => x.tier <= 2);
    const md = [
      `# Verify: ${f.tree.name} [${f.tree.id}]${f.key === 'base' ? '' : ` · breakpoint ${f.key}`}`, '',
      `View on frontend, compared with Figma, at ${Math.round(f.tree.box.w)}px · ${url} · time frozen at ${FREEZE}`, '',
      `**Verdict: ${verdictOf(tiers)}** · tier 1 blocker ${tiers[1]} · tier 2 major ${tiers[2]} · tier 3 minor ${tiers[3]} · tier 4 negligible ${tiers[4]} (listed below, not counted)`, '',
      `**${rows.length - bad.length - soft.length}/${rows.length} checks match** (position/size tolerance ${tol}px)${soft.length ? ` · **${soft.length} text-engine difference(s)** within ${SOFT_PX}px listed below, not counted as failures` : ''}`, '',
      ...(f.nClipped ? [`**Not hit-tested:** ${f.nClipped} content node(s) are cut away by a clipping parent in Figma too (collapsed list, carousel track): "on top at its center" is not expected of them`] : []),
      r.visual ? `**Look vs Figma render:** mean difference ${Math.round(r.visual.mean * 100) / 100}/255, ${r.visual.cells.filter((c) => c.diff > limit).length} of ${r.visual.cells.length} regions (${r.visual.cell}px) above ${limit}${r.visual.masks.length ? `; ${r.visual.masks.length} live region(s) (countdown) masked` : ''} (see verify${f.suffix}.diff.png, white = different)` : `**Look vs Figma render: not measured** (${figmaErr[f.key] ?? 'no figma token'})`,
      partsLine(r.visual, limit, items),
      `**Nodes:** ${nodeSummary.ok ?? 0} ok · ${nodeSummary.minor ?? 0} minor · ${nodeSummary.limit ?? 0} limit (accepted, with reason) · ${nodeSummary.fail ?? 0} fail of ${nodeSummary.total} checked · **${doneInfo.done ? 'DONE' : 'NOT DONE'}**${doneInfo.done ? '' : ` (${doneInfo.failNodes} failing node(s), ${doneInfo.looseOpen} open look / page row(s)): node process/modules/maintenance/todo.mjs lists them`}`,
      `**Images downloaded:** ${loaded.length} · visible ${Math.round(visibleBytes / 1024)} KB · hidden by CSS but downloaded ${Math.round(hiddenBytes / 1024)} KB (${hiddenLoaded.length})`, '',
      bad.length ? '## Mismatches (worst first)\n\n| tier | node | check | Figma | rendered |\n|---|---|---|---|---|\n' + [...bad].sort((a, b) => a.tier - b.tier).map((x) => `| ${x.tier} ${TIER_NAME[x.tier]} | ${x.label} | ${x.check} | ${x.want} | ${x.got} |`).join('\n') : '## All checks pass',
      '',
    ];
    if (soft.length) md.push('## Text-engine differences (Figma vs browser text layout, within 2.5px)', '', '| node | check | Figma | rendered |', '|---|---|---|---|', ...soft.map((x) => `| ${x.label} | ${x.check} | ${x.want} | ${x.got} |`), '');
    if (f.key === 'base' && Object.keys(result.engines).length) {
      md.push('## Other browsers (compared with Chromium)', '', '| engine | mean diff | worst region | horizontal scroll | covered | console |', '|---|---|---|---|---|---|');
      for (const [k, e] of Object.entries(result.engines)) {
        md.push(e.error ? `| ${k} | error: ${e.error.slice(0, 80)} | | | | |` : `| ${k} | ${Math.round(e.mean * 100) / 100} | ${Math.round(e.worst[0].diff * 10) / 10} @ ${e.worst[0].x},${e.worst[0].y} | ${e.overflow.over ? 'yes' : 'no'} | ${e.covered} | ${e.console.length ? e.console[0] : 'clean'} |`);
      }
      md.push('');
    }
    if (r.log.console.length) md.push('## Console', '', ...r.log.console.map((c) => `- ${c}`), '');
    ws.writeText(`verify${f.suffix}.md`, md.join('\n'));
    ws.writeJson(`verify${f.suffix}.json`, { url, tol, total: rows.length, bad, soft, tiers, nodes: nodeSummary, done: doneInfo.done, verdict: verdictOf(tiers), visualMean: r.visual?.mean ?? null, imageBytes: visibleBytes, hiddenImageBytes: hiddenBytes, engines: f.key === 'base' ? result.engines : undefined });
    for (const [src, dst] of [[r.shot, `verify${f.suffix}.png`], [`${f.key}.diff.png`, `verify${f.suffix}.diff.png`]]) {
      try { writeFileSync(ws.file(dst), readFileSync(join(outDir, src))); } catch { /* no diff without figma png */ }
    }
    console.log(`  [${f.key} @${Math.round(f.tree.box.w)}px] ${verdictOf(tiers)} T1:${tiers[1]} T2:${tiers[2]} T3:${tiers[3]} T4:${tiers[4]} · ${rows.length - bad.length - soft.length}/${rows.length} checks match${soft.length ? ` (+${soft.length} text-engine)` : ''}${r.visual ? ` · look ${Math.round(r.visual.mean * 100) / 100}/255` : ''} · images ${Math.round(visibleBytes / 1024)} KB (+${Math.round(hiddenBytes / 1024)} KB hidden)`);
    console.log(`    nodes: ${nodeSummary.ok ?? 0} ok · ${nodeSummary.minor ?? 0} minor · ${nodeSummary.limit ?? 0} limit · ${nodeSummary.fail ?? 0} fail / ${nodeSummary.total} · ${doneInfo.done ? 'DONE' : 'NOT DONE'}`);
    for (const x of bad.slice(0, 25)) console.log(`    ✗ ${x.label} ${x.check}: want ${x.want} · got ${x.got}`);
    if (bad.length > 25) console.log(`    … ${bad.length - 25} more in verify${f.suffix}.md`);
    summary.push({ key: f.key, total: rows.length, bad: bad.length, tiers });
  }
  for (const [k, e] of Object.entries(result.engines)) console.log(`  [${k}] ${e.error ? `error ${e.error.slice(0, 80)}` : `vs chromium ${Math.round(e.mean * 100) / 100}/255 · scroll ${e.overflow.over ? 'YES' : 'no'} · covered ${e.covered}`}`);
  // Coverage: every text a frame draws must be visible in the render at that frame's width. A box check cannot see a node that was never built or
  // is hidden at this width. For a breakpoint frame the usual cause is a group the code did not pair; responsive.json `whole: true` builds the frame by itself.
  for (const f of frames) {
    const cov = await frameCoverage({ tree: f.tree, url, rootId: rootOf(f) });
    console.log(`  [${f.key} coverage @${Math.round(f.tree.box.w)}px] ${cov.total - cov.missing.length}/${cov.total} texts visible`);
    if (!cov.missing.length) continue;
    anyBad = true;
    const hint = f.key === 'base' ? '' : `Try \`whole: true\` on this variant in responsive.json (the frame is built by itself, not paired), build again and compare.`;
    for (const x of cov.missing.slice(0, 10)) console.log(`    ✗ text not visible: [${x.node}] "${x.text.slice(0, 50)}"`);
    const rows = cov.missing.map((x) => ({ label: `${x.node} text`, check: 'visible text', want: `"${x.text.slice(0, 60)}"`, got: 'not visible', ok: false, tier: 1 }));
    const j = ws.readJson(`verify${f.suffix}.json`, { bad: [], tiers: { 1: 0, 2: 0, 3: 0, 4: 0 } });
    j.bad = [...(j.bad ?? []), ...rows];
    j.tiers ??= { 1: 0, 2: 0, 3: 0, 4: 0 };
    j.tiers[1] = (j.tiers[1] ?? 0) + rows.length;
    j.verdict = 'FAIL';
    j.coverage = { total: cov.total, missing: cov.missing };
    ws.writeJson(`verify${f.suffix}.json`, j);
    const note = ['', '## Content not visible at this width', '', `${cov.missing.length} of ${cov.total} texts Figma draws in this frame are not visible in the render.${hint ? ' ' + hint : ''}`, '', '| tier | node | Figma text | rendered |', '|---|---|---|---|', ...rows.map((r, i) => `| 1 blocker | ${cov.missing[i].node} | ${r.want} | not visible |`), ''].join('\n');
    writeFileSync(ws.file(`verify${f.suffix}.md`), readFileSync(ws.file(`verify${f.suffix}.md`), 'utf8') + note);
  }
  const fitBad = [];
  for (const s of prove) {
    const r = result.frames[`fit-${s.width}`];
    if (!r || r.error) throw new Error(`QA fit @${s.width}px: ${r?.error ?? 'no result'}`);
    const m = r.measured;
    if (m.overflow.over) fitBad.push({ label: `page @${s.width}px`, check: 'horizontal scroll', want: 'none', got: `scrollWidth ${m.overflow.scrollWidth}`, ok: false, tier: 1 });
    if (m.outsideCount) {
      const first = m.outside[0];
      fitBad.push({ label: `text @${s.width}px`, check: 'inside the frame', want: 'inside', got: `${m.outsideCount} outside${first ? `, first “${first.t}” ends at ${first.r}px` : ''}`, ok: false, tier: 1 });
    }
    console.log(`  [fit @${s.width}px] ${m.overflow.over || m.outsideCount ? 'FAIL' : 'inside'} scroll ${m.overflow.scrollWidth}${m.outsideCount ? ` · text outside ${m.outsideCount}` : ''}`);
  }
  if (fitBad.length) {
    anyBad = true;
    const base = ws.readJson('verify.json', { bad: [], tiers: { 1: 0, 2: 0, 3: 0, 4: 0 } });
    base.bad = [...(base.bad ?? []), ...fitBad];
    base.tiers ??= { 1: 0, 2: 0, 3: 0, 4: 0 };
    base.tiers[1] = (base.tiers[1] ?? 0) + fitBad.length;
    base.verdict = 'FAIL';
    ws.writeJson('verify.json', base);
    const note = ['', '## Responsive frame', '', 'A width with no pasted Figma frame. Text and the page have to stay inside it.', '', '| tier | where | check | want | rendered |', '|---|---|---|---|---|', ...fitBad.map((x) => `| 1 blocker | ${x.label} | ${x.check} | ${x.want} | ${x.got} |`), ''].join('\n');
    writeFileSync(ws.file('verify.md'), readFileSync(ws.file('verify.md'), 'utf8') + note);
  }
  if (anyBad) process.exitCode = 1;
  return summary;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  requireSiteEnv();
  const args = process.argv.slice(2);
  const tol = Number((args.find((a) => a.startsWith('--tol=')) ?? '--tol=1').split('=')[1]);
  await verifyStep(args.find((a) => !a.startsWith('--')), { tol, cross: !args.includes('--no-cross') });
}
