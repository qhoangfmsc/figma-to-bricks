// Source check (owner's decision 2026-12-01): every size in a built template must come from Figma. A px width, height, flex-basis or floor
// that the Figma node does not draw is listed, never hidden. A node drawn HUG or FILL must carry no px flex-basis or floor.
//
//   sourceCheck({ content, mapping, nodes })  pure: content = bricks.json elements, mapping = figma id -> { bricksId },
//                                             nodes = Map(figma id -> tree node). Returns [{ figma, bricks, name, where, value, drawn }].
//   writeSourceCheck(dir)                     reads the workspace, writes source-check.md, returns { unsourced, file }.
//
// The check reads the desktop settings and the rules the responsive engine writes in _cssCustom. Phone-frame keys (`_width:mobile_portrait`)
// belong to the phone frame's own tree and are not read here (listed as a limit in the report).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SIZE_KEYS = ['_width', '_widthMin', '_widthMax', '_height', '_heightMin', '_heightMax', '_flexBasis'];
const TOL = 0.51;

const pxOf = (v) => (typeof v === 'string' && /^-?\d+(\.\d+)?px$/.test(v.trim()) ? parseFloat(v) : null);

// Every number the node draws that a size may legitimately equal.
export function drawnNumbers(node) {
  const out = [];
  const add = (n) => { if (typeof n === 'number' && Number.isFinite(n)) out.push(n); };
  add(node.box?.w); add(node.box?.h);
  add(node.layout?.gap); add(node.layout?.counterGap);
  for (const v of Object.values(node.layout?.padding ?? {})) add(v);
  for (const v of Object.values(node.limits ?? {})) add(v); // minWidth, maxWidth, minHeight, maxHeight
  add(node.stroke?.weight);
  for (const v of Object.values(node.stroke?.weights ?? {})) add(v);
  add(node.rotate?.w); add(node.rotate?.h); // a rotated line draws its length as w or h
  return out;
}

// px values the responsive engine writes as a flex-basis, a floor or a width inside _cssCustom.
export function cssSizes(css) {
  const found = [];
  const take = (re, where, group = 1) => { for (const m of String(css ?? '').matchAll(re)) found.push({ where, value: parseFloat(m[group]) }); };
  take(/flex:\s*[\d.]+\s+[\d.]+\s+(\d+(?:\.\d+)?)px/g, 'flex-basis');
  take(/min-width:\s*min\(\s*(\d+(?:\.\d+)?)px/g, 'min-width');
  take(/[^-]width:\s*(\d+(?:\.\d+)?)px/g, 'width');
  return found;
}

export function sourceCheck({ content, mapping, nodes }) {
  const byBricks = new Map(content.map((e) => [e.id, e]));
  const findings = [];
  for (const [figma, entry] of Object.entries(mapping)) {
    const el = byBricks.get(entry.bricksId);
    const node = nodes.get(figma);
    if (!el || !node) continue;
    const drawn = drawnNumbers(node);
    const hugOrFill = node.sizing?.h === 'HUG' || node.sizing?.h === 'FILL';
    const s = el.settings ?? {};
    const report = (where, value, why) => findings.push({ figma, bricks: el.id, name: el.label ?? el.name, where, value, why, sizing: node.sizing?.h ?? '' });
    const seen = [];
    for (const key of SIZE_KEYS) {
      const v = pxOf(s[key]);
      if (v != null) seen.push({ where: key, value: v });
    }
    seen.push(...cssSizes(s._cssCustom));
    for (const { where, value } of seen) {
      if ((where === 'flex-basis' || where === 'min-width') && hugOrFill && !(where === 'min-width' && value === 0)) {
        report(where, value, `Figma draws ${node.sizing.h} (no px), the template writes ${value}px`);
      } else if (!drawn.some((n) => Math.abs(n - value) <= TOL) && value !== 0) {
        report(where, value, `${value}px is not a number the Figma node draws`);
      }
    }
  }
  return findings;
}

function walk(node, nodes) {
  nodes.set(node.id, node);
  for (const c of node.children ?? []) walk(c, nodes);
}

export function writeSourceCheck(dir) {
  const need = ['bricks.json', 'mapping.json', 'tree.json'];
  if (need.some((f) => !existsSync(join(dir, f)))) return { unsourced: null, file: null };
  const bricks = JSON.parse(readFileSync(join(dir, 'bricks.json'), 'utf8'));
  const content = Array.isArray(bricks) ? bricks : (bricks.content ?? bricks.elements ?? []);
  const mapping = JSON.parse(readFileSync(join(dir, 'mapping.json'), 'utf8'));
  const tree = JSON.parse(readFileSync(join(dir, 'tree.json'), 'utf8'));
  const nodes = new Map();
  walk(tree.root ?? tree.tree ?? tree, nodes);
  const findings = sourceCheck({ content, mapping, nodes });
  const lines = [
    '# Source check',
    '',
    'Every size in the template must come from Figma. This lists the sizes the Figma node does not draw.',
    '',
    findings.length ? `**${findings.length} value(s) without a Figma source.**` : '**Every checked size has a Figma source.**',
    '',
  ];
  if (findings.length) {
    lines.push('| Figma node | Bricks element | Where | Template | Why |', '|---|---|---|---|---|');
    for (const f of findings) lines.push(`| ${f.figma} (${f.sizing || '-'}) | ${f.bricks} ${f.name} | ${f.where} | ${f.value}px | ${f.why} |`);
    lines.push('');
  }
  lines.push('Limit: only the desktop settings and the responsive rules in `_cssCustom` are read. Phone-frame keys (`_width:mobile_portrait` ...) are compared with the phone frame by `verify`, not here.', '');
  const file = join(dir, 'source-check.md');
  writeFileSync(file, lines.join('\n'));
  return { unsourced: findings.length, file };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const r = writeSourceCheck(process.argv[2]);
  console.log(JSON.stringify(r));
}
