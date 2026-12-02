import { test } from 'node:test';
import assert from 'node:assert/strict';
import { floatCards } from '../modules/build-steps/template/slides.mjs';

test('floating blocks keep their place from the picture corner, not from their own frame', () => {
  // the picture frame starts at absolute (100, 50); the frame holding the blocks starts at (340, 20); a block sits at (30, 8) inside it
  const cards = [{ id: 'a', box: { x: 30, y: 8, w: 120, h: 40 } }, { id: 'b', box: { x: 200, y: 90, w: 80, h: 40 } }];
  floatCards(cards, { chips: { absX: 340, absY: 20 }, picture: { absX: 100, absY: 50 } });
  assert.deepEqual(cards.map((c) => [c.box.x, c.box.y, c.place]), [[270, -22, 'ABSOLUTE'], [440, 60, 'ABSOLUTE']]);
});
