// Responsive contract (E): render a page at several widths and name every element that breaks one rule.
//   overflow   the page scrolls sideways, or an element leaves the screen and no ancestor scrolls it
//   overlap    two siblings in the flow cover each other
//   squeezed   a text box is too narrow to hold its words
//   clipped    a box that hides overflow cuts its own text
//   tall       the element is taller than the screen can explain (a row that stacked)
// `snapshot` runs in the page. `findIssues` is pure, so a test feeds it a snapshot it wrote by hand.
// Twelve fixed widths: small phone, phone, large phone, tablet, the last compact width (991) and the first wide one (992),
// small laptop, laptop, desktop, large desktop, full HD, 2560. A template built from two frames (desktop + phone) is proved at all of them.
// Two phone screens are always checked at their real size (owner's decision 2026-11-30): 360x640 and 412x823. Every other width uses height 900.
export const PHONE_SCREENS = [{ width: 360, height: 640 }, { width: 412, height: 823 }];
export const WIDTHS = [320, 360, 375, 412, 540, 768, 991, 992, 1024, 1280, 1440, 1536, 1920, 2560];
const heightOf = (width) => PHONE_SCREENS.find((s) => s.width === width)?.height ?? 900;
// Tablet and below follow the phone design, laptop and up follow the desktop design (owner's decision 2026-11-30).
export const COMPACT_MAX = 991;
// Laptop small (owner's decision 2026-12-01): the laptop rules and the one-column fallback reach up to 1024px, never further. Wider windows
// follow the desktop layout.
export const LAPTOP_MAX = 1024;

// Runs inside the browser. Keeps only what findIssues reads, so the data is small and stable.
export function snapshotInPage() {
  const out = [];
  const idOf = (el) => (el.id && /^brxe-/.test(el.id) ? el.id.slice(5) : null);
  const walk = (el, parent, depth) => {
    if (depth > 40) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    const r = el.getBoundingClientRect();
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim());
    const row = {
      i: out.length, p: parent, id: idOf(el), tag: el.tagName.toLowerCase(),
      x: Math.round(r.left * 10) / 10, y: Math.round((r.top + scrollY) * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10,
      pos: cs.position, ox: cs.overflowX, oy: cs.overflowY, dis: cs.display, dir: cs.flexDirection,
      sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight,
      text: own.join(' ').length, t: own.join(' ').slice(0, 80), lh: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2 || 16,
      fs: parseFloat(cs.fontSize) || 0, fg: cs.flexGrow, fb: cs.flexBasis, kids: el.children.length, cls: String(el.className?.baseVal ?? el.className ?? ''),
      ...(el.tagName === 'IMG' ? { nw: el.naturalWidth, nh: el.naturalHeight, fit: cs.objectFit } : {}),
    };
    out.push(row);
    for (const c of el.children) if (!['SCRIPT', 'STYLE', 'NOSCRIPT', 'LINK'].includes(c.tagName)) walk(c, row.i, depth + 1);
  };
  walk(document.body, -1, 0);
  return { vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth, rows: out };
}

// Minimum gutter between text and the screen edge, longest comfortable line, tolerated difference between two cards of one design.
export const EDGE = 8;
export const MEASURE = 100;
export const UNEVEN = 4;
const INLINE_REPEAT = new Set(['span', 'a', 'button', 'label']);
const FORM_PARTS = new Set(['input', 'label', 'svg', 'path', 'select', 'textarea']);
const scrolls = (v) => v === 'auto' || v === 'scroll' || v === 'hidden' || v === 'clip';

