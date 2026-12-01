// COMPONENT readmore ("Xem thêm"): a clipped frame with a button under it opens to its full height when the button is clicked.
// Bricks 1.9.8 has the click interaction `toggleAttribute` with key `class` (assets/js/bricks.min.js: it toggles the class on every element the selector finds), so the button
// toggles a class on the frame and one css rule gives the frame its full height: no JS. The closed state is exactly the Figma frame (its own height and clip, untouched).
//   source: includes/interactions.php (trigger click, action toggleAttribute, target custom + targetSelector, actionAttributeKey / Value), button.php (`tag` only without a link)
// The button becomes a real <button> (no link: a `#` link would jump to the top of the page). The fade drawn over the bottom edge (an absolute gradient child) goes away while open.
// params: button (node id of the "Xem thêm" button)
//         buttonMode: toggle (default) | none | link
//         expand: { kind: 'text', text } extra copy shown only while open, or { kind: 'figma', ... } the full frame grafted as .read-more-full
//         (empty expand keeps revealing the text already clipped in this frame)
import { PartKind } from '../../recognize-parts/kinds.mjs';
import { findNode, visibleKids, rowId, firstText } from '../../write-bricks/components/helpers.mjs';

const OPEN = 'read-more-open';
// The class must be the SAME in every breakpoint frame (node ids differ per frame, and so can the copy: the mobile frame of a section may carry another heading): the
// responsive merge then shares the frame and the button instead of keeping one of each. It comes from names that the frames share: the section, the frame, the button label.
// (Two read-more frames with the same three names on one page would share it: listed in BACKLOG-usable-output.md.)
const classOf = (node, root, det) => {
  const btn = det?.params?.button && findNode(root, det.params.button);
  return `read-more-${rowId(root.name, node.name, firstText(btn ?? node)?.text.characters ?? '')}`;
};
const fadeOf = (node) => visibleKids(node).find((k) => k.place === 'ABSOLUTE' && k.fills?.some((f) => f.type === 'GRADIENT_LINEAR'));
const fold = (s) => String(s ?? '').trim().toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/\p{M}/gu, '');
const COLLAPSE = /^(thu gon|collapse|show less|see less|an bot|rut gon)$/;
function pinnedBottom(root, button) {
  const holder = (function find(n) { for (const c of n.children ?? []) { if (c.id === button.id) return n; const f = find(c); if (f) return f; } return null; })(root);
  if (!holder?.box || !button.box) return [];
  const gap = Math.round((holder.box.h - (button.box.y + button.box.h)) * 1e4) / 1e4;
  return [{ decl: `top: auto !important; bottom: ${gap}px !important;` }];
}
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The full frame draws the same button again, with the open label ("Thu gọn") and the caret pointing up.
// That drawing is the open state of the one button, not a second control.
function collapseButton(node) {
  const full = (node.children ?? []).find((c) => c.openRoot);
  if (!full) return null;
  let found = null;
  (function walk(n) {
    if (n.visible === false) return;
    const label = firstText(n)?.text?.characters?.trim();
    if ((n.type === 'INSTANCE' || n.componentSet) && label && COLLAPSE.test(fold(label))) found = n;
    else for (const c of n.children ?? []) walk(c);
  })(full);
  return found;
}

