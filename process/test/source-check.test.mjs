import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceCheck, cssSizes } from '../modules/maintenance/source-check.mjs';

// Fixtures use copy and numbers that belong to no generated file.
const node = (id, sizing, box, extra = {}) => [id, { id, sizing: { h: sizing, v: 'HUG' }, box: { w: box.w, h: box.h }, layout: { gap: 8, padding: { top: 4, right: 4, bottom: 4, left: 4 } }, ...extra }];
const el = (id, settings, label = 'x') => ({ id, name: 'block', label, settings });

test('a px flex-basis on a node Figma draws HUG or FILL is listed', () => {
  const nodes = new Map([node('f1', 'HUG', { w: 91, h: 40 }), node('f2', 'FILL', { w: 233, h: 40 })]);
  const content = [
    el('b1', { _cssCustom: '/*i:v:b1*/ @media (max-width: 999px) { #brxe-b1 { flex: 0 1 320px; width: auto; min-width: min(360px, 100%); } }' }),
    el('b2', { _cssCustom: '@media (max-width: 999px) { #brxe-b2 { flex: 1 1 233px; } }' }),
  ];
  const found = sourceCheck({ content, mapping: { f1: { bricksId: 'b1' }, f2: { bricksId: 'b2' } }, nodes });
  assert.deepEqual(found.map((f) => [f.figma, f.where, f.value]), [['f1', 'flex-basis', 320], ['f1', 'min-width', 360], ['f2', 'flex-basis', 233]]);
});

test('a FIXED size equal to a number the node draws is not listed; a different one is', () => {
  const nodes = new Map([node('f3', 'FIXED', { w: 417, h: 66 }, { limits: { maxWidth: 520 } })]);
  const ok = sourceCheck({ content: [el('b3', { _width: '417px', _height: '66px', _widthMax: '520px' })], mapping: { f3: { bricksId: 'b3' } }, nodes });
  assert.equal(ok.length, 0);
  const bad = sourceCheck({ content: [el('b3', { _width: '418px', _height: '70px' })], mapping: { f3: { bricksId: 'b3' } }, nodes });
  assert.deepEqual(bad.map((f) => f.value), [418, 70]);
});

test('auto, percent and zero are not px sizes', () => {
  const nodes = new Map([node('f4', 'HUG', { w: 50, h: 20 })]);
  const content = [el('b4', { _width: 'auto', _widthMax: '100%', _cssCustom: '#brxe-b4 { min-width: 0; }' })];
  assert.equal(sourceCheck({ content, mapping: { f4: { bricksId: 'b4' } }, nodes }).length, 0);
});

test('cssSizes reads the flex-basis, the floor and a width', () => {
  const css = '#brxe-z { flex: 0 1 140px; min-width: min(90px, 100%); } #brxe-z { width: 33px; max-width: 100%; }';
  assert.deepEqual(cssSizes(css).map((c) => [c.where, c.value]), [['flex-basis', 140], ['min-width', 90], ['width', 33]]);
});
