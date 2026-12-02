// Intent layout: the responsive engine of the refactor (owner's decision 2026-11-27, tested on page 2 only).
//
// The chain this engine replaced decided from the px of the 1440 frame
// ("the row does not fit, so it stacks"). One global rule then touches every container, and each fix
// for one container broke another. Here every container is named once by its SHAPE, and each shape has
// exactly one way to become responsive:
//
//   stack      vertical Auto Layout                      nothing to do, only the overflow guard
//   row        children differ, some are small           children may shrink, never wrap
//   split      two or more wide children that differ     wraps by itself when the pieces no longer fit
//   wrap-grid  children of one drawn size (cards)        wraps by itself, the card count follows the room
//   grid       Figma GRID layout with px tracks          equal tracks auto-fit, unequal tracks fall back to one column
//   scroll     the clip frame already scrolls            left alone
//   overlay    absolute children inside a px host        left / width become a share of the host
//
// A rule is written only for the widths no pasted frame drew (the band). The widths a pasted frame drew
// keep its numbers. The overflow guard is the exception: it is always on under the Figma frame width
// because it cannot change a look that already fits.
// See process/docs/INTENT-LAYOUT.md for the conventions.
import { applyCompareTablet } from '../../write-bricks/components/compare-table.mjs';
import { componentContracts } from './contracts.mjs';
import { LAPTOP_MAX } from './audit.mjs';
import { SPACE_STEP, TYPE_STEP, scaleSides, scaleType } from '../phone.mjs';

const px = (v) => (typeof v === 'string' && v.endsWith('px') ? parseFloat(v) : null);
const width = (s) => px(s?._width) ?? px(s?._widthMax) ?? px(s?._flexBasis);
const classes = (s) => `${s?._cssClasses ?? ''} ${s?._hidden?._cssClasses ?? ''}`;
const TEXT = new Set(['text-basic', 'heading', 'text-link', 'button']);
const COMPONENT = new Set(['tabs-nested', 'accordion-nested', 'slider-nested', 'form']);
const r1 = (n) => Math.round(n * 10) / 10;
const near = (a, b, tol = 2) => a != null && b != null && Math.abs(a - b) <= tol;

// Below this width a child is an icon, a badge or a number: it keeps its size and the row is not a layout.
export const SMALL = 80;
// Two children this wide beside each other are two blocks, not an icon and a label.
export const WIDE = 200;
// Tablet and below follow the phone design; laptop and up follow the desktop design (owner's decision 2026-11-30).
export const COMPACT_MAX = 991;

export function classify(template) {
  const content = template.content ?? [];
  const kids = new Map();
  for (const e of content) {
    if (!kids.has(e.parent)) kids.set(e.parent, []);
    kids.get(e.parent).push(e);
  }
  const byId = new Map(content.map((e) => [e.id, e]));
  const flow = (e) => (kids.get(e.id) ?? []).filter((c) => c.settings?._position !== 'absolute' && c.settings?._display !== 'none');
  const hasText = (e, depth = 0) => depth < 6 && (kids.get(e.id) ?? []).some((c) => TEXT.has(c.name) || hasText(c, depth + 1));
  const hasImage = (e, depth = 0) => depth < 6 && (kids.get(e.id) ?? []).some((c) => c.name === 'image' || hasImage(c, depth + 1));
  const picture = (e) => {
    const s = e.settings ?? {};
    if (s._position === 'absolute' || width(s) == null || px(s._height) == null) return false;
    return e.name === 'image' || (hasImage(e) && !hasText(e));
  };
  const insideScroll = (e) => {
    for (let p = byId.get(e.parent), n = 0; p && n < 40; p = byId.get(p.parent), n++) if (p.settings?._overflow === 'auto') return true;
    return false;
  };
  const kind = new Map();
  for (const e of content) {
    const s = e.settings ?? {};
    if (s._position === 'absolute') continue;
    if (e.name === 'slider-nested') { kind.set(e.id, 'scroll'); continue; }
    if (/\btab-menu\b/.test(classes(s))) { kind.set(e.id, 'scroll'); continue; }
    const items = flow(e);
    if (!items.length) continue;
    if (s._display === 'grid' && s._gridTemplateColumns) { kind.set(e.id, 'grid'); continue; }
    if (s._direction !== 'row') {
      kind.set(e.id, 'stack');
      continue;
    }
    if (s._overflow === 'auto' || insideScroll(e)) { kind.set(e.id, 'scroll'); continue; }
    const sizes = items.map((c) => width(c.settings));
    const gap = px(s._columnGap) ?? px(s._gap) ?? 0;
    const known = sizes.filter((n) => n != null);
    const total = known.reduce((n, w) => n + w, 0) + gap * Math.max(0, items.length - 1);
    if (items.length < 2 || total <= 320) { kind.set(e.id, 'row'); continue; }
    // Cards: two or more children drawn at one size. The count that fits is the browser's decision.
    const first = items[0];
    const w0 = width(first.settings);
    const h0 = px(first.settings?._height);
    const same = w0 != null && w0 >= 120 && items.length >= 2
      && items.every((c) => near(width(c.settings), w0) && (h0 == null || px(c.settings?._height) == null || near(px(c.settings?._height), h0)));
    if (same) { kind.set(e.id, 'wrap-grid'); continue; }
    const wide = items.filter((c) => (width(c.settings) ?? 0) >= WIDE || (c.settings?._flexGrow && !width(c.settings) && (hasText(c) || hasImage(c))));
    kind.set(e.id, wide.length >= 2 ? 'split' : 'row');
  }
  return { kind, kids, byId, flow, picture, hasText, hasImage };
}

