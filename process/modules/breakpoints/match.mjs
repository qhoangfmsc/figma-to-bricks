// Match the nodes of one Figma frame (a breakpoint variant) with the nodes of the base frame, so that the SAME Bricks element can carry
// the values of every breakpoint. Deterministic, no guessing beyond what is written here:
//   1. the roots are a pair;
//   2. an explicit alias (variant id -> base id, written in responsive.json by whoever reads both frames: the node was renamed) wins;
//   3. among the children of a matched pair, children with the same NAME pair in order ("Speaker / Details" #1 with #1, ...);
//   4. a variant child still unpaired is looked up by name among the not yet paired DESCENDANTS of its parent's partner, only when that name
//      is unique there (a node moved into / out of a wrapper, e.g. a countdown that lost its "Frame 2147225847" wrapper on mobile).
//   5. a renamed child pairs by its text, when that text is unique on both sides and the shapes match.
//   6. the children still left over pair in order, only when both sides have the same count and every pair has the same shape.
// Result: { pairs: Map(variantId -> baseId), unmatchedVariant: [node], unmatchedBase: [node] }. Hidden nodes take no part.
const textOf = (n) => String(n.type === 'TEXT' ? (n.text?.characters ?? n.characters ?? '') : '').trim();
const labelOf = (n) => {
  const own = textOf(n);
  if (own) return own;
  const texts = visibleKids(n).filter((c) => c.type === 'TEXT').map(textOf).filter(Boolean);
  return texts.length === 1 ? texts[0] : '';
};
const shapeKey = (n) => `${n.type}|${n.layout?.mode ?? n.layoutMode ?? ''}|${visibleKids(n).map((c) => c.type).join(',')}`;
const sameShape = (a, b) => {
  if (shapeKey(a) !== shapeKey(b)) return false;
  const ta = textOf(a), tb = textOf(b);
  return !(ta && tb && ta !== tb);
};
const visibleKids = (n) => (n.children ?? []).filter((c) => c.visible !== false);

function descendants(n, out = []) {
  for (const c of visibleKids(n)) { out.push(c); descendants(c, out); }
  return out;
}

export function matchTrees(base, variant, { aliases = {} } = {}) {
  const pairs = new Map();
  const claimed = new Set(); // base ids already paired
  const byId = (root) => { const m = new Map(); (function rec(n) { m.set(n.id, n); visibleKids(n).forEach(rec); })(root); return m; };
  const baseById = byId(base);

  const pair = (v, b) => { pairs.set(v.id, b.id); claimed.add(b.id); };

  function walk(b, v) {
    const bKids = visibleKids(b);
    const vKids = visibleKids(v);
    const free = bKids.filter((k) => !claimed.has(k.id));
    const matched = [];
    for (const vk of vKids) { // aliases first
      const alias = aliases[vk.id] && baseById.get(aliases[vk.id]);
      if (alias && !claimed.has(alias.id)) { pair(vk, alias); matched.push([alias, vk]); }
    }
    for (const vk of vKids) { // same name, in order
      if (pairs.has(vk.id)) continue;
      const i = free.findIndex((k) => !claimed.has(k.id) && k.name === vk.name);
      if (i >= 0) { pair(vk, free[i]); matched.push([free[i], vk]); }
    }
    for (const vk of vKids) { // moved: unique name among the free descendants of the partner
      if (pairs.has(vk.id)) continue;
      const hits = descendants(b).filter((d) => !claimed.has(d.id) && d.name === vk.name);
      const sameInVariant = vKids.filter((k) => k.name === vk.name).length;
      if (hits.length === 1 && sameInVariant === 1) { pair(vk, hits[0]); matched.push([hits[0], vk]); }
    }
    const freeV = () => vKids.filter((k) => !pairs.has(k.id));
    const freeB = () => bKids.filter((k) => !claimed.has(k.id));
    for (const vk of freeV()) { // renamed: the same text, once on each side
      const t = labelOf(vk);
      if (!t) continue;
      const hitsV = freeV().filter((k) => labelOf(k) === t);
      const hitsB = freeB().filter((k) => labelOf(k) === t);
      if (hitsV.length === 1 && hitsB.length === 1 && sameShape(vk, hitsB[0])) { pair(vk, hitsB[0]); matched.push([hitsB[0], vk]); }
    }
    const leftV = freeV(), leftB = freeB();
    if (leftV.length && leftV.length === leftB.length && leftV.every((vk, i) => sameShape(vk, leftB[i]))) {
      leftV.forEach((vk, i) => { pair(vk, leftB[i]); matched.push([leftB[i], vk]); });
    }
    for (const [bk, vk] of matched) walk(bk, vk);
  }
  pair(variant, base);
  walk(base, variant);

  const all = (root) => { const out = []; (function rec(n) { out.push(n); visibleKids(n).forEach(rec); })(root); return out; };
  const baseIds = new Set(pairs.values());
  return {
    pairs,
    unmatchedVariant: all(variant).filter((n) => !pairs.has(n.id)),
    unmatchedBase: all(base).filter((n) => !baseIds.has(n.id)),
  };
}

// A paired container whose two frames hold other words is not one design drawn twice: the phone frame there is a sketch with its own
// copy. Pairing it child by child crosses styles (a heading takes the style of a price). The desktop frame holds the data of every
// breakpoint (owner's decision 2026-11-27), so such a container keeps the desktop subtree and the layout rules of the intent engine; the
// phone subtree is not added. Returns [{ base, variant }] of the top-most such pairs. An alias inside the container means someone paired
// it by hand, so it is left alone.
const normText = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
function textsOf(n, out = []) {
  if (n.type === 'TEXT') { const t = normText(textOf(n)); if (t) out.push(t); return out; }
  for (const c of visibleKids(n)) textsOf(c, out);
  return out;
}
export function disagreeingPairs(base, variant, pairs, { aliases = {}, minTexts = 3, minOverlap = 0.34 } = {}) {
  const baseById = new Map();
  (function rec(n) { baseById.set(n.id, n); visibleKids(n).forEach(rec); })(base);
  const out = [];
  const aliased = new Set(Object.keys(aliases));
  const insideAlias = (n) => { for (const d of descendants(n)) if (aliased.has(d.id)) return true; return false; };
  (function rec(v) {
    const bId = pairs.get(v.id);
    const b = bId && baseById.get(bId);
    if (b && b.id !== base.id && visibleKids(b).length && visibleKids(v).length && !insideAlias(v)) {
      const tb = textsOf(b), tv = textsOf(v);
      if (Math.max(tb.length, tv.length) >= minTexts) {
        const setB = new Set(tb);
        const shared = new Set(tv.filter((t) => setB.has(t))).size;
        if (shared / Math.max(setB.size, new Set(tv).size) < minOverlap) { out.push({ base: b.id, variant: v.id }); return; }
      }
    }
    visibleKids(v).forEach(rec);
  })(variant);
  return out;
}
