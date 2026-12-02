import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentLost, framesToRemedy, remedyHelped } from '../modules/breakpoints/remedy.mjs';

// Fixtures: frame names and counts that belong to no generated file.
const frame = (key, missing, total = 10) => ({ key, verify: missing ? { coverage: { total, missing: Array.from({ length: missing }, (_, i) => ({ node: `n${i}` })) } } : { visual: 1 } });

test('only a breakpoint frame that lost content and was not tried gets the remedy', () => {
  const frames = [frame('desktop', 2), frame('tablet_portrait', 3), frame('mobile_portrait', 4), frame('mobile_landscape', 0)];
  const variants = [{ key: 'tablet_portrait', whole: true }, { key: 'mobile_portrait' }, { key: 'mobile_landscape' }];
  assert.deepEqual(framesToRemedy(frames, variants).map((f) => f.key), ['mobile_portrait']);
});

test('the remedy is kept only when the frame shows more text and no other frame shows less', () => {
  const before = [frame('desktop', 0), frame('mobile_portrait', 6)];
  assert.equal(remedyHelped(before, [frame('desktop', 0), frame('mobile_portrait', 0)], 'mobile_portrait'), true);
  assert.equal(remedyHelped(before, [frame('desktop', 0), frame('mobile_portrait', 6)], 'mobile_portrait'), false);
  assert.equal(remedyHelped(before, [frame('desktop', 2), frame('mobile_portrait', 1)], 'mobile_portrait'), false);
});

test('contentLost lists every frame that still lacks text', () => {
  assert.deepEqual(contentLost([frame('desktop', 0), frame('mobile_portrait', 3, 12)]), [{ key: 'mobile_portrait', missing: 3, total: 12 }]);
});