export function findIssues(shot, { tolerance = 1 } = {}) {
  const { vw, vh = 900, scrollW, rows } = shot;
  const issues = [];
  const at = (i) => rows[i];
  const climb = (row, test) => { for (let p = row.p; p >= 0; p = at(p).p) if (test(at(p))) return true; return false; };
  const tag = (kind, row, detail) => issues.push({ kind, id: row.id ?? nearestId(rows, row), host: nearestId(rows, row), rowHost: nearestRow(rows, row), tag: row.tag, detail });

  const textUnder = new Set();
  for (const r of rows) if (r.text > 0) for (let i = r.i; i >= 0; i = at(i).p) textUnder.add(i);
  const holdsText = (r) => textUnder.has(r.i);
  if (scrollW > vw + tolerance) issues.push({ kind: 'overflow', id: null, tag: 'page', detail: `page ${scrollW}px in a ${vw}px window` });
  // The element that leaves the screen. One report per top-most culprit, not one per descendant.
  const out = new Set();
  for (const r of rows) {
    if (r.pos === 'fixed' || r.w < 1) continue;
    if (r.x + r.w <= vw + tolerance && r.x >= -tolerance) continue;
    // A frame that scrolls (auto, scroll) shows the rest. A frame that only clips (hidden) hides it: harmless for a picture bleeding off
    // the edge, a loss for a box that holds words, so a clipped box with text still counts.
    if (climb(r, (a) => a.ox === 'auto' || a.ox === 'scroll' || ((a.ox === 'hidden' || a.ox === 'clip') && !holdsText(r)))) continue;
    if (r.p >= 0 && out.has(r.p)) { out.add(r.i); continue; }
    out.add(r.i);
    tag('overflow', r, `${Math.round(r.x)}..${Math.round(r.x + r.w)} in a ${vw}px window${scrolls(at(r.p)?.ox) ? ' (cut by a clipping frame)' : ''}`);
  }
  // Siblings in the flow that cover each other.
  const byParent = new Map();
  for (const r of rows) {
    // An inline run (a link inside a sentence) and a styled form control sit over their neighbour by design.
    if (r.pos === 'absolute' || r.pos === 'fixed' || r.w < 1 || r.h < 1 || r.dis === 'inline' || FORM_PARTS.has(r.tag)) continue;
    if (!byParent.has(r.p)) byParent.set(r.p, []);
    byParent.get(r.p).push(r);
  }
  for (const list of byParent.values()) {
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const A = list[a];
        const B = list[b];
        const w = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
        const h = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
        if (w > 8 && h > 8) tag('overlap', A, `covers a sibling by ${Math.round(w)}x${Math.round(h)}px`);
      }
    }
  }
  // A picture that lies over a text of another branch hides it (a mosaic of pinned photos that lost its height and covers the heading).
  const related = (x, y) => { for (let i = x.p; i >= 0; i = at(i).p) if (i === y.i) return true; for (let i = y.p; i >= 0; i = at(i).p) if (i === x.i) return true; return false; };
  // What a picture shows is its box cut by every ancestor that clips (a crop frame): the part outside the frame covers nothing.
  const shown = (r) => {
    let box = { x: r.x, y: r.y, w: r.w, h: r.h };
    for (let i = r.p; i >= 0; i = at(i).p) {
      const a = at(i);
      if (a.ox === 'visible' && a.oy === 'visible') continue;
      const x = Math.max(box.x, a.x), y = Math.max(box.y, a.y);
      box = { x, y, w: Math.min(box.x + box.w, a.x + a.w) - x, h: Math.min(box.y + box.h, a.y + a.h) - y };
      if (box.w <= 0 || box.h <= 0) return null;
    }
    return box;
  };
  const pictures = rows.filter((r) => (r.tag === 'img' || r.tag === 'svg' || r.tag === 'video') && r.w > 40 && r.h > 40).map((r) => ({ ...r, ...(shown(r) ?? { w: 0, h: 0 }) }));
  for (const t of rows) {
    if (!(t.text > 8) || t.w < 1 || t.h < 1) continue;
    for (const pic of pictures) {
      // a picture that comes before the text in the page is a backdrop and paints under it; only a later one lies over it
      if (pic.i < t.i || related(t, pic)) continue;
      const w = Math.min(t.x + t.w, pic.x + pic.w) - Math.max(t.x, pic.x);
      const h = Math.min(t.y + t.h, pic.y + pic.h) - Math.max(t.y, pic.y);
      if (w > 0 && h > 0 && (w * h) / (t.w * t.h) > 0.5) { tag('covers', pic, `a picture covers the text "${String(t.t).slice(0, 30)}"`); break; }
    }
  }
  // The same long sentence shown twice at one width: a desktop block and a phone block that are both visible.
  // A sentence on three or more cards is a repeated design. Two of one size under one parent are repeated cards too.
  const chain = (r) => { const c = []; for (let i = r.i; i >= 0; i = at(i).p) c.push(at(i)); return c.reverse(); };
  const groups = new Map();
  for (const r of rows) {
    const key = String(r.t ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (key.length < 24 || r.w < 1 || r.h < 1) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  for (const [key, list] of groups) {
    if (list.length !== 2) continue;
    const a = chain(list[0]), b = chain(list[1]);
    let k = 0;
    while (k < a.length && k < b.length && a[k].i === b[k].i) k++;
    const sa = a[k], sb = b[k];
    if (sa && sb && Math.abs(sa.w - sb.w) <= 2 && Math.abs(sa.h - sb.h) <= 2) continue;
    // a heading and the label of its own button, or a link repeating a title, say the same words on purpose
    if (INLINE_REPEAT.has(list[0].tag) || INLINE_REPEAT.has(list[1].tag)) continue;
    if ([...a, ...b].some((x) => x.tag === 'button' || x.tag === 'a')) continue; // a title and the label of its own control
    tag('duplicate', list[1], `"${key.slice(0, 40)}" is shown twice`);
  }
  // Text that touches the screen edge: a section content with no gutter. Only text in the flow counts; a backdrop may bleed.
  for (const r of rows) {
    if (!(r.text > 2) || r.pos === 'absolute' || r.pos === 'fixed' || r.dis === 'inline' || r.w < 1) continue;
    if (r.x < EDGE - tolerance || r.x + r.w > vw - EDGE + tolerance) {
      if (climb(r, (a) => scrolls(a.ox))) continue;
      tag('edge', r, `text at ${Math.round(r.x)}..${Math.round(r.x + r.w)} in a ${vw}px window (gutter under ${EDGE}px)`);
    }
  }
  // Pictures: stretched out of their own ratio, enlarged far past their pixels, or taller than the screen can explain.
  for (const r of rows) {
    if (r.tag !== 'img' || !(r.nw > 0) || r.w < 40 || r.h < 40) continue;
    if (r.w > r.nw * 1.5) tag('enlarged', r, `shown ${Math.round(r.w)}px wide, the file is ${r.nw}px wide`);
    if (r.h > vh * 1.2 && r.h > r.w * 1.2) tag('long-picture', r, `a picture ${Math.round(r.h)}px tall in a ${vh}px screen`);
  }
  for (const r of rows) {
    // squeezed = the words cannot fit in the width (a 5px mock-up label in 47px is as wide as it should be)
    if (r.text > 8 && r.w > 0 && r.w < 48 && r.text * r.lh * 0.4 > r.w * 1.5 && r.dis !== 'inline') tag('squeezed', r, `${r.text} characters in ${Math.round(r.w)}px`);
    if (scrolls(r.oy) && r.oy !== 'auto' && r.sh > r.ch + 2 && r.text > 0) tag('clipped', r, `content ${r.sh}px in a ${r.ch}px box`);
    // A line of text that wraps into a tower: more than 12 lines in a text box less than 200px wide.
    if (r.text > 0 && r.h / r.lh > 12 && r.w < 200) tag('tall', r, `${Math.round(r.h / r.lh)} lines in ${Math.round(r.w)}px`);
  }
  return issues;
}

// The closest ancestor that lays its children out in a row: when a text is squeezed, that row shares the width badly.
function nearestRow(rows, row) {
  for (let p = row.p; p >= 0; p = rows[p].p) if (rows[p].id && rows[p].dis.includes('flex') && rows[p].dir === 'row') return rows[p].id;
  return null;
}

function nearestId(rows, row) {
  for (let p = row.p; p >= 0; p = rows[p].p) if (rows[p].id) return rows[p].id;
  return null;
}

// Opens the page headless at every width. Returns { width: issues[] }.
export async function auditPage(url, { widths = WIDTHS, settle = 900, shotDir = null } = {}) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  const result = {};
  const shots = {};
  try {
    for (const width of widths) {
      const page = await browser.newPage({ viewport: { width, height: heightOf(width) } });
      await page.goto(url, { waitUntil: 'networkidle' }).catch(() => {});
      await page.waitForTimeout(settle);
      const shot = await page.evaluate(snapshotInPage);
      shots[width] = shot;
      result[width] = findIssues(shot);
      if (shotDir && PHONE_SCREENS.some((s) => s.width === width)) await page.screenshot({ path: `${shotDir}/check.${width}x${heightOf(width)}.png`, fullPage: true });
      await page.close();
    }
    restackedByWidth(shots, result);
    typeScaleByWidth(shots, result);
    unevenByWidth(shots, result);
    sameShapeByWidth(shots, result);
  } finally {
    await browser.close();
  }
  return result;
}

