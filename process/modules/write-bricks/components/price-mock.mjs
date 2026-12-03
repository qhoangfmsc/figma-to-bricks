// A drawn card beside the data cards (a contact package, any card whose name is in no table) is one more item of the same list: it is built
// from the loop card's own elements, and only its content comes from its drawing. Layout, spacing and type are the mold's.
//   slots   : list rows, notice, buy control, marks outside the list, and the remaining words matched by type size and weight, in order
//   empty   : a slot the drawing does not fill is removed; a box that loses all it held goes with it, unless it keeps a floor height
//   binding : the copy holds no loop, no data tag, no condition and no data attribute

const kidsOf = (elements, id) => elements.filter((item) => item.parent === id);

function subtree(elements, id) {
  const root = elements.find((item) => item.id === id);
  if (!root) return [];
  return [root, ...kidsOf(elements, id).flatMap((kid) => subtree(elements, kid.id))];
}

const classes = (item) => `${item.settings?._cssClasses ?? ''} ${item.settings?._hidden?._cssClasses ?? ''}`.split(/\s+/).filter(Boolean);
const hasAttr = (item, name) => (item.settings?._attributes ?? []).some((attr) => attr.name === name);
const isWords = (item) => typeof item.settings?.text === 'string' && item.settings.text.trim() !== '';
const isMark = (item) => !!item.settings?.file || item.settings?.tag === 'i';
const signature = (item) => `${item.settings?._typography?.['font-size'] ?? ''}|${item.settings?._typography?.['font-weight'] ?? ''}`;
const docked = (item) => item.settings?._margin?.top === 'auto';

function unbound(settings) {
  const copy = structuredClone(settings);
  delete copy.hasLoop;
  delete copy.query;
  delete copy._conditions;
  if (copy._attributes) {
    copy._attributes = copy._attributes.filter((attr) => !attr.name.startsWith('data-vnx-sp') && !String(attr.value).includes('{vnx_sp'));
    if (!copy._attributes.length) delete copy._attributes;
  }
  const keep = (value) => String(value ?? '').split(/\s+/).filter((name) => name && !name.includes('{vnx_sp') && !/^f2b-(pos|proto)-|^f2b-buy$|^vnx-/.test(name)).join(' ');
  if (copy._cssClasses !== undefined) { copy._cssClasses = keep(copy._cssClasses); if (!copy._cssClasses) delete copy._cssClasses; }
  if (copy._hidden?._cssClasses !== undefined) { copy._hidden = { ...copy._hidden, _cssClasses: keep(copy._hidden._cssClasses) }; if (!copy._hidden._cssClasses) delete copy._hidden; }
  if (String(copy.link?.url ?? '').includes('{vnx_sp')) delete copy.link;
  return copy;
}

// Words and slots are both in reading order, so they are matched without crossing: as many words as possible find a slot of their weight, and a
// slot of the same size as well counts for more.
function align(slots, words) {
  const worth = (slot, word) => {
    if (slot.settings?._typography?.['font-weight'] !== word.settings?._typography?.['font-weight']) return 0;
    return signature(slot) === signature(word) ? 3 : 2;
  };
  const best = Array.from({ length: slots.length + 1 }, () => new Array(words.length + 1).fill(0));
  for (let i = slots.length - 1; i >= 0; i--) {
    for (let j = words.length - 1; j >= 0; j--) {
      const take = worth(slots[i], words[j]);
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], take ? take + best[i + 1][j + 1] : 0);
    }
  }
  const out = [];
  for (let i = 0, j = 0; i < slots.length && j < words.length;) {
    const take = worth(slots[i], words[j]);
    if (take && best[i][j] === take + best[i + 1][j + 1]) { out.push([slots[i], words[j]]); i++; j++; }
    else if (best[i][j] === best[i + 1][j]) i++;
    else j++;
  }
  return out;
}

