import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findIssues } from '../modules/breakpoints/intent/audit.mjs';

const row = (o) => ({ i: 0, p: -1, id: null, tag: 'div', x: 0, y: 0, w: 100, h: 20, pos: 'static', ox: 'visible', oy: 'visible', dis: 'block', dir: 'row', sw: 100, cw: 100, sh: 20, ch: 20, text: 0, lh: 20, ...o });
const shot = (rows, vw = 400, scrollW = vw) => ({ vw, scrollW, rows: rows.map((r, i) => row({ i, ...r })) });
const kinds = (s) => findIssues(s).map((i) => i.kind);

test('a page wider than the window is one overflow, with the top-most element named once', () => {
  const s = shot([
    { p: -1, id: 'root', x: 0, w: 400 },
    { p: 0, id: 'wide', x: 0, w: 560 },
    { p: 1, id: 'inner', x: 10, w: 540 },
  ], 400, 560);
  const out = findIssues(s).filter((i) => i.kind === 'overflow');
  assert.deepEqual(out.map((i) => i.id), [null, 'wide']);
});

test('an element past the edge inside a scrolling ancestor is fine', () => {
  const s = shot([
    { p: -1, id: 'clip', w: 400, ox: 'auto' },
    { p: 0, id: 'item', x: 380, w: 300 },
  ]);
  assert.deepEqual(kinds(s), []);
});

test('two flow siblings that cover each other overlap; an absolute one does not', () => {
  const rows = [{ p: -1, id: 'host', w: 400, h: 200 }, { p: 0, id: 'a', w: 300, h: 100 }, { p: 0, id: 'b', y: 50, w: 300, h: 100 }];
  assert.deepEqual(kinds(shot(rows)), ['overlap']);
  rows[2].pos = 'absolute';
  assert.deepEqual(kinds(shot(rows)), []);
});

test('words squeezed into a sliver, and a clipped text box, are named', () => {
  assert.deepEqual(kinds(shot([{ p: -1, id: 't', x: 20, w: 30, text: 40 }])), ['squeezed']);
  assert.deepEqual(kinds(shot([{ p: -1, id: 'c', x: 20, w: 300, oy: 'hidden', sh: 120, ch: 60, text: 20 }])), ['clipped']);
});

test('text that wrapped into a tower is tall', () => {
  assert.deepEqual(kinds(shot([{ p: -1, id: 't', x: 20, w: 120, h: 400, lh: 20, text: 90 }])), ['tall']);
});

import { restackedByWidth } from '../modules/breakpoints/intent/audit.mjs';

test('a row that is a column at 1024 but a row at 1440 is restacked', () => {
  const mk = (dir) => ({ vw: 1024, scrollW: 1024, rows: [row({ i: 0, id: 'bar', dis: 'flex', dir })] });
  const result = { 1024: [], 1280: [] };
  restackedByWidth({ 1440: mk('row'), 1024: mk('column'), 1280: mk('row') }, result);
  assert.deepEqual(result[1024].map((i) => i.kind), ['restacked']);
  assert.deepEqual(result[1280], []);
});

test('the same long sentence visible twice is a duplicate', () => {
  const s = shot([
    { p: -1, id: 'a', w: 300, h: 40, t: 'Dịch vụ quản trị bao gồm giám sát và bảo trì máy chủ' },
    { p: -1, id: 'b', y: 60, w: 200, h: 90, t: 'Dịch vụ quản trị bao gồm giám sát và bảo trì máy chủ' },
    { p: -1, id: 'c', y: 120, w: 100, h: 20, t: 'Đăng ký' },
  ]);
  assert.deepEqual(findIssues(s).filter((i) => i.kind === 'duplicate').map((i) => i.id), ['b']);
});

test('a picture lying over the text of another branch is named', () => {
  const s = shot([
    { p: -1, id: 'top', w: 400, h: 600 },
    { p: 0, id: 'copy', y: 100, w: 300, h: 40, text: 50, t: 'Một dòng giới thiệu dài của khối chữ' },
    { p: 0, id: 'photos', w: 400, h: 400 },
    { p: 2, id: 'pic', tag: 'img', y: 90, w: 380, h: 200 },
  ]);
  assert.deepEqual(findIssues(s).filter((i) => i.kind === 'covers').map((i) => i.id), ['pic']);
});

test('the part of a picture that a crop frame clips covers nothing', () => {
  const s = shot([
    { p: -1, id: 'top', w: 400, h: 600 },
    { p: 0, id: 'crop', w: 300, h: 100, ox: 'hidden', oy: 'hidden' },
    { p: 1, id: 'pic', tag: 'img', w: 300, h: 300 },
    { p: 0, id: 'copy', y: 150, w: 300, h: 40, text: 50, t: 'Một dòng chữ nằm dưới khung cắt ảnh' },
  ]);
  assert.deepEqual(findIssues(s).filter((i) => i.kind === 'covers'), []);
});

import { typeScaleByWidth } from '../modules/breakpoints/intent/audit.mjs';

