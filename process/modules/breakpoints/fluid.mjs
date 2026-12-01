// Fluid values between the two frames (owner's decision 2026-11-30).
// Desktop and phone frames each draw one number for a property (a 44px heading, a 30px heading). Both stay exact at their own width.
// Between them the value is not a guess and not a step: it runs on a straight line from the phone number at the phone width to the
// desktop number at the desktop width, so a 1024px window is a little smaller than the desktop design and a 768px window a little bigger
// than the phone design, and nothing jumps at the boundary of the two layouts (991 / 992).
//
//   value(vw) = phone + (desktop - phone) * (vw - phoneWidth) / (desktopWidth - phoneWidth)      phoneWidth < vw < desktopWidth
//
// Under phoneWidth the phone number holds; from desktopWidth up the desktop number holds. Only a property both frames drew with a px number
// and a different value is touched. What one frame alone draws, and every other unit (%, auto, fr), is left as it is.
const px = (v) => (typeof v === 'string' && /^-?\d*\.?\d+px$/.test(v.trim()) ? parseFloat(v) : null);
const num = (n) => Math.round(n * 100) / 100;
const SIDES = ['top', 'right', 'bottom', 'left'];
const TEXT_PROPS = ['font-size', 'line-height', 'letter-spacing'];
// A side padding never runs under this on the way to a smaller desktop number: a frame that centres its content draws 0 on the desktop,
// and a window narrower than that content would put the text on the screen edge.
const GUTTER = 16;
const GAPS = [['_columnGap', 'column-gap'], ['_rowGap', 'row-gap']];

// The css that runs the line, for one property: calc(phone + slope * (100vw - phoneWidth)), the slope a plain number.
export function lineValue(from, to, phoneWidth, desktopWidth) {
  const slope = (to - from) / (desktopWidth - phoneWidth);
  const at = num(from - slope * phoneWidth);
  return `calc(${at}px + ${num(slope * 100)}vw)`;
}

export function fluidBetween(template, { phoneWidth, desktopWidth, key = 'mobile_portrait' } = {}) {
  const low = Math.round(Number(phoneWidth));
  const high = Math.round(Number(desktopWidth));
  if (!(low >= 240) || !(high > low + 120)) return { changed: 0 };
  const media = `@media (min-width: ${low + 1}px) and (max-width: ${high - 1}px)`;
  let changed = 0;
  for (const e of template.content ?? []) {
    const s = e.settings;
    if (!s || s._position === 'absolute') continue;
    // an element the phone frame hides, or shows in another place, has no second number
    if (s[`_display:${key}`] === 'none' || s._display === 'none') continue;
    const decls = [];
    const pair = (base, phone, css, floor = 0) => {
      const a = px(phone), b = px(base);
      if (a == null || b == null || a === b) return;
      const line = lineValue(a, b, low, high);
      decls.push(`${css}: ${floor && Math.min(a, b) < floor ? `max(${Math.min(floor, a)}px, ${line})` : line}`);
    };
    for (const prop of ['_padding', '_margin']) {
      const base = s[prop], phone = s[`${prop}:${key}`];
      if (!base || typeof base !== 'object' || !phone || typeof phone !== 'object') continue;
      for (const side of SIDES) pair(base[side], phone[side] ?? base[side], `${prop.slice(1)}-${side}`, prop === '_padding' && (side === 'left' || side === 'right') ? GUTTER : 0);
    }
    for (const [prop, css] of GAPS) if (s[`${prop}:${key}`] != null) pair(s[prop], s[`${prop}:${key}`], css);
    const ty = s._typography, tp = s[`_typography:${key}`];
    if (ty && tp && typeof ty === 'object' && typeof tp === 'object') for (const prop of TEXT_PROPS) if (tp[prop] != null) pair(ty[prop], tp[prop], prop);
    if (!decls.length) continue;
    const mark = `/*i:f:${e.id}*/`;
    if (String(s._cssCustom ?? '').includes(mark)) continue;
    s._cssCustom = [s._cssCustom, `${mark} ${media} { #brxe-${e.id} { ${decls.join('; ')}; } }`].filter(Boolean).join(' ');
    changed += 1;
  }
  return { changed };
}