export default {
  id: PartKind.READMORE,
  status: 'implemented',
  label: 'Read more (Xem thêm)',
  figma: 'a clipped frame whose content is longer than its height, with a button "Xem thêm" / "Read more" after it (variant Expand=No)',
  bricks: 'the frame gets a class, the button a click interaction that toggles it (`toggleAttribute` on `class`); one css rule gives the open frame `height: auto`',
  limits: 'The open label is always "Rút gọn" and the caret turns up, whether or not the full frame draws that button. A drawn collapse button is not built again. The toggle has no fill. Typed text is added under the clipped copy and shown only while open.',

  mergedNodes(det, node) {
    const open = collapseButton(node);
    return open ? [open.id] : [];
  },

  check(node, det, { root }) {
    if (!node.clip) return { ok: false, reason: 'the frame does not clip its content' };
    const b = det.params?.button && findNode(root, det.params.button);
    if (!b) return { ok: false, reason: `params.button ${det.params?.button} is not in the tree` };
    return { ok: true, warnings: [] };
  },

  apply({ node, s, root }, det) {
    s._cssClasses = [s._cssClasses, classOf(node, root, det)].filter(Boolean).join(' ');
  },

  descendants(node, det, { root }) {
    const out = {};
    const cls = classOf(node, root, det);
    const fade = fadeOf(node);
    const css = [
      { decl: 'height: auto !important; max-height: none !important; overflow: visible !important;', suffix: `.${OPEN}` },
      ...(fade ? [{ decl: 'display: none !important;', suffix: `.${OPEN} .read-more-fade` }] : []),
    ];
    const extraChildren = [];
    const expand = det.params?.expand;
    if (expand?.kind === 'text') {
      const sample = firstText(node);
      extraChildren.push({
        name: 'text-basic', label: 'Nội dung khi mở', settings: { _cssClasses: 'read-more-added' },
        ...(sample && { like: sample.id }), text: expand.text,
      });
      css.push(
        { decl: 'display: none !important;', suffix: ' .read-more-added' },
        { decl: 'display: block !important;', suffix: `.${OPEN} .read-more-added` },
      );
    } else if (expand?.kind === 'figma') {
      const full = (node.children ?? []).find((c) => c.openRoot);
      const openDisplay = full?.layout?.mode === 'GRID' ? 'grid' : full?.layout?.mode ? 'flex' : 'block';
      css.push(
        { decl: 'display: none !important;', suffix: `.${OPEN} > :not(.read-more-full)` },
        { decl: `display: ${openDisplay} !important;`, suffix: `.${OPEN} > .read-more-full` },
      );
    }
    out[node.id] = { css, ...(extraChildren.length && { extraChildren }) };
    if (fade) out[fade.id] = { settings: { _cssClasses: 'read-more-fade' } };
    const mode = det.params?.buttonMode || 'toggle';
    if (mode === 'none') out[det.params.button] = { settings: { tag: 'span' }, dropSettings: ['link', '_interactions'] };
    else if (mode === 'toggle') {
      const buttonNode = findNode(root, det.params.button);
      const labelNode = buttonNode ? firstText(buttonNode) : null;
      const closedLabel = labelNode?.text?.characters?.trim() ?? '';
      const underlined = labelNode?.text?.decoration === 'UNDERLINE' || labelNode?.text?.runs?.some((run) => run.style?.textDecoration === 'UNDERLINE');
      const word = (cls, words) => underlined
        ? `<span class="${cls}" style="text-decoration:underline">${esc(words)}</span>`
        : `<span class="${cls}">${esc(words)}</span>`;
      const labelHtml = `${word('rm-closed', closedLabel)}${word('rm-open', 'Rút gọn')}`;
      if (labelNode && labelNode.id !== det.params.button) out[labelNode.id] = { settings: { text: labelHtml } };
      css.push(
        { decl: 'display: none;', suffix: ' ~ .read-more-toggle .rm-open' },
        { decl: 'display: none !important;', suffix: `.${OPEN} ~ .read-more-toggle .rm-closed` },
        { decl: 'display: inline !important;', suffix: `.${OPEN} ~ .read-more-toggle .rm-open` },
        { decl: 'transform: rotate(180deg);', suffix: `.${OPEN} ~ .read-more-toggle svg` },
      );
      out[det.params.button] = {
        settings: {
          tag: 'button',
          text: labelHtml,
          _cssClasses: 'read-more-toggle',
          _background: { color: { raw: 'transparent' } },
          _interactions: [{ id: rowId(cls, 'rm'), trigger: 'click', action: 'toggleAttribute', target: 'custom', targetSelector: `.${cls}`, actionAttributeKey: 'class', actionAttributeValue: OPEN }],
        },
        dropSettings: ['link'],
        css: [
          { decl: 'background-color: transparent;' },
          // A button the designer pinned over the bottom edge stays at the bottom of the frame while it grows. A top offset from another frame
          // (the phone frame pins it with `top`) would leave it in the middle of the opened text.
          ...(buttonNode?.place === 'ABSOLUTE' ? pinnedBottom(root, buttonNode) : []),
        ],
      };
    }
    return out;
  },
};