const band = (max, floor) => {
  const cap = Math.floor(max);
  const low = Math.floor(Number(floor) || 0);
  if (!(cap >= 1) || cap <= low) return null;
  return low > 0 ? `@media (max-width: ${cap}px) and (min-width: ${low + 1}px)` : `@media (max-width: ${cap}px)`;
};
const put = (s, marker, rule) => {
  if (String(s._cssCustom ?? '').includes(marker)) return;
  s._cssCustom = [s._cssCustom, rule].filter(Boolean).join(' ');
};
const mark = (id, tag) => `/*i:${tag}:${id}*/`;

// frameWidth: the Figma frame width, the cap of every rule. coveredUntil: widest width a pasted frame drew
// (0 when none). Returns the class of every container, for intent.json.
export function fitIntent(template, { frameWidth, coveredUntil = 0, keep = [], drawn = null, anchors = null, phoneWidth = null } = {}) {
  const cap = Math.floor(Number(frameWidth) || 0) - 1;
  const content = template.content ?? [];
  if (cap < 1 || !content.length) return { kinds: {} };
  const model = classify(template);
  const { kind, kids, byId, flow, picture, hasText } = model;
  const under = `@media (max-width: ${cap}px)`;
  const open = band(cap, coveredUntil);
  const holdsFixedWidth = (id, depth = 0) => depth < 8 && (kids.get(id) ?? []).some((c) => c.settings?._position !== 'absolute' && (px(c.settings?._width) > 0 || holdsFixedWidth(c.id, depth + 1)));
  // The two ranges. A pasted phone frame owns the compact range (coveredUntil reaches 991 when no tablet frame was pasted).
  const wideBand = band(cap, Math.max(coveredUntil, COMPACT_MAX));
  const narrowBand = band(Math.min(cap, COMPACT_MAX), coveredUntil);
  // A pasted frame owns an element only when it drew it. What the frame did not draw (a pane grafted from another link, a block only
  // the desktop has) takes the shape rules at every width under the Figma frame.
  const LAPTOP = LAPTOP_MAX;
  const laptop = `@media (max-width: ${Math.min(cap, LAPTOP)}px)`;
  // A frame whose content is centred (the root centres its children): a box pinned in it keeps its distance from the frame's centre.
  const GUTTER = 16;
  const centred = content.some((e) => (e.parent === 0 || !byId.has(e.parent)) && e.settings?._alignItems === 'center');
  const bandOf = (e) => (!drawn || drawn.has(e.id) ? open : under);
  const out = {};

  // A host that pins boxes INSIDE its drawn width (cards drawn side by side with absolute offsets): when the window is narrower than that width plus the
  // two gutters the host is clamped, the offsets no longer fit, and sliding one card over its neighbour is wrong. The whole host scales down instead.
  // Boxes that poke out of the host (a badge on its edge) keep the slide rule below.
  const scaleHosts = new Map();
  for (const e of content) {
    if (e.settings?._position !== 'absolute') continue;
    const host = byId.get(e.parent);
    const hw = px(host?.settings?._width) ?? anchors?.get(host?.id)?.w ?? null; // a host that fills its parent: the width Figma drew it at
    const left = px(e.settings._left), w = px(e.settings._width);
    if (hw == null || left == null || w == null || left < 0 || left + w > hw + 0.5) continue;
    scaleHosts.set(host.id, hw);
  }
  for (const [hostId, hw] of scaleHosts) {
    const hs = byId.get(hostId).settings;
    const need = Math.ceil(hw + GUTTER * 2);
    for (let lo = Math.max(COMPACT_MAX + 1, 0); lo < Math.min(need, cap + 1); lo += 32) {
      const hi = Math.min(lo + 31, need - 1, cap);
      const z = Math.floor(((lo - GUTTER * 2) / hw) * 1000) / 1000;
      const q = band(hi, lo - 1);
      if (q) put(hs, mark(hostId, `zs${lo}`), `${mark(hostId, `zs${lo}`)} ${q} { body #brxe-${hostId} { zoom: ${z}; } }`);
    }
  }

  // Guard: always under the frame. Nothing here can change a look that already fits.
  for (const e of content) {
    const s = e.settings ??= {};
    const id = e.id;
    const sel = `#brxe-${id}`;
    if (s._position === 'absolute') {
      // A pinned box never reaches past the right edge of the box it is pinned in: its left offset is taken off its room.
      const left = typeof s._left === 'string' && /^\d*\.?\d+(px|%)$/.test(s._left) && parseFloat(s._left) > 0 ? s._left : null;
      // Wide range, centred frame: the box keeps its drawn size and the 16px gutter to the screen edge. Figma draws it from the frame's centre,
      // so the distance D from that centre to the box's far edge is fixed; under 2 x D the window has no room for it and the box slides left by
      // the missing half. (The guard below would shrink the box to the width of its column instead.)
      const anchor = anchors?.get(id);
      const scaled = scaleHosts.has(e.parent);
      const place = !scaled && centred && wideBand && anchor && px(s._left) != null && px(s._width) != null && cap + 1 > 0
        ? { reach: anchor.x + anchor.w - (cap + 1) / 2 + GUTTER } : null;
      // Sliding left only works when the window has room for the whole box plus its two gutters. A box wider than that (a rule that spans the
      // content column, 1140px in a 1024px window) cannot slide: it would leave the screen on the left and push the page on the right. Under that
      // width it keeps its left offset and takes the column's width, like in the compact range.
      const slideFloor = place ? Math.max(COMPACT_MAX, Math.ceil(anchor.w + GUTTER * 2) - 1) : COMPACT_MAX;
      if (place && place.reach > 0) {
        const to = Math.min(cap, Math.floor(place.reach * 2));
        const z = band(to, slideFloor);
        if (z) put(s, mark(id, 'x'), `${mark(id, 'x')} ${z} { ${sel} { left: calc(${px(s._left)}px + 50vw - ${r1(place.reach)}px); max-width: none; } }`);
      }
      const guard = place ? band(Math.min(cap, slideFloor), 0) : scaled ? band(Math.min(cap, COMPACT_MAX), 0) : under;
      if (left && guard) put(s, mark(id, 'a'), `${mark(id, 'a')} ${guard} { ${sel} { max-width: calc(100% - ${left}); } }`);
      continue;
    }
    // A picture Figma stretches into a box (object-fit: fill) keeps the ratio of that box in the wide range: the box grows and shrinks with its
    // column, so a fixed height would pull the picture out of shape. The phone frame draws its own fit and ratio.
    const drawnBox = anchors?.get(id);
    if (e.name === 'image' && s._objectFit === 'fill' && drawnBox?.h > 0 && drawnBox?.w > 0 && wideBand) {
      put(s, mark(id, 'r'), `${mark(id, 'r')} ${wideBand} { ${sel} { height: auto; aspect-ratio: ${r1(drawnBox.w)} / ${r1(drawnBox.h)}; } }`);
    }
    const parentKind = kind.get(e.parent);
    const decls = [];
    const w = px(s._width);
    const wmax = px(s._widthMax);
    // A fixed width never passes its parent. A drawn cap (_widthMax px) stays a cap: min(cap, 100%).
    const basis = px(s._flexBasis);
    // A picture frame inside a clipping parent may be wider than the parent: that is a crop (a photo larger than its card). The parent already keeps
    // the page from scrolling, and a clamp would squeeze the photo out of its ratio. A box with words keeps the clamp.
    const crop = ['hidden', 'clip'].includes(byId.get(e.parent)?.settings?._overflow) && !hasText(e);
    // A box Figma hugs (width auto) that holds a child of a fixed px width is as wide as that child: a percentage max-width on the child does not
    // count in the parent's own intrinsic size, so the hug box keeps the drawn width and pushes the page sideways. It may not pass its parent either.
    const hugsFixed = (w == null && wmax == null && basis == null) && holdsFixedWidth(e.id);
    if (!crop && (w != null || basis != null || hugsFixed || (wmax != null && (s._width == null || s._width === 'auto')))) decls.push(wmax != null ? `max-width: min(${wmax}px, 100%)` : 'max-width: 100%');
    // A flex item defaults to min-width auto: a long word or a fixed child holds it open and the page scrolls.
    if (parentKind && parentKind !== 'scroll' && s._widthMin == null) decls.push('min-width: 0');
    if (TEXT.has(e.name) && e.name !== 'button') decls.push('overflow-wrap: break-word');
    // A line Figma draws unwrapped (pre, nowrap) may wrap when its box is narrower than the frame: it never pushes the page sideways.
    // A button keeps its one line.
    if (TEXT.has(e.name) && e.name !== 'button' && s._typography?.['white-space'] === 'pre') decls.push('white-space: pre-wrap');
    if (TEXT.has(e.name) && e.name !== 'button' && s._typography?.['white-space'] === 'nowrap') decls.push('white-space: normal');
    // The next two change a size, so they run only where no pasted frame drew this width.
    const sized = [];
    // A box with a drawn px height that holds text grows with the text, or the text leaves the box.
    // Only below the laptop width: a frame wider than 1440 still shows its drawn heights at 1920. A box whose text is pinned
    // (absolute children) gets its height from the pins, not from the text, so it keeps it.
    const pinned = (kids.get(e.id) ?? []).some((c) => c.settings?._position === 'absolute');
    if (px(s._height) != null && !picture(e) && hasText(e) && !pinned && !COMPONENT.has(e.name)) sized.push('height: auto');
    if (picture(e)) sized.push('max-width: 100%', 'height: auto', `aspect-ratio: ${r1(width(s))} / ${r1(px(s._height))}`, 'flex-shrink: 1');
    // A box that holds text never has a fixed height, at any width, drawn or not: the drawn height is its floor (min-height), so at the drawn
    // width it is the number Figma has, and when the text needs more room the box grows. Pinned boxes and components keep their own contract.
    if (!picture(e) && hasText(e) && !pinned && !COMPONENT.has(e.name) && s._position !== 'absolute') {
      const phoneH = px(s['_height:mobile_portrait']) ?? px(s._height);
      const deskH = px(s._height);
      const floorRule = (h, media) => h > 0 && put(s, mark(id, media.tag), `${mark(id, media.tag)} ${media.q} { body ${sel} { height: auto; min-height: ${r1(h)}px; } }`);
      floorRule(phoneH, { tag: 'hp', q: `@media (max-width: ${Math.min(cap, COMPACT_MAX)}px)` });
      if (cap > COMPACT_MAX) floorRule(deskH, { tag: 'hd', q: `@media (max-width: ${cap}px) and (min-width: ${COMPACT_MAX + 1}px)` });
    }
    const sizedBand = bandOf(e) === under ? laptop : bandOf(e) && band(Math.min(cap, LAPTOP), coveredUntil);
    if (sized.length && sizedBand) put(s, mark(id, 'z'), `${mark(id, 'z')} ${sizedBand} { ${sel} { ${sized.join('; ')}; } }`);
    if (decls.length) put(s, mark(id, 'g'), `${mark(id, 'g')} ${under} { ${sel} { ${[...new Set(decls)].join('; ')}; } }`);
  }

  // Gutter: a frame wider than its content centres that content (Figma draws 1140px in a 2284px frame). When the window is
  // narrower than the content plus two gutters, the content would touch the screen edge. The section keeps 16px on each side.
  for (const e of content) {
    if (e.parent !== 0 && byId.has(e.parent)) continue;
    const s = e.settings ??= {};
    let inner = 0;
    const walk = (id, depth) => {
      for (const c of kids.get(id) ?? []) {
        if (c.settings?._position === 'absolute') continue;
        inner = Math.max(inner, px(c.settings?._width) ?? 0, px(c.settings?._widthMax) ?? 0);
        if (depth < 3) walk(c.id, depth + 1);
      }
    };
    walk(e.id, 0);
    if (inner < 320) continue;
    const need = Math.ceil(inner + GUTTER * 2);
    const side = (k) => px(s._padding?.[k]) ?? 0;
    const decl = ['left', 'right'].filter((k) => side(k) < GUTTER).map((k) => `padding-${k}: ${GUTTER}px`);
    if (!decl.length) continue;
    const zones = [wideBand && band(Math.min(cap, need), Math.max(coveredUntil, COMPACT_MAX)), narrowBand && band(Math.min(cap, need, COMPACT_MAX), coveredUntil)].filter(Boolean);
    zones.forEach((z, i) => put(s, mark(e.id, `u${i}`), `${mark(e.id, `u${i}`)} ${z} { body #brxe-${e.id} { ${decl.join('; ')}; } }`));
  }

  // Shape rules, only where no pasted frame drew the width. Two ranges (owner's decision 2026-11-30):
  //   compact (<= 991, tablet and below): the phone layout. A container the shape rules lay out may wrap, the browser decides the count.
  //   wide (>= 992, laptop and up): the desktop layout. The line count Figma drew stays; pieces only shrink, they never wrap or restack.
  const narrowOf = (e) => (!drawn || drawn.has(e.id) ? narrowBand : band(Math.min(cap, COMPACT_MAX), 0));
  for (const e of content) {
    const k = kind.get(e.id);
    if (k) out[e.id] = k;
    const zone = narrowOf(e);
    const wideZone = wideBand;
    if (!['wrap-grid', 'split', 'row', 'stack', 'grid'].includes(k) || (!zone && !wideZone)) continue;
    const s = e.settings ??= {};
    const items = flow(e);
    const gap = px(s._columnGap) ?? px(s._gap) ?? 0;
    if (k === 'grid') {
      // Figma's grid draws px tracks. Compact: equal tracks become as many columns as fit (each at least the drawn track); tracks of
      // different widths cannot be fitted by a rule, so that grid takes one column (listed in intent.json).
      // Wide: the drawn column count stays, each track keeps its drawn share.
      const tracks = String(s._gridTemplateColumns).trim().split(/\s+/);
      const sizes = tracks.map((t) => px(t));
      if (sizes.some((n) => n == null)) continue;
      const equal = sizes.every((n) => near(n, sizes[0]));
      const columns = equal ? `repeat(auto-fit, minmax(min(${Math.round(sizes[0])}px, 100%), 1fr))` : 'minmax(0, 1fr)';
      if (!equal) out[e.id] = 'grid-single';
      if (zone) put(s, mark(e.id, 'd'), `${mark(e.id, 'd')} ${zone} { #brxe-${e.id} { grid-template-columns: ${columns}; grid-template-rows: none; grid-auto-rows: auto; } }`);
      if (wideZone) put(s, mark(e.id, 'w'), `${mark(e.id, 'w')} ${wideZone} { #brxe-${e.id} { grid-template-columns: ${sizes.map((n) => `minmax(0, ${r1(n)}fr)`).join(' ')}; } }`);
      continue;
    }
    if (k === 'wrap-grid' || k === 'split') {
      // Compact: the pieces wrap by themselves: each asks for its drawn width (a block of text never more than 360px) and
      // takes the rest of the line. No width of the window is named, so 1032 and 1200 follow the same rule.
      const rowGap = px(s._rowGap) ?? gap;
      if (zone) put(s, mark(e.id, 'p'), `${mark(e.id, 'p')} ${zone} { #brxe-${e.id} { flex-wrap: wrap; row-gap: ${rowGap}px; } }`);
      // Wide: a row Figma drew in one line stays in one line, a drawn wrap keeps its drawn count per line. Every piece may shrink.
      const perLine = s._flexWrap === 'wrap' && k === 'wrap-grid' && px(s._width ?? s._widthMax) > 0
        ? Math.max(1, Math.floor((px(s._width ?? s._widthMax) + gap) / ((width(items[0].settings) ?? 1) + gap))) : null;
      if (wideZone && !perLine && s._flexWrap !== 'wrap') put(s, mark(e.id, 'n'), `${mark(e.id, 'n')} ${wideZone} { #brxe-${e.id} { flex-wrap: nowrap; } }`);
      // Cards Figma drew at one height are one height on every line: a card with a longer copy stretches its neighbours, never sits shorter.
      const drawnH = items.map((c) => px(c.settings?._height)).filter((n) => n != null);
      if (k === 'wrap-grid' && drawnH.length >= 2 && drawnH.every((n) => near(n, drawnH[0]))) {
        for (const z of [zone, wideZone].filter(Boolean)) put(s, mark(e.id, z === zone ? 'q' : 'qw'), `${mark(e.id, z === zone ? 'q' : 'qw')} ${z} { #brxe-${e.id} { align-items: stretch; } }`);
      }
      // Equal pieces of the phone frame share the line: items the phone drew at one fixed width in a row that wraps keep the drawn count per
      // line (2 x 2 stays 2 x 2) and each takes an equal share of the line, so at every phone width the grid scales and no piece is wider.
      const phoneW = items.map((c) => px(c.settings?.['_width:mobile_portrait']));
      const phoneGap = px(s['_columnGap:mobile_portrait']) ?? gap;
      const phoneCols = phoneWidth > 0 && items.length >= 2 && phoneW.every((n) => n > 0 && near(n, phoneW[0]))
        ? Math.min(items.length, Math.floor((phoneWidth - 2 * GUTTER + phoneGap) / (phoneW[0] + phoneGap))) : 0;
      if (phoneCols >= 2) {
        put(s, mark(e.id, 'es'), `${mark(e.id, 'es')} @media (max-width: 991px) { body #brxe-${e.id} { align-items: stretch; } }`);
        for (const c of items) put(c.settings ??= {}, mark(c.id, 'e'), `${mark(c.id, 'e')} @media (max-width: 478px) { body #brxe-${c.id} { flex: 1 1 calc((100% - ${phoneGap * (phoneCols - 1)}px) / ${phoneCols}); width: auto; min-width: 0; max-width: 100%; } }`);
      }
      for (const c of items) {
        const cs = c.settings ??= {};
        const w = width(cs);
        if (picture(c) && k === 'split') continue;
        if (phoneCols >= 2) continue;
        // Source grounded: a piece Figma drew HUG (auto) or FILL (grow) gets no basis and no floor. Its sizing is already in its
        // settings (_width auto, _flexGrow, _flexShrink); the px it measures at one window width is not something Figma drew.
        if (w == null || Number(cs._flexGrow) > 0) continue;
        // The piece keeps the width Figma drew while the line holds it (grow stays what the design said, 0 for a fixed card), so a
        // layout that fits is not re-proportioned. When the line cannot hold it, it wraps. The floor is the drawn width itself.
        const basis = Math.round(w);
        const floor = basis;
        const grow = Number(cs._flexGrow) > 0 ? Number(cs._flexGrow) : 0;
        if (zone) put(cs, mark(c.id, 'b'), `${mark(c.id, 'b')} ${zone} { #brxe-${c.id} { flex: ${grow} 1 ${basis}px; width: auto; min-width: min(${floor}px, 100%); max-width: 100%; } }`);
        if (wideZone) {
          const share = perLine ? `0 1 calc((100% - ${gap * (perLine - 1)}px) / ${perLine})` : `${grow} 1 ${basis}px`;
          put(cs, mark(c.id, 'v'), `${mark(c.id, 'v')} ${wideZone} { #brxe-${c.id} { flex: ${share}; width: auto; min-width: 0; max-width: 100%; } }`);
        }
      }
    } else if (k === 'row') {
      // A wide child that was built with flex-shrink 0 would hold the row open. Icons and numbers keep their size.
      for (const c of items) {
        const cs = c.settings ??= {};
        const w = width(cs);
        if (w != null && w >= SMALL && Number(cs._flexShrink) === 0 && !picture(c)) {
          if (zone) put(cs, mark(c.id, 's'), `${mark(c.id, 's')} ${zone} { #brxe-${c.id} { flex-shrink: 1; } }`);
          if (wideZone) put(cs, mark(c.id, 'sw'), `${mark(c.id, 'sw')} ${wideZone} { #brxe-${c.id} { flex-shrink: 1; } }`);
        }
      }
    }
  }

  // Overlay: an absolute child placed by px inside a px host keeps its fraction of the host.
  for (const e of content) {
    const s = e.settings ??= {};
    if (s._position !== 'absolute' || !bandOf(e)) continue;
    const host = byId.get(e.parent)?.settings;
    const hw = px(host?._width);
    const left = px(s._left);
    const w = px(s._width);
    if (!(hw > 0) || (left == null && w == null)) continue;
    // A 24px icon already fits. Anything that reaches 160px or past the 240px mark does not once the host shrinks.
    if (!(((left ?? 0) + (w ?? 0)) > 240 || (w ?? 0) >= 160)) continue;
    const pct = (n) => `${Math.round((n / hw) * 1e6) / 1e4}%`;
    // min(): the host is not always its drawn px width (it can be wider); the share only applies when the host is narrower.
    const decls = [left != null && left > 0 ? `left: min(${left}px, ${pct(left)})` : '', w != null && w >= 160 ? `width: min(${w}px, ${pct(w)})` : ''].filter(Boolean);
    if (decls.length) put(s, mark(e.id, 'o'), `${mark(e.id, 'o')} ${bandOf(e)} { #brxe-${e.id} { ${decls.join('; ')}; } }`);
  }

  // Table: a grid whose columns are subgrids of one set of rows (the build writes that for aligned columns). A table keeps the width of its
  // columns once the window is narrower than that width, and the box around it scrolls sideways, so the words never break letter by letter.
  for (const e of content) {
    const items = flow(e);
    const s = e.settings ??= {};
    if (items.length < 3 || !/display:\s*grid/.test(s._cssCustom ?? '') || !items.every((c) => /grid-template-rows:\s*subgrid/.test(c.settings?._cssCustom ?? ''))) continue;
    const cols = items.map((c) => px(c.settings?._flexBasis) ?? width(c.settings));
    if (cols.some((n) => !(n > 0))) continue;
    const sum = Math.round(cols.reduce((n, w) => n + w, 0) * 100) / 100;
    const host = byId.get(e.parent);
    if (!host) continue;
    const pad = (px(host.settings?._padding?.left) ?? 0) + (px(host.settings?._padding?.right) ?? 0);
    const q = `@media (max-width: ${Math.ceil(sum + pad + 2 * GUTTER)}px)`;
    put(s, mark(e.id, 'tb'), `${mark(e.id, 'tb')} ${q} { body #brxe-${e.id} { min-width: ${sum}px; grid-template-columns: ${cols.map((w) => `${r1(w)}px`).join(' ')}; } }`);
    put(host.settings ??= {}, mark(host.id, 'ts'), `${mark(host.id, 'ts')} ${q} { body #brxe-${host.id} { overflow-x: auto; overflow-y: hidden; justify-content: flex-start; -webkit-overflow-scrolling: touch; } }`);
    out[e.id] = 'table';
  }

  // Overlay with text: a pinned box with a drawn px height that holds text must grow with its text when the host narrows. It keeps the drawn
  // height as a floor and hangs from the bottom edge it was drawn at, so at the drawn width it sits where Figma put it and at a narrower width
  // a longer text grows upward instead of being cut or covering what follows.
  for (const e of content) {
    const s = e.settings ??= {};
    if (s._position !== 'absolute' || !hasText(e)) continue;
    const host = byId.get(e.parent)?.settings;
    const hh = px(host?._height);
    const top = px(s._top);
    const h = px(s._height);
    if (!(hh > 0) || top == null || !(h > 0) || s._bottom != null) continue;
    if (top + h / 2 < hh / 2) { put(s, mark(e.id, 'qt'), `${mark(e.id, 'qt')} @media (max-width: ${Math.min(cap, COMPACT_MAX)}px) { body #brxe-${e.id} { height: auto; min-height: ${h}px; } }`); continue; }
    const bottom = Math.round((hh - top - h) * 100) / 100;
    put(s, mark(e.id, 'q'), `${mark(e.id, 'q')} @media (max-width: ${Math.min(cap, COMPACT_MAX)}px) { body #brxe-${e.id} { top: auto; bottom: ${bottom}px; height: auto; min-height: ${h}px; } }`);
  }

  componentContracts(template, cap);
  applyCompareTablet(template, ['tablet_portrait', 'mobile_landscape', 'mobile_portrait'].filter((key) => !keep.includes(key)));
  return { kinds: out };
}

