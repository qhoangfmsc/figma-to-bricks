import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRoot } from '../modules/read-figma/normalize.mjs';
import { buildTemplate } from '../modules/write-bricks/render/index.mjs';
import { fitIntent, stepOpenBreakpoints } from '../modules/breakpoints/intent/index.mjs';
// The one responsive engine: step the open breakpoints, then the shape rules.
const fitEngine = (template, { frameWidth = 1440, coveredUntil = 0, keep = [] } = {}) => { stepOpenBreakpoints(template, { keep }); return fitIntent(template, { frameWidth, coveredUntil, keep }); };

// The generate that reported 384px cards as 558.5px. The column is 1200px inside 382px of padding,
// so it is wider than the content box and sits at x 352.5. Width 100% at that frame starts at the
// padding (382) and the row wraps.
const box = (x, y, w, h) => ({ x, y, width: w, height: h });

test('a fill form inside a hug column keeps the Figma width', () => {
  const tree = normalizeRoot({ nodes: { r: { document: {
    id: 'r', name: 'Section', type: 'FRAME',
    absoluteBoundingBox: box(0, 0, 1905, 900),
    layoutMode: 'HORIZONTAL',
    primaryAxisSizingMode: 'AUTO',
    counterAxisSizingMode: 'AUTO',
    itemSpacing: 128,
    children: [{
      id: 'col', name: 'Column', type: 'FRAME',
      absoluteBoundingBox: box(0, 0, 481, 572),
      layoutMode: 'VERTICAL',
      primaryAxisSizingMode: 'AUTO',
      counterAxisSizingMode: 'AUTO',
      children: [{
        id: 'form', name: 'Form', type: 'FRAME',
        absoluteBoundingBox: box(0, 0, 481, 488),
        layoutMode: 'VERTICAL',
        layoutSizingHorizontal: 'FILL',
        layoutSizingVertical: 'HUG',
        paddingTop: 24, paddingRight: 24, paddingBottom: 24, paddingLeft: 24,
        cornerRadius: 34,
        fills: [{ type: 'SOLID', color: { r: 0.098, g: 0.243, b: 0.58, a: 1 } }],
        children: [],
      }],
    }],
  } } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, { overrides: {}, salt: 'formbox' });
  const form = built.template.content.find((e) => e.label === 'Form').settings;
  assert.equal(form._width, '481px');
  assert.equal(form._alignSelf, undefined);
  assert.equal(form._border.radius.top, '34px');
});

test('a box that hugs its width and fills the row height keeps its content width (no width 100% from the stretch control)', () => {
  const tree = normalizeRoot({ nodes: { r: { document: {
    id: 'r', name: 'Section', type: 'FRAME',
    absoluteBoundingBox: box(0, 0, 900, 200),
    layoutMode: 'HORIZONTAL',
    primaryAxisSizingMode: 'FIXED', counterAxisSizingMode: 'AUTO',
    children: [
      { id: 'rail', name: 'Rail', type: 'FRAME', absoluteBoundingBox: box(0, 0, 60, 200),
        layoutMode: 'VERTICAL', layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'FILL',
        paddingRight: 12, children: [{ id: 'dot', name: 'Dot', type: 'FRAME', absoluteBoundingBox: box(0, 0, 48, 30), layoutMode: 'VERTICAL', children: [] }] },
      { id: 'body', name: 'Body', type: 'FRAME', absoluteBoundingBox: box(60, 0, 840, 200),
        layoutMode: 'VERTICAL', layoutSizingHorizontal: 'FILL', layoutSizingVertical: 'HUG', children: [] },
    ],
  } } } }, 'r', { images: {}, svgs: {} });
  const { template } = buildTemplate(tree, {});
  const rail = template.content.find((e) => e.label === 'Rail');
  assert.equal(rail.settings._width, 'auto');
  assert.equal(rail.settings._alignSelf, undefined);
  assert.match(rail.settings._cssCustom ?? '', /align-self: stretch/);
});