// The fixtures below use copy and sizes that belong to no generated file.
test('text that touches the screen edge is an edge issue; one with a gutter, or inside a scroller, is not', () => {
  assert.deepEqual(kinds(shot([{ p: -1, id: 'a', x: 2, w: 200, text: 30 }])), ['edge']);
  assert.deepEqual(kinds(shot([{ p: -1, id: 'a', x: 16, w: 360, text: 30 }])), []);
  assert.deepEqual(kinds(shot([{ p: -1, id: 'rail', x: 0, w: 400, ox: 'auto' }, { p: 0, id: 'a', x: 2, w: 200, text: 30 }])), []);
});

import { sameShapeByWidth } from '../modules/breakpoints/intent/audit.mjs';
test('a picture whose ratio changed from the reference width is distorted; the same crop at both widths, or a cover, is not', () => {
  const pic = (o) => ({ p: -1, id: 'pic', tag: 'img', x: 16, w: 300, h: 150, nw: 800, nh: 400, fit: 'fill', ...o });
  const run = (ref, here) => { const r = { 375: [], 540: [] }; sameShapeByWidth({ 375: shot([pic(ref)]), 540: shot([pic(here)]) }, r); return r[540].map((i) => i.kind); };
  assert.deepEqual(run({}, { w: 300, h: 300 }), ['distorted']);
  assert.deepEqual(run({ w: 300, h: 270 }, { w: 400, h: 360 }), []); // a stretched crop Figma drew
  assert.deepEqual(run({}, { w: 300, h: 300, fit: 'cover' }), []);
});

test('a column that grew into long lines is a measure issue only against its own length at the reference width', () => {
  const p = (w, h) => ({ p: -1, id: 'p', x: 16, w, h, lh: 20, text: 420 });
  const run = (ref, here) => { const r = { 375: [], 540: [] }; sameShapeByWidth({ 375: shot([p(...ref)]), 540: shot([p(...here)]) }, r); return r[540].map((i) => i.kind); };
  assert.deepEqual(run([300, 120], [300, 60]), ['measure']);
  assert.deepEqual(run([300, 60], [300, 60]), []); // the design draws long lines
});

test('a picture shown far larger than its file is enlarged; one taller than the screen is long', () => {
  const pic = (o) => ({ p: -1, id: 'pic', tag: 'img', x: 16, w: 300, h: 150, nw: 150, nh: 75, fit: 'fill', ...o });
  assert.deepEqual(kinds(shot([pic({})])), ['enlarged']);
  assert.deepEqual(kinds({ ...shot([pic({ w: 380, h: 1200, nw: 760, nh: 2400 })]), vh: 800 }), ['long-picture']);
});

import { unevenByWidth } from '../modules/breakpoints/intent/audit.mjs';
test('two cards of one design that were one size at the reference width and differ at another width are uneven', () => {
  const host = { p: -1, id: 'list', x: 0, w: 400, h: 200, dis: 'flex' };
  const card = (id, h) => ({ p: 0, id, x: id === 'k1' ? 16 : 210, y: 0, w: 180, h, kids: 2, cls: 'brxe-block', fb: '180px', fg: '0', dis: 'flex' });
  const at = (h1, h2) => shot([host, card('k1', h1), card('k2', h2)]);
  const run = (a, b) => { const r = { 375: [], 540: [] }; unevenByWidth({ 375: at(...a), 540: at(...b) }, r); return r[540].map((i) => i.kind); };
  assert.deepEqual(run([120, 120], [120, 150]), ['uneven']);
  // Figma drew two heights (different copy): the same two heights at the other width are the design
  assert.deepEqual(run([120, 150], [120, 150]), []);
});

test('the type scale never shrinks on a wider window', () => {
  const at = (fs) => ({ vw: 0, scrollW: 0, rows: [row({ i: 0, id: 'h', text: 20, fs })] });
  const result = { 375: [], 768: [] };
  typeScaleByWidth({ 375: at(30), 768: at(24) }, result);
  assert.deepEqual(result[768].map((i) => i.kind), ['type-inverted']);
  const ok = { 375: [], 768: [] };
  typeScaleByWidth({ 375: at(24), 768: at(30) }, ok);
  assert.deepEqual(ok[768], []);
});

test('a box with words that a clipping frame cuts at the screen edge is overflow; a decorative picture bleeding off is not', () => {
  const rows = (tag, text) => [{ p: -1, id: 'frame', x: 0, w: 400, ox: 'hidden' }, { p: 0, id: 'card', tag, x: 300, w: 300, text }];
  assert.deepEqual(kinds(shot(rows('div', 30))), ['overflow']);
  assert.deepEqual(kinds(shot(rows('img', 0))), []);
});

import { PHONE_SCREENS, WIDTHS as ALL_WIDTHS } from '../modules/breakpoints/intent/audit.mjs';
test('the two phone screens are always in the audited widths', () => {
  assert.deepEqual(PHONE_SCREENS, [{ width: 360, height: 640 }, { width: 412, height: 823 }]);
  for (const s of PHONE_SCREENS) assert.ok(ALL_WIDTHS.includes(s.width));
});
