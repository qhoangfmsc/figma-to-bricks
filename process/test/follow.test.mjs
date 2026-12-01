import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepPhoneColumns } from '../modules/breakpoints/follow.mjs';

test('equal cards that fill the phone row keep their column count on a wider screen, a row they do not fill is left alone', () => {
  const card = (id, parent) => ({ id, parent, name: 'block', settings: { '_width:mobile_portrait': '100px' } });
  const t = { content: [
    { id: 'g1', parent: 0, name: 'block', settings: { '_flexWrap:mobile_portrait': 'wrap', '_columnGap:mobile_portrait': '10px' } },
    card('k1', 'g1'), card('k2', 'g1'), card('k3', 'g1'),
    { id: 'g2', parent: 0, name: 'block', settings: { '_flexWrap:mobile_portrait': 'wrap', '_columnGap:mobile_portrait': '10px' } },
    card('m1', 'g2'), card('m2', 'g2'),
  ] };
  // 3 cards of 100 with gap 10 fill 320; the second row is 400 wide and 2 cards do not fill it
  keepPhoneColumns(t, { keep: ['mobile_portrait'], phoneRow: new Map([['g1', 320], ['g2', 400]]) });
  const by = (id) => t.content.find((e) => e.id === id).settings;
  assert.match(by('k1')._cssCustom, /width: calc\(\(100% - 20px\) \/ 3\)/);
  assert.equal(by('m1')._cssCustom, undefined);
  keepPhoneColumns({ content: [] }, { keep: [], phoneRow: new Map() });
});

import { fluidFill } from '../modules/breakpoints/follow.mjs';

test('a FILL child of a fixed-width row shares what is left, a child of a hugging row keeps its measured basis', () => {
  const t = { content: [
    { id: 'r1', parent: 0, name: 'block', settings: { _direction: 'row', _width: '900px' } },
    { id: 'a', parent: 'r1', name: 'block', settings: { _flexGrow: 1, _flexShrink: 1, _flexBasis: '300px' } },
    { id: 'b', parent: 'r1', name: 'block', settings: { _width: '200px', _flexBasis: '200px' } },
    { id: 'r2', parent: 0, name: 'block', settings: { _direction: 'row', _width: 'auto' } },
    { id: 'c', parent: 'r2', name: 'block', settings: { _flexGrow: 1, _flexShrink: 1, _flexBasis: '300px' } },
  ] };
  fluidFill(t);
  const by = (id) => t.content.find((e) => e.id === id).settings;
  assert.equal(by('a')._flexBasis, '0px');
  assert.equal(by('b')._flexBasis, '200px');
  assert.equal(by('c')._flexBasis, '300px');
});
