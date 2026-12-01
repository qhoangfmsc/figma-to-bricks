// Safe mode: a container that cannot be understood, or that the audit saw break, becomes one plain column.
// It looks less like Figma and it never breaks. Every container that falls back is written to intent.safe.json
// with the issue that caused it, and the build report lists them. Nothing falls back silently.
import { auditPage, PHONE_SCREENS, WIDTHS } from './audit.mjs';

const KINDS = new Set(['overflow', 'overlap', 'squeezed', 'tall', 'clipped', 'restacked', 'covers']); // edge, distorted, enlarged, long-picture, measure, uneven, rewrapped and type-inverted are reported, never turned into a column
const NEVER = new Set(['slider-nested', 'tabs-nested', 'accordion-nested', 'form']); // a component owns its own responsive rule

// The container to fall back for each issue: the box that holds the offender, never the offender itself.
export function safeTargets(issues, content) {
  const byId = new Map(content.map((e) => [e.id, e]));
  const out = new Map();
  for (const issue of issues) {
    if (!KINDS.has(issue.kind)) continue;
    // A squeezed or tall text is a row that shared its width badly: the row falls back, not the box around the text.
    const id = (issue.kind === 'squeezed' || issue.kind === 'tall') && issue.rowHost ? issue.rowHost : issue.host;
    const el = byId.get(id);
    // A component keeps its own rule. Its issue is a component bug, listed in the report, not hidden by a column.
    if (!el || NEVER.has(el.name) || el.settings?._position === 'absolute') continue;
    if (!out.has(id)) out.set(id, { why: `${issue.kind}: ${issue.detail}`, widths: new Set() });
    if (issue.width != null) out.get(id).widths.add(issue.width);
  }
  return out;
}

// The rule for one safe container, written under the Figma frame width.
export function safeCss(template, id, cap) {
  const content = template.content ?? [];
  const sel = (x) => `#brxe-${x}`;
  const kids = content.filter((c) => c.parent === id && c.settings?._display !== 'none');
  const rules = [`${sel(id)} { flex-direction: column; flex-wrap: nowrap; align-items: stretch; width: 100%; max-width: 100%; height: auto; min-height: 0; }`];
  const TEXT = new Set(['text-basic', 'heading', 'text-link', 'button']);
  const holdsPicture = (e, d = 0) => e.name === 'image' || (d < 6 && content.some((x) => x.parent === e.id && holdsPicture(x, d + 1)));
  const holdsText = (e, d = 0) => d < 6 && content.some((x) => x.parent === e.id && (TEXT.has(x.name) || holdsText(x, d + 1)));
  for (const c of kids) {
    // A pinned backdrop (an absolute box with no text and no picture) is decoration: the column leaves it where Figma put it.
    // A pinned picture is content: it joins the column.
    if (c.settings?._position === 'absolute' && !holdsText(c) && !holdsPicture(c)) continue;
    rules.push(`${sel(c.id)} { position: static; left: auto; right: auto; top: auto; bottom: auto; transform: none; width: 100%; max-width: 100%; min-width: 0; height: auto; flex: 0 0 auto; margin-left: 0; margin-right: 0; }`);
  }
  return `/*i:safe:${id}*/ @media (max-width: ${cap}px) { ${rules.join(' ')} }`;
}

// ids: container ids, or { id: upTo } where upTo is the widest width the fallback holds (null: the whole frame width).
export function applySafe(template, ids, cap) {
  const byId = new Map((template.content ?? []).map((e) => [e.id, e]));
  const entries = Array.isArray(ids) ? ids.map((id) => [id, null]) : Object.entries(ids);
  for (const [id, upTo] of entries) {
    const el = byId.get(id);
    if (!el) continue;
    const s = el.settings ??= {};
    if (String(s._cssCustom ?? '').includes(`/*i:safe:${id}*/`)) continue;
    s._cssCustom = [s._cssCustom, safeCss(template, id, upTo != null ? Math.min(upTo, cap) : cap)].filter(Boolean).join(' ');
  }
  return template;
}

// Renders the pushed template, names the containers that break, and records them. Returns what is new.
export async function auditAndRecord(ws, template, url, { widths = WIDTHS } = {}) {
  const result = await auditPage(url, { widths, shotDir: ws.dir });
  const issues = Object.entries(result).flatMap(([w, list]) => list.map((i) => ({ ...i, width: Number(w) })));
  const known = ws.readJson('intent.safe.json', { containers: {} });
  const added = {};
  for (const [id, { why, widths: seen }] of safeTargets(issues, template.content ?? [])) {
    if (known.containers[id]) continue;
    // The fallback holds only up to the next audited width above the widest one that broke: a container that broke at 1024 is one column
    // there and keeps its own layout at 1440 and above.
    const worst = Math.max(...seen, 0);
    const above = widths.filter((w) => w > worst).sort((a, b) => a - b)[0];
    const upTo = above != null ? above - 1 : null;
    known.containers[id] = { why, upTo };
    added[id] = why;
  }
  ws.writeJson('intent.safe.json', known);
  ws.writeJson('intent.audit.json', result);
  const phone = PHONE_SCREENS.map(({ width, height }) => ({ size: `${width}x${height}`, issues: (result[width] ?? []).length, shot: `check.${width}x${height}.png` }));
  return { added, result, total: issues.length, phone };
}
