import { test } from 'node:test';
import assert from 'node:assert/strict';
import { figmaTexts, missingTexts } from '../modules/visual-check/coverage.mjs';

// Fixtures use copy that belongs to no generated file.
const text = (id, characters, extra = {}) => ({ id, type: 'TEXT', text: { characters }, ...extra });
const frame = (id, children, extra = {}) => ({ id, type: 'FRAME', children, ...extra });

test('figmaTexts keeps visible texts and drops hidden nodes and picture-exported texts', () => {
  const tree = frame('r', [
    text('a', 'Opening  hours\nMon to Fri'),
    frame('hid', [text('b', 'Never shown')], { visible: false }),
    text('c', 'glyph', { svg: { file: 'svg/c.svg' } }),
    text('d', '   '),
    frame('g', [text('e', 'Call us')]),
  ]);
  assert.deepEqual(figmaTexts(tree), [
    { node: 'a', text: 'opening hours mon to fri' },
    { node: 'e', text: 'call us' },
  ]);
});

test('missingTexts lists the Figma texts the rendered page does not hold, whitespace and case aside', () => {
  const texts = [{ node: 'a', text: 'free delivery' }, { node: 'b', text: 'returns in 30 days' }];
  assert.deepEqual(missingTexts(texts, 'FREE\n  DELIVERY on every order'), [{ node: 'b', text: 'returns in 30 days' }]);
  assert.deepEqual(missingTexts(texts, 'free delivery returns in 30 days'), []);
});