const BREAK_KEYS = ['tablet_portrait', 'mobile_landscape', 'mobile_portrait'];

// Spacing, type and slider pages for the breakpoints no pasted frame drew. A pasted frame keeps its own numbers.
// Same steps as the old chain (a desktop-only file must not keep a 96px heading on a phone). The desktop value is never touched.
export function stepOpenBreakpoints(template, { keep = [], drawn = null } = {}) {
  const openKeys = BREAK_KEYS.filter((k) => !keep.includes(k));
  if (!openKeys.length && !drawn) return template;
  const content = template.content ?? [];
  const byId = new Map(content.map((e) => [e.id, e]));
  const isTabTitle = (e) => /\btab-title\b/.test(classes(e.settings));
  for (const e of content) {
    const s = e.settings ??= {};
    if (s._position === 'absolute') continue;
    const parent = byId.get(e.parent);
    const tabLabel = isTabTitle(e) || (parent && isTabTitle(parent));
    // an element the pasted frame did not draw is stepped at every breakpoint. An element the phone frame drew keeps the phone's numbers through
    // the compact range (the phone frame owns tablet and landscape): a step there would also match the phone and beat what the frame drew, most of
    // all when the phone drew the same value as the desktop and so has no key of its own.
    const phoneOwns = drawn?.has(e.id) && keep.includes('mobile_portrait');
    const open = drawn && !drawn.has(e.id) ? BREAK_KEYS : phoneOwns ? openKeys.filter((k) => !['tablet_portrait', 'mobile_landscape'].includes(k)) : openKeys;
    for (const key of open) {
      const [factor, floor] = SPACE_STEP[key];
      for (const prop of ['_padding', '_margin']) {
        const scaled = scaleSides(s[prop], factor, floor);
        if (!scaled) continue;
        // A side of 200px or more centres a column in a wide frame; a third of it is still most of a phone.
        for (const side of ['left', 'right']) {
          if ((px(s[prop]?.[side]) ?? 0) >= 200 && (px(scaled[side]) ?? 0) > 24) scaled[side] = '24px';
        }
        s[`${prop}:${key}`] ??= scaled;
      }
      if (!tabLabel) {
        const scaled = scaleType(s._typography, TYPE_STEP[key]);
        if (scaled) s[`_typography:${key}`] ??= scaled;
      }
    }
    if (e.name === 'slider-nested' && s.optionsType !== 'custom') {
      const per = Number(s.perPage) || 1;
      if (per > 1) {
        for (const key of open) s[`perPage:${key}`] ??= key === 'mobile_portrait' ? 1 : Math.min(2, per);
        if (keep.includes('mobile_portrait')) s['perPage:mobile_portrait'] ??= per;
      }
    }
    // A tab bar that is wider than the screen scrolls inside itself, it does not push the page.
    if (/\btab-menu\b/.test(classes(s)) && s._flexWrap !== 'wrap') {
      const rule = `@media (max-width: 991px) { #brxe-${e.id} { overflow-x: auto; flex-wrap: nowrap; } }`;
      put(s, `#brxe-${e.id} { overflow-x: auto`, rule);
    }
  }
  return template;
}

export function summarize(kinds) {
  const n = {};
  for (const k of Object.values(kinds)) n[k] = (n[k] ?? 0) + 1;
  return n;
}
