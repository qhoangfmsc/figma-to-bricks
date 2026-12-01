import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchTrees, disagreeingPairs } from '../modules/breakpoints/match.mjs';

const txt = (id, s) => ({ id, name: 'T', type: 'TEXT', text: { characters: s }, children: [] });
const box = (id, name, children) => ({ id, name, type: 'FRAME', children });
const tree = (prefix, words, name = 'Group') => box(`${prefix}0`, 'Root', [box(`${prefix}1`, name, words.map((w, i) => txt(`${prefix}t${i}`, w)))]);

test('a container whose phone frame draws other words is cut; one that reuses the words is kept', () => {
  const base = tree('b', ['alpha one', 'beta two', 'gamma three', 'delta four']);
  const other = tree('v', ['lorem ipsum', 'dolor sit', 'amet more', 'consectetur']);
  const { pairs } = matchTrees(base, other);
  assert.deepEqual(disagreeingPairs(base, other, pairs).map((c) => c.base), ['b1']);
  const same = tree('v', ['alpha one', 'beta two', 'gamma three', 'delta four']);
  assert.deepEqual(disagreeingPairs(base, same, matchTrees(base, same).pairs), []);
});

test('a hand-written alias inside the container keeps the pairing', () => {
  const base = tree('b', ['alpha one', 'beta two', 'gamma three']);
  const other = tree('v', ['lorem ipsum', 'dolor sit', 'amet more']);
  const { pairs } = matchTrees(base, other, { aliases: { vt0: 'bt0' } });
  assert.deepEqual(disagreeingPairs(base, other, pairs, { aliases: { vt0: 'bt0' } }), []);
});

test('fewer than three words is not enough evidence to cut', () => {
  const base = tree('b', ['alpha one', 'beta two']);
  const other = tree('v', ['lorem ipsum', 'dolor sit']);
  assert.deepEqual(disagreeingPairs(base, other, matchTrees(base, other).pairs), []);
});