// The wide range (laptop and up) is the desktop design. A row that Figma draws as a row is still a row at 992, 1024 and 1280, and it has
// the same number of lines there as at the desktop width: a rule may shrink it, never stack or wrap it. No pasted frame draws those
// widths, so a stack or a wrap there came from a rule, not from the designer.
// Lines of a row: children whose boxes overlap in height share a line (a centred icon beside a taller text is one line, not two).
const lineCount = (shot, id) => {
  const el = shot.rows.find((r) => r.id === id);
  if (!el) return 0;
  const kids = shot.rows.filter((r) => r.p === el.i && r.w > 0 && r.h > 0 && r.pos !== 'absolute').sort((a, b) => a.y - b.y);
  let lines = 0, bottom = -Infinity;
  for (const k of kids) {
    if (k.y >= bottom - 1) { lines += 1; bottom = k.y + k.h; } else bottom = Math.max(bottom, k.y + k.h);
  }
  return lines;
};
export function restackedByWidth(shots, result, { desktop = 1440, bands = null } = {}) {
  const base = shots[desktop];
  if (!base) return result;
  const wide = bands ?? Object.keys(shots).map(Number).filter((w) => w > COMPACT_MAX && w < desktop);
  const rowIds = new Set(base.rows.filter((r) => r.id && r.dis.includes('flex') && r.dir === 'row').map((r) => r.id));
  for (const w of wide) {
    const shot = shots[w];
    if (!shot) continue;
    for (const r of shot.rows) {
      if (!(r.id && rowIds.has(r.id) && r.dis.includes('flex'))) continue;
      if (r.dir.startsWith('column')) result[w].push({ kind: 'restacked', id: r.id, tag: r.tag, detail: `row at ${desktop}px, column at ${w}px` });
      else if (lineCount(shot, r.id) > lineCount(base, r.id)) result[w].push({ kind: 'rewrapped', id: r.id, tag: r.tag, detail: `${lineCount(base, r.id)} line(s) at ${desktop}px, ${lineCount(shot, r.id)} at ${w}px` });
    }
  }
  return result;
}

