// Two steps that follow the phone frame. Both read what is already in the template (settings and css). No layer name, no number from one file.

const escapeId = (id) => String(id).replace(/[^\w-]/g, '');

const px = (v) => {
  const m = /^(-?\d+(?:\.\d+)?)px$/.exec(String(v ?? '').trim());
  return m ? Number(m[1]) : null;
};

// A phone frame that wraps equal cards so that they fill its row (2 cards of 163.5px with a 16px gap fill 343px) drew a grid of N columns.
// Where the phone layout holds on a wider screen (a tablet with no frame of its own), the cards keep that N columns by taking an equal share
// of the row instead of the phone's fixed px width. N comes from the phone frame's own row width (`phoneRow`: Bricks id -> width in px).
export function keepPhoneColumns(template, { keep = [], phoneRow = new Map() } = {}) {
  if (!keep.includes('mobile_portrait') || keep.includes('tablet_portrait')) return template;
  const query = '@media (max-width: 991px) and (min-width: 479px)';
  for (const row of template.content ?? []) {
    const s = row.settings;
    if (!s || s['_flexWrap:mobile_portrait'] !== 'wrap') continue;
    const rowWidth = Number(phoneRow.get(row.id));
    if (!(rowWidth > 0)) continue;
    const gap = px(s['_columnGap:mobile_portrait']) ?? px(s._columnGap) ?? 0;
    const cards = (template.content ?? []).filter((c) => c.parent === row.id && c.settings?._position !== 'absolute' && c.settings?._display !== 'none');
    const widths = cards.map((c) => px(c.settings?.['_width:mobile_portrait']));
    if (cards.length < 2 || widths.some((w) => w == null) || Math.max(...widths) - Math.min(...widths) > 1) continue;
    const n = Math.round((rowWidth + gap) / (widths[0] + gap));
    if (n < 2 || Math.abs(n * widths[0] + (n - 1) * gap - rowWidth) > 1) continue; // the cards do not fill the phone row evenly: not a grid
    const share = `calc((100% - ${(n - 1) * gap}px) / ${n})`;
    for (const card of cards) {
      const mark = `phone-columns-${escapeId(card.id)}`;
      if (String(card.settings._cssCustom ?? '').includes(mark)) continue;
      card.settings._cssCustom = [card.settings._cssCustom, `/* ${mark} */ ${query} { body #brxe-${escapeId(card.id)} { width: ${share}; flex-basis: auto; flex-grow: 0; } }`].filter(Boolean).join(' ');
    }
  }
  return template;
}

// FILL means "share what is left". The build writes it as grow 1 with the measured px as flex-basis, because every step before this one
// reads that px as the drawn size. As the very last step the desktop value becomes basis 0: the same width at the frame it was drawn in
// (nothing is left over), and fluid at every other width. Only a flex row whose own width is not hugging: a hugging parent takes its
// size from this child.
export function fluidFill(template) {
  const byId = new Map((template.content ?? []).map((e) => [e.id, e]));
  for (const e of template.content ?? []) {
    const s = e.settings;
    if (!s || Number(s._flexGrow) !== 1 || px(s._flexBasis) == null) continue;
    const parent = byId.get(e.parent)?.settings;
    if (!parent || parent._direction !== 'row') continue;
    if (!parent._width || parent._width === 'auto') continue; // a hugging parent needs the px
    s._flexBasis = '0px';
  }
  return template;
}
