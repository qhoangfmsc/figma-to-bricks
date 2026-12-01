import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fluidBetween, lineValue } from '../modules/breakpoints/fluid.mjs';

// Fixtures use numbers and widths that belong to no generated file.
const el = (id, settings) => ({ id, parent: 0, name: 'block', settings });
const css = (t, id) => t.content.find((e) => e.id === id).settings._cssCustom ?? '';
// the browser's value of calc(a + b vw) at a window width
const at = (value, vw) => { const [, a, b] = value.match(/calc\((-?[\d.]+)px \+ (-?[\d.]+)vw\)/); return Number(a) + (Number(b) * vw) / 100; };

test('the line is the phone number at the phone width and the desktop number at the desktop width', () => {
  const v = lineValue(18, 40, 390, 1280);
  assert.ok(Math.abs(at(v, 390) - 18) < 0.05);
  assert.ok(Math.abs(at(v, 1280) - 40) < 0.05);
  assert.ok(Math.abs(at(v, 835) - 29) < 0.05); // halfway
});

test('type, padding and gap run on the line between the two frames; the rule covers only the widths between them', () => {
  const t = { content: [el('a', {
    _typography: { 'font-size': '40px', 'line-height': '52px' }, '_typography:mobile_portrait': { 'font-size': '24px', 'line-height': '32px' },
    _padding: { top: '80px', right: '0px', bottom: '80px', left: '0px' }, '_padding:mobile_portrait': { top: '32px', bottom: '32px' },
    _columnGap: '48px', '_columnGap:mobile_portrait': '16px',
  })] };
  const out = fluidBetween(t, { phoneWidth: 360, desktopWidth: 1200 });
  assert.equal(out.changed, 1);
  const rule = css(t, 'a');
  assert.match(rule, /@media \(min-width: 361px\) and \(max-width: 1199px\)/);
  for (const prop of ['font-size', 'line-height', 'padding-top', 'padding-bottom', 'column-gap']) assert.match(rule, new RegExp(`${prop}: calc\\(`));
  // a side the phone frame left out, or drew at the same number, is not touched
  assert.doesNotMatch(rule, /padding-left|padding-right/);
});

test('what one frame alone draws, other units and equal numbers are left alone', () => {
  const t = { content: [
    el('b', { _typography: { 'font-size': '16px' }, '_typography:mobile_portrait': { 'font-size': '16px' }, _width: '600px', '_width:mobile_portrait': '100%' }),
    el('c', { _padding: { top: '40px' } }),
    el('d', { _display: 'flex', '_display:mobile_portrait': 'none', _columnGap: '30px', '_columnGap:mobile_portrait': '10px' }),
    el('e', { _position: 'absolute', _columnGap: '30px', '_columnGap:mobile_portrait': '10px' }),
  ] };
  assert.equal(fluidBetween(t, { phoneWidth: 375, desktopWidth: 1440 }).changed, 0);
  for (const id of 'bcde') assert.equal(css(t, id), '');
});

test('no usable pair of widths writes nothing', () => {
  const t = { content: [el('f', { _columnGap: '30px', '_columnGap:mobile_portrait': '10px' })] };
  assert.equal(fluidBetween(t, { phoneWidth: 375, desktopWidth: 400 }).changed, 0);
  assert.equal(fluidBetween(t, { phoneWidth: null, desktopWidth: 1440 }).changed, 0);
});

test('a side padding that runs down to a smaller desktop number never drops under the 16px gutter', () => {
  const t = { content: [el('g', { _padding: { left: '0px', right: '0px' }, '_padding:mobile_portrait': { left: '20px', right: '20px' } })] };
  fluidBetween(t, { phoneWidth: 375, desktopWidth: 1440 });
  assert.match(css(t, 'g'), /padding-left: max\(16px, calc\(/);
});