// Pure: replaces the elements of the drawn card by a filled copy of the loop card. Returns true when it did.
// moldId / mockId: Bricks ids of the two card roots; rowIds / buyId: Bricks ids of the drawn card's list rows and buy control.
export function rebuildFromMold({ elements, moldId, mockId, rowIds, buyId, newId, warn }) {
  const mold = subtree(elements, moldId);
  const mock = subtree(elements, mockId);
  if (!mold.length || !mock.length) return null;
  const within = (list, rootIds) => new Set(rootIds.flatMap((id) => subtree(list, id).map((item) => item.id)));

  const moldRow = mold.find((item) => hasAttr(item, 'data-vnx-sp-row'));
  const moldBuy = mold.find((item) => classes(item).includes('f2b-buy'));
  const moldNote = mold.find((item) => docked(item) && item !== moldBuy && !within(mold, [item.id]).has(moldBuy?.id));
  const mockBuy = mock.find((item) => item.id === buyId);
  if (!moldRow || !moldBuy || !mockBuy || !rowIds.length) return null;
  const mockNote = mock.find((item) => docked(item) && item !== mockBuy && !within(mock, [item.id]).has(buyId));

  // what the copy never holds: the popular band, the fold control, and the variants of a slot beyond the one that stands for it
  const gone = within(mold, mold.filter((item) => classes(item).includes('f2b-popular-band') || hasAttr(item, 'data-vnx-sp-more')).map((item) => item.id));
  const variants = new Map();
  for (const item of mold) {
    const name = classes(item).map((value) => value.match(/^f2b-(pos|proto)-(.+)$/)).find(Boolean);
    if (name) variants.set(name[2], [...(variants.get(name[2]) ?? []), { item, proto: name[1] === 'proto' }]);
  }
  for (const group of variants.values()) {
    const stays = group.find((entry) => entry.proto) ?? group[0];
    for (const entry of group) if (entry !== stays) for (const id of within(mold, [entry.item.id])) gone.add(id);
  }

  const moldRows = within(mold, [moldRow.id]);
  const mockRows = within(mock, rowIds);
  const part = (list, root) => (root ? within(list, [root.id]) : new Set());
  const moldParts = [moldRows, part(mold, moldNote), part(mold, moldBuy)];
  const mockParts = [mockRows, part(mock, mockNote), part(mock, mockBuy)];
  const outside = (item, parts) => !parts.some((set) => set.has(item.id));
  const fill = new Map(); // mold element id -> the drawn element that fills it
  const placed = new Set();
  const pair = (slots, drawn, match) => {
    const free = [...drawn];
    for (const slot of slots) {
      const at = free.findIndex((item) => match(slot, item));
      if (at < 0) continue;
      fill.set(slot.id, free[at]);
      placed.add(free[at].id);
      free.splice(at, 1);
    }
  };
  const live = mold.filter((item) => !gone.has(item.id));
  const slots = live.filter((item) => isWords(item) && outside(item, moldParts));
  const words = mock.filter((item) => isWords(item) && outside(item, mockParts));
  const size = (item) => parseFloat(item.settings?._typography?.['font-size']) || 0;
  for (const [slot, word] of align(slots, words)) {
    fill.set(slot.id, word);
    placed.add(word.id);
    if (size(slot) !== size(word)) warn(`"${String(word.settings.text).slice(0, 40)}" is drawn at ${size(word)}px and takes the card mold's ${size(slot)}px`);
  }
  pair(live.filter((item) => isMark(item) && outside(item, moldParts)), mock.filter((item) => isMark(item) && outside(item, mockParts)), () => true);
  const inPart = (list, set, test) => list.filter((item) => set.has(item.id) && test(item));
  pair(inPart(live, moldParts[1], isWords), inPart(mock, mockParts[1], isWords), () => true);
  pair(inPart(live, moldParts[2], isWords), inPart(mock, mockParts[2], isWords), () => true);
  pair(inPart(live, moldParts[2], isMark), inPart(mock, mockParts[2], isMark), () => true);

  const left = mock.filter((item) => isWords(item) && !mockRows.has(item.id) && !placed.has(item.id));
  if (left.length) {
    warn(`drawn card kept as drawn: the card mold has no slot for ${left.map((item) => `"${String(item.settings.text).slice(0, 40)}"`).join(', ')}`);
    return null;
  }

  const contentIds = new Set(mold.filter((item) => isWords(item) || isMark(item)).map((item) => item.id));
  const ids = [];
  const made = new Map(); // mold element id -> its copy outside the rows
  const copy = (source, parent, key, rowDrawn) => {
    if (gone.has(source.id)) return null;
    if (source.id === moldRow.id && !rowDrawn) {
      const rows = rowIds.map((id, index) => copy(source, parent, `${key}.${index}`, subtree(mock, id))).filter(Boolean);
      return rows.length ? rows : null;
    }
    let drawn = fill.get(source.id);
    if (rowDrawn) {
      if (isWords(source)) drawn = rowDrawn.find(isWords);
      else if (isMark(source)) drawn = rowDrawn.find(isMark);
    }
    const holds = isWords(source) || isMark(source);
    if (holds && !drawn) return null;
    const id = newId(`${source.id}~${key}`);
    const settings = unbound(source.settings);
    let name = source.name;
    if (drawn && isWords(source)) settings.text = drawn.settings.text;
    if (drawn && isMark(source)) {
      name = drawn.name;
      delete settings.tag;
      delete settings.text;
      delete settings._cssClasses;
      settings.file = structuredClone(drawn.settings.file);
    }
    if (source.id === moldBuy.id || moldParts[2].has(source.id)) {
      const link = (drawn ?? (source.id === moldBuy.id ? mockBuy : null))?.settings?.link;
      delete settings.link;
      if (link) settings.link = structuredClone(link);
      else if (settings.tag === 'a') delete settings.tag;
    }
    if (typeof settings._cssCustom === 'string') {
      // the fold rules belong to the data list: a drawn list shows all it drew
      settings._cssCustom = settings._cssCustom.replace(/[^{}]*(:nth-child\(n\+\d+\)|\.f2b-price-more)[^{}]*\{[^}]*\}/g, '')
        .replaceAll(`brxe-${source.id}`, `brxe-${id}`);
    }
    const element = { ...source, id, name, parent, settings };
    const at = ids.length;
    ids.push(element);
    if (!rowDrawn) made.set(source.id, id);
    const children = kidsOf(mold, source.id);
    const held = children.map((child) => copy(child, id, key, rowDrawn)).filter(Boolean);
    const hadContent = children.some((child) => subtree(mold, child.id).some((item) => contentIds.has(item.id)));
    if (hadContent && !held.length && !holds && !settings._heightMin && source.id !== moldId) {
      ids.splice(at);
      made.delete(source.id);
      return null;
    }
    return element;
  };
  const home = mock[0].parent;
  if (!copy(mold[0], home, mockId)) return null;

  const out = new Set(mock.map((item) => item.id));
  const where = elements.findIndex((item) => item.id === mockId);
  const before = elements.slice(0, where).filter((item) => !out.has(item.id));
  const after = elements.slice(where).filter((item) => !out.has(item.id));
  elements.splice(0, elements.length, ...before, ...ids, ...after);

  const moved = new Map([[mockId, ids[0].id]]);
  for (const [slot, drawn] of fill) if (made.has(slot)) moved.set(drawn.id, made.get(slot));
  return { moved, removed: out };
}
