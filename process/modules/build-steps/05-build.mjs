#!/usr/bin/env node
import { PartKind, isKind } from '../recognize-parts/kinds.mjs';
// STEP 5  tree.json (+ overrides.json, approved entries of detections.json) -> bricks.json + mapping.json + report.md.  Pure code, no network.
//   node process/modules/build-steps/05-build.mjs <figma-url | workspace-dir> [--strict]
// --strict: exit 1 if anything could not be mapped (warnings) or the tree has unhandled raw keys.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { resolveWorkspace } from '../common/workspace.mjs';
import { requireSignOff } from '../sign-off/index.mjs';
import { buildTemplate } from '../write-bricks/render/index.mjs';
import { stats } from '../read-figma/tree-md.mjs';
import { mergeResponsive } from '../breakpoints/merge.mjs';
import { matchTrees } from '../breakpoints/match.mjs';
import { keepPhoneColumns, fluidFill } from '../breakpoints/follow.mjs';
import { carryComponents, carryPairs, carryGaps, writePlanNotes } from '../breakpoints/carry.mjs';
import { carryPriceTables } from '../write-bricks/components/price-data.mjs';
import { missingBoundTables } from '../write-bricks/components/price-table.mjs';
import { carryCompareTables } from '../write-bricks/components/compare-data.mjs';
import { boundTableGaps } from '../write-bricks/components/table-contract.mjs';
import { holdMobileBand, useMobileOnTablet } from '../breakpoints/phone.mjs';
import { fluidBetween } from '../breakpoints/fluid.mjs';
import { fitIntent, stepOpenBreakpoints, summarize } from '../breakpoints/intent/index.mjs';
import { bundleOpenPanes } from './template/tab-frames.mjs';
import { measureNamed } from './template/measure-named.mjs';

// [{ family, weights: [400, 700], italicWeights: [] }] for every visible text node (incl. mixed-style runs)
export function collectFonts(root) {
  const fam = {};
  const add = (family, weight, italic) => {
    if (!family) return;
    const f = (fam[family] ??= { family, weights: new Set(), italicWeights: new Set() });
    (italic ? f.italicWeights : f.weights).add(weight);
  };
  (function rec(n) {
    if (n.visible === false) return;
    if (n.text && !n.svg) {
      add(n.text.fontFamily, n.text.fontWeight, n.text.italic);
      for (const r of n.text.runs ?? []) if (r.style) add(r.style.fontFamily ?? n.text.fontFamily, r.style.fontWeight ?? n.text.fontWeight, r.style.italic ?? n.text.italic);
    }
    n.children?.forEach(rec);
  })(root);
  return Object.values(fam).map((f) => ({ family: f.family, weights: [...f.weights].sort(), italicWeights: [...f.italicWeights].sort() }));
}

