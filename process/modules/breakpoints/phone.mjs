// Phone frame in the bands no frame drew, and the step values of the open breakpoints (owner's decision 2026-11-27: the intent engine,
// breakpoints/intent, is the only responsive engine; the old row-stacking chain was removed).
// A pasted phone frame holds until 768 (holdMobileBand) and, with no tablet frame of its own, through 991 (useMobileOnTablet).


// The widths a page can be opened at. A pasted frame of that band is measured at its own width.
// A band with no frame is measured here: text and the page have to stay inside it.
export const FRAME_SCREENS = [
  { key: 'tablet_portrait', width: 991 },
  { key: 'mobile_landscape', width: 767 },
  { key: 'mobile_portrait', width: 320 },
];
export function screensToProve(variants = []) {
  const have = new Set((variants ?? []).map((v) => v.key));
  return FRAME_SCREENS.filter((b) => !have.has(b.key));
}

const pxNum = (v) => (typeof v === 'string' && v.endsWith('px') ? parseFloat(v) : null);

// A desktop-only frame has no tablet or phone drawing. Large spacing and headings step down the way
// Tailwind does (a smaller step at each breakpoint) so the 1440 values do not overflow a phone.
// The desktop value is left as Figma drew it. A pasted narrower frame never reaches this.
export const SPACE_STEP = {
  tablet_portrait: [2 / 3, 24],
  mobile_landscape: [1 / 2, 16],
  mobile_portrait: [1 / 3, 16],
};
export const TYPE_STEP = { tablet_portrait: 0.85, mobile_landscape: 0.75, mobile_portrait: 2 / 3 };
const stepSpace = (n, factor, floor) => `${Math.max(floor, Math.round((n * factor) / 4) * 4)}px`;
export const scaleSides = (box, factor, floor) => {
  if (!box || typeof box !== 'object') return null;
  const next = {};
  let changed = false;
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const n = pxNum(box[side]);
    if (n == null) { if (box[side] != null) next[side] = box[side]; continue; }
    if (n < 32) { next[side] = box[side]; continue; }
    next[side] = stepSpace(n, factor, floor);
    if (next[side] !== box[side]) changed = true;
  }
  return changed ? next : null;
};
export const scaleType = (ty, factor) => {
  const size = pxNum(ty?.['font-size']);
  if (size == null || size < 24) return null;
  const next = Math.max(16, Math.round((size * factor) / 2) * 2);
  if (next === size) return null;
  const out = { 'font-size': `${next}px` };
  const lh = pxNum(ty['line-height']);
  if (lh != null) out['line-height'] = `${Math.max(next, Math.round(lh * (next / size)))}px`;
  if (ty['white-space'] === 'nowrap') out['white-space'] = 'normal';
  // pre keeps a designed line from wrapping, so a phone grows past the screen.
  if (ty['white-space'] === 'pre') out['white-space'] = 'pre-wrap';
  return out;
};

// Five ranks cover every width: widescreen, then desktop, then tablet (768-991), then mobile.
// Bricks has no breakpoint at 768. A pasted phone frame is max-width 478, so it also fills the
// landscape rank through 767. Tablet starts at 768. A pasted landscape frame is left alone.
export function holdMobileBand(template, { keep = [] } = {}) {
  if (!keep.includes('mobile_portrait') || keep.includes('mobile_landscape')) return template;
  const widen = (css) => String(css)
    .replaceAll('@media (max-width: 478px)', '@media (max-width: 767px)')
    .replaceAll('@media (min-width: 479px) and (max-width: 991px)', '@media (min-width: 768px) and (max-width: 991px)')
    .replaceAll('(min-width: 479px)', '(min-width: 768px)');
  for (const e of template.content ?? []) {
    const s = e.settings;
    if (!s) continue;
    // The landscape rank matches the phone too. A phone frame that kept the base type has no portrait key, so the landscape step would show on the phone.
    if (!('_typography:mobile_portrait' in s) && s._typography && (s['_typography:mobile_landscape'] || s['_typography:tablet_portrait'])) {
      s['_typography:mobile_portrait'] = structuredClone(s._typography);
    }
    // Tablet is max-width 991, so a 100% width there also matches the phone. A pasted phone frame keeps the width it drew.
    const stretched = s['_width:tablet_portrait'] === '100%' || s['_width:mobile_landscape'] === '100%';
    if (!('_width:mobile_portrait' in s) && s._width != null && stretched) s['_width:mobile_portrait'] = s._width;
    for (const k of Object.keys(s).filter((key) => key.endsWith(':mobile_portrait'))) s[k.replace(':mobile_portrait', ':mobile_landscape')] = structuredClone(s[k]);
    if (s._cssCustom) s._cssCustom = widen(s._cssCustom);
  }
  return template;
}

// No tablet frame was pasted. The mobile frame is the layout from the phone through 991: the phone values are
// written on tablet_portrait so that rank matches the phone. A pasted tablet frame is left as drawn.
export function useMobileOnTablet(template, { keep = [] } = {}) {
  if (keep.includes('tablet_portrait') || !keep.includes('mobile_portrait')) return template;
  const phone = ':mobile_portrait';
  const lift = (css) => String(css)
    .replaceAll(/@media \(min-width: 768px\) and \(max-width: 991px\) \{(?:[^{}]|\{[^{}]*\})*\}/g, '')
    .replaceAll('@media (max-width: 478px)', '@media (max-width: 991px)')
    .replaceAll('@media (max-width: 767px)', '@media (max-width: 991px)')
    .replaceAll('(min-width: 768px)', '(min-width: 992px)');
  for (const e of template.content ?? []) {
    const s = e.settings;
    if (!s) continue;
    for (const k of Object.keys(s).filter((key) => key.endsWith(phone))) s[`${k.slice(0, -phone.length)}:tablet_portrait`] = structuredClone(s[k]);
    if (s._cssCustom) s._cssCustom = lift(s._cssCustom).replace(/\s{2,}/g, ' ').trim();
  }
  return template;
}