// Cards of one design that sit on one line. Two cards of the same shape (same child count, same basis) differ in size only when their copy
// differs, and that is Figma's own doing. So the check is against the reference width of the range (375 for compact, 1440 for wide):
// two cards that are one size there and two sizes here were broken by a rule.
export function unevenPairs(shot) {
  const out = new Map();
  const byParent = new Map();
  for (const r of shot.rows) {
    if (!r.id || r.pos === 'absolute' || r.pos === 'fixed' || r.w < 1 || r.h < 1 || r.dis === 'inline') continue;
    if (!byParent.has(r.p)) byParent.set(r.p, []);
    byParent.get(r.p).push(r);
  }
  for (const list of byParent.values()) {
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const A = list[a], B = list[b];
        if (A.tag !== B.tag || A.kids !== B.kids || A.kids < 1 || A.cls !== B.cls || A.fb !== B.fb || A.fg !== B.fg || Math.abs(A.y - B.y) >= 4) continue;
        const dh = Math.abs(A.h - B.h);
        const dw = A.fg === '0' ? Math.abs(A.w - B.w) : 0;
        out.set(`${A.id}|${B.id}`, { id: B.id, tag: B.tag, dh, dw });
      }
    }
  }
  return out;
}
export function unevenByWidth(shots, result, { compact = 375, wide = 1440 } = {}) {
  const ref = { [compact]: unevenPairs(shots[compact] ?? { rows: [] }), [wide]: unevenPairs(shots[wide] ?? { rows: [] }) };
  for (const w of Object.keys(shots).map(Number)) {
    const base = w <= COMPACT_MAX ? ref[compact] : ref[wide];
    const baseShot = w <= COMPACT_MAX ? shots[compact] : shots[wide];
    if (!baseShot || w === compact || w === wide) continue;
    for (const [key, v] of unevenPairs(shots[w])) {
      const was = base.get(key);
      if (!was) continue; // not on one line at the reference width: a wrap, not a size
      if ((v.dh > UNEVEN && was.dh <= UNEVEN) || (v.dw > UNEVEN && was.dw <= UNEVEN)) result[w].push({ kind: 'uneven', id: v.id, tag: v.tag, detail: `same card, ${Math.round(v.dh)}px taller and ${Math.round(v.dw)}px wider than its neighbour (one size at ${w <= COMPACT_MAX ? compact : wide}px)` });
    }
  }
  return result;
}