export function buildStep(urlOrDir, { strict = false } = {}) {
  const ws = resolveWorkspace(urlOrDir);
  requireSignOff(ws, 'build'); // the owner must have reviewed detections.md first
  const tree = ws.readJson('tree.json');
  const detections = ws.readJson('detections.json', null);
  const unbound = missingBoundTables(tree, detections);
  if (unbound.length) {
    throw new Error(unbound.map((gap) => `${gap.kind} "${gap.name}" [${gap.node}] cần id. Bảng này chỉ render dynamic data của id đó.`).join('\n'));
  }
  measureNamed(tree, detections);
  bundleOpenPanes(tree, detections);
  const codeNotes = []; // what the code could not do on this run: written to plan.md, never fixed during a generate run
  const overrides = ws.readJson('overrides.json', { nodes: {} });
  const flats = ws.readJson('assets/manifest.json', {}).flats ?? {};
  const readAsset = (file) => readFileSync(ws.file('assets/' + file), 'utf8');

  const firstBuild = buildTemplate(tree, { overrides, detections, flats, readAsset, salt: ws.ref?.fileKey ?? '', fileKey: ws.ref?.fileKey ?? '' });
  const tableGaps = boundTableGaps(firstBuild.template.content, detections);
  if (tableGaps.length) throw new Error(tableGaps.join('\n'));
  const { mapping, warnings } = firstBuild;
  let template = firstBuild.template;
  for (const f of ws.readJson('assets/manifest.json', {}).svgFailed ?? []) warnings.push({ node: f.id, name: f.name, msg: 'Figma could not render this svg (e.g. a mask): built as a plain node, the look is not reproduced' });
  ws.writeJson('bricks.base.json', template); // the base frame alone (before the breakpoint variants are merged in)

  // content signature of an asset file (svg: without the root width / height, which Figma writes for the node's own size)
  const signature = (w) => (file) => {
    const buf = readFileSync(w.file('assets/' + file));
    const body = file.endsWith('.svg') ? Buffer.from(buf.toString('utf8').replace(/<svg([^>]*)>/, (m, a) => `<svg${a.replace(/\s(width|height)="[^"]*"/g, '')}>`)) : buf;
    return createHash('sha1').update(body).digest('hex');
  };
  // Breakpoint variants (responsive.json): every variant frame is built with its own workspace (tree, decisions, assets) and merged in
  const responsive = ws.readJson('responsive.json', null);
  let phoneRow = new Map(); // Bricks id -> the width the phone frame drew that box at
  let phoneWidth = null; // width of the pasted phone frame (the low end of the fluid line)
  let phoneIds = []; // Bricks ids of the elements the phone frame drew
  const fontSources = [tree];
  const narrowing = (responsive?.variants ?? []).filter((v) => v.maxWidth != null);
  if (responsive?.variants?.length) {
    const variants = responsive.variants.map((v) => {
      const vws = resolveWorkspace(join(dirname(ws.dir), v.workspace));
      requireSignOff(vws, 'build');
      const vtree = vws.readJson('tree.json');
      const pairs = matchTrees(tree, vtree, { aliases: v.aliases ?? {} }).pairs;
      // every component the base frame approved is built on the paired node of this frame too
      const carryMap = carryPairs(tree, vtree, pairs, v.aliases ?? {});
      const variantDetections = carryComponents(detections, vws.readJson('detections.json', null), carryMap, vtree.id);
      for (const line of carryGaps(detections, carryMap)) codeNotes.push(`[${v.key}] ${line}`);
      const priced = (detections?.components ?? []).some((item) => isKind(item, PartKind.PRICE_TABLE) && item.params?.table)
        ? carryPriceTables(detections, variantDetections, pairs, vtree.id)
        : variantDetections;
      const carried = (detections?.components ?? []).some((item) => isKind(item, PartKind.COMPARE_TABLE) && item.params?.table)
        ? carryCompareTables(detections, priced, pairs, vtree.id)
        : priced;
      const variantGaps = missingBoundTables(vtree, carried);
      if (variantGaps.length) {
        throw new Error(variantGaps.map((gap) => `${v.key} ${gap.kind} "${gap.name}" [${gap.node}] cần cùng id. Bảng này chỉ render dynamic data của id đó.`).join('\n'));
      }
      measureNamed(vtree, carried);
      bundleOpenPanes(vtree, carried);
      fontSources.push(vtree);
      const b = buildTemplate(vtree, {
        overrides: vws.readJson('overrides.json', { nodes: {} }), detections: carried, flats: vws.readJson('assets/manifest.json', {}).flats ?? {},
        readAsset: (file) => readFileSync(vws.file('assets/' + file), 'utf8'), salt: `${ws.ref?.fileKey ?? ''}|${v.key}`, fileKey: ws.ref?.fileKey ?? '',
      });
      const variantTableGaps = boundTableGaps(b.template.content, carried);
      if (variantTableGaps.length) throw new Error(variantTableGaps.map((line) => `${v.key} ${line}`).join('\n'));
      for (const w of b.warnings) warnings.push({ ...w, msg: `[${v.key}] ${w.msg}` });
      return { key: v.key, maxWidth: v.maxWidth, minWidth: v.minWidth, aliases: v.aliases ?? {}, whole: v.whole === true, tree: vtree, template: b.template, mapping: b.mapping, ws: vws, sig: signature(vws) };
    });
    const merged = mergeResponsive({ base: { tree, template, mapping, sig: signature(ws) }, variants });
    template = merged.template;
    phoneWidth = variants.find((v) => v.key === 'mobile_portrait')?.tree?.box?.w ?? null;
    phoneIds = Object.values(merged.mappings.mobile_portrait ?? {}).map((m) => m?.bricksId).filter(Boolean);
    phoneRow = new Map(Object.values(merged.mappings.mobile_portrait ?? {}).filter((m) => m?.bricksId && m.expect?.w).map((m) => [m.bricksId, m.expect.w]));
    for (const w of merged.warnings) warnings.push(w);
    for (const v of variants) ws.writeJson(`mapping.${v.key}.json`, merged.mappings[v.key]);
    // images / svg / flat exports that only a variant frame has: the push step reads them from this workspace
    const need = new Set([...JSON.stringify(template).matchAll(/"\$asset":"([^"]+)"/g)].map((m) => m[1]));
    for (const file of need) {
      if (existsSync(ws.file('assets/' + file))) continue;
      const src = variants.find((v) => existsSync(v.ws.file('assets/' + file)));
      if (!src) { warnings.push({ node: '-', name: '-', msg: `asset ${file} not found in any frame workspace` }); continue; }
      mkdirSync(dirname(ws.file('assets/' + file)), { recursive: true });
      copyFileSync(src.ws.file('assets/' + file), ws.file('assets/' + file));
    }
    console.log(`  responsive: ${variants.map((v) => `${v.key} (${v.minWidth != null ? `>=${v.minWidth}` : `<=${v.maxWidth}`}px, ${Object.keys(merged.mappings[v.key]).length} nodes)`).join(' · ')}`);
  }
  // Responsive (process/docs/INTENT-LAYOUT.md): a pasted frame keeps the values it drew; every container gets the one rule of its
  // shape for the widths no frame drew; the overflow guard and the component contracts hold under the Figma frame width.
  const keep = narrowing.map((v) => v.key);
  const coveredUntil = narrowing.reduce((max, v) => Math.max(max, v.maxWidth ?? 0), 0);
  // The drawn frames are copied to the bands they own, then the shape rules fill the rest.
  holdMobileBand(template, { keep });
  useMobileOnTablet(template, { keep });
  const drawn = keep.includes('mobile_portrait') && !keep.includes('tablet_portrait') ? Math.max(coveredUntil, 991) : coveredUntil;
  const phoneWs = (responsive?.variants ?? []).find((v) => v.key === 'mobile_portrait');
  const phoneFrameWidth = phoneWs ? resolveWorkspace(join(dirname(ws.dir), phoneWs.workspace)).readJson('tree.json', {}).box?.w ?? null : null;
  const phoneDrawn = keep.includes('mobile_portrait') ? new Set(phoneIds) : null;
  stepOpenBreakpoints(template, { keep, drawn: phoneDrawn });
  const { kinds } = fitIntent(template, { frameWidth: template.popup?.width ?? tree.box?.w, coveredUntil: drawn, keep, drawn: phoneDrawn, phoneWidth: phoneFrameWidth, anchors: new Map(Object.values(mapping).filter((m) => m?.bricksId && m.expect?.x != null && m.expect?.w != null).map((m) => [m.bricksId, { x: m.expect.x, w: m.expect.w, h: m.expect.h }])), safe: Object.fromEntries(Object.entries(ws.readJson('intent.safe.json', { containers: {} }).containers).map(([id, v]) => [id, v?.upTo ?? null])) });
  // The two frames are exact at their own width; the numbers between them run on a line from one to the other (breakpoints/fluid.mjs).
  // Only a two-frame template (desktop + phone): a pasted tablet or landscape frame draws its own numbers.
  if (phoneWidth && keep.includes('mobile_portrait') && !keep.includes('tablet_portrait') && !keep.includes('mobile_landscape')) {
    const { changed } = fluidBetween(template, { phoneWidth, desktopWidth: Math.min(1440, Math.floor(template.popup?.width ?? tree.box?.w ?? 1440)) });
    console.log(`  fluid values: ${changed} element(s) between ${phoneWidth}px and the desktop width`);
  }
  keepPhoneColumns(template, { keep, phoneRow });
  fluidFill(template); // last: FILL becomes basis 0
  ws.writeJson('intent.json', { engine: 'intent', drawnUntil: drawn, counts: summarize(kinds), kinds });
  console.log(`  intent layout: ${Object.entries(summarize(kinds)).map(([k, n]) => `${k} ${n}`).join(' · ')}`);
  ws.writeJson('bricks.json', template);
  ws.writeJson('mapping.json', mapping);
  ws.writeJson('warnings.json', warnings);
  writePlanNotes(ws, codeNotes);
  const fonts = new Map(); // union over every frame: the site loads each family once
  for (const f of fontSources.flatMap(collectFonts)) {
    const e = fonts.get(f.family) ?? { family: f.family, weights: new Set(), italicWeights: new Set() };
    f.weights.forEach((w) => e.weights.add(w)); f.italicWeights.forEach((w) => e.italicWeights.add(w));
    fonts.set(f.family, e);
  }
  ws.writeJson('fonts.json', [...fonts.values()].map((f) => ({ family: f.family, weights: [...f.weights].sort(), italicWeights: [...f.italicWeights].sort() })));

  const st = stats(tree);
  const built = Object.values(mapping).filter((m) => m.bricksId).length;
  const skipped = Object.entries(mapping).filter(([, m]) => m.skipped);
  const lines = [
    `# Build report: ${tree.name} [${tree.id}]`, '',
    `Figma nodes ${st.nodes} → Bricks elements ${template.content.length}  (skipped ${skipped.length}, overrides ${Object.keys(overrides.nodes ?? {}).length})`, '',
    '## Warnings (not mapped / approximated)', '',
    ...(warnings.length ? warnings.map((w) => `- [${w.node}] ${w.name}: ${w.msg}`) : ['- none']), '',
    '## Unhandled Figma properties', '',
    st.unhandled.size ? `- ${[...st.unhandled].join(', ')}` : '- none', '',
    '## Skipped nodes', '',
    ...(skipped.length ? skipped.map(([id, m]) => `- [${id}] ${m.skipped}`) : ['- none']), '',
    '## Fonts to load on the site', '', ...[...st.fonts].map((f) => `- ${f}`), '',
    '## Figma → Bricks', '',
    '| Figma | Name | Bricks | element |', '|---|---|---|---|',
    ...Object.entries(mapping).filter(([, m]) => m.bricksId).map(([id, m]) => `| ${id} | ${template.content.find((e) => e.id === m.bricksId)?.label ?? ''} | ${m.bricksId} | ${m.element} |`), '',
  ];
  ws.writeText('report.md', lines.join('\n'));

  console.log(`  bricks.json: ${template.content.length} elements · warnings ${warnings.length} · unhandled keys ${st.unhandled.size}`);
  for (const w of warnings) console.log(`    ! [${w.node}] ${w.msg}`);
  if (strict && (warnings.length || st.unhandled.size)) {
    console.error('  --strict: unresolved warnings, see report.md');
    process.exitCode = 1;
  }
  return ws;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  buildStep(args.find((a) => !a.startsWith('--')), { strict: args.includes('--strict') });
}