// A picture keeps the ratio it has at the reference width of its range (the frame's own number: 375 compact, 1440 wide): a box that is
// stretched out of it here was reshaped by a rule. A crop Figma drew (a stretched fill, a cover) is the same at the reference, so it passes.
// A line of prose keeps its length too: a column that grew with the window runs over 100 characters and over 1.25 times its length at the
// reference width. Both checks are against the reference, never against a fixed number alone, because the design may draw either.
export function sameShapeByWidth(shots, result, { compact = 375, wide = 1440 } = {}) {
  const ratio = (r) => (r.fit === 'cover' || r.fit === 'contain' || r.fit === 'scale-down' || r.fit === 'none' ? null : r.w / r.h);
  const refs = { [compact]: shots[compact], [wide]: shots[wide] };
  for (const w of Object.keys(shots).map(Number)) {
    const ref = w <= COMPACT_MAX ? refs[compact] : refs[wide];
    if (!ref || w === compact || w === wide) continue;
    const before = new Map(ref.rows.filter((r) => r.id).map((r) => [r.id, r]));
    for (const r of shots[w].rows) {
      const was = r.id && before.get(r.id);
      if (!was) continue;
      if (r.tag === 'img' && r.w >= 40 && r.h >= 40 && was.tag === 'img') {
        const a = ratio(r), b = ratio(was);
        if (a != null && b != null && Math.abs(a / b - 1) > 0.03) result[w].push({ kind: 'distorted', id: r.id, tag: r.tag, detail: `ratio ${a.toFixed(2)} here, ${b.toFixed(2)} at ${w <= COMPACT_MAX ? compact : wide}px` });
      }
      const per = (x) => (x.text > 160 && x.h / x.lh >= 1.5 ? x.text / Math.round(x.h / x.lh) : 0);
      if (per(r) > MEASURE && per(r) > per(was) * 1.25) result[w].push({ kind: 'measure', id: r.id, tag: r.tag, detail: `${Math.round(per(r))} characters per line (${Math.round(per(was))} at ${w <= COMPACT_MAX ? compact : wide}px)` });
    }
  }
  return result;
}

// A heading or a text is not smaller on a wider window: the type scale only grows (or stays) from the phone to the desktop.
export function typeScaleByWidth(shots, result) {
  const widths = Object.keys(shots).map(Number).sort((a, b) => a - b);
  for (let i = 1; i < widths.length; i++) {
    const prev = new Map(shots[widths[i - 1]].rows.filter((r) => r.id && r.text > 8).map((r) => [r.id, r.fs]));
    for (const r of shots[widths[i]].rows) {
      if (!(r.id && r.text > 8) || !prev.has(r.id)) continue;
      if (r.fs < prev.get(r.id) - 1) result[widths[i]].push({ kind: 'type-inverted', id: r.id, tag: r.tag, detail: `${r.fs}px at ${widths[i]}px, ${prev.get(r.id)}px at ${widths[i - 1]}px` });
    }
  }
  return result;
}

export function report(result) {
  const lines = [];
  for (const [width, issues] of Object.entries(result)) {
    const by = {};
    for (const i of issues) by[i.kind] = (by[i.kind] ?? 0) + 1;
    lines.push(`${width}px: ${issues.length ? Object.entries(by).map(([k, n]) => `${k} ${n}`).join(', ') : 'ok'}`);
  }
  return lines.join('\n');
}
