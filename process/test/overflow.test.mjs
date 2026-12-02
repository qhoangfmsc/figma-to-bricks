import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, plan } from '../modules/visual-check/overflow.mjs';

// Descriptors use sizes and cases that belong to no generated file.
const base = { scrollerClient: 0, childCount: 0, position: 'relative', whiteSpace: 'normal', hasText: false, parentDisplay: 'flex', flexShrink: 1, width: 300, parentWidth: 200, maxWidth: 'none' };

test('an item that fits its scroller, or a multi-column track, is intended and never touched', () => {
  assert.deepEqual(judge({ ...base, scrollerClient: 400, width: 380 }), { intended: true, cause: 'scroller', remedy: null });
  assert.deepEqual(judge({ ...base, scrollerClient: 200, width: 900, childCount: 4 }), { intended: true, cause: 'scroller', remedy: null });
});

test('a single leaf wider than the scroller that holds it only makes the scroll: it is a defect with a cause', () => {
  assert.deepEqual(judge({ ...base, scrollerClient: 200, width: 300, flexShrink: 0 }), { intended: false, cause: 'fixed-no-shrink', remedy: { _flexShrink: 1 } });
});

test('a bare line of text that just fits its scroller is still the cause, not a scroll item', () => {
  assert.deepEqual(judge({ ...base, scrollerClient: 343, width: 343, hasText: true, flexShrink: 0, parentWidth: 343 }), { intended: false, cause: 'fixed-no-shrink', remedy: { _flexShrink: 1 } });
});

test('a fixed width that does not shrink in a narrower flex parent gets flex-shrink 1', () => {
  assert.deepEqual(judge({ ...base, flexShrink: 0 }), { intended: false, cause: 'fixed-no-shrink', remedy: { _flexShrink: 1 } });
});

test('a fixed width wider than its parent with no cap gets max-width 100%', () => {
  assert.deepEqual(judge({ ...base, parentDisplay: 'block' }), { intended: false, cause: 'wider-than-parent', remedy: { _widthMax: '100%' } });
});

test('pinned boxes and no-wrap text are named but not rewritten, and an unclear case is not guessed', () => {
  assert.deepEqual(judge({ ...base, position: 'absolute' }), { intended: false, cause: 'pinned', remedy: null });
  assert.deepEqual(judge({ ...base, whiteSpace: 'nowrap', hasText: true }), { intended: false, cause: 'text-nowrap', remedy: null });
  assert.deepEqual(judge({ ...base, width: 150, parentWidth: 200 }), { intended: false, cause: 'unknown', remedy: null });
});

test('plan lists unintended offenders per width and merges one remedy per element', () => {
  const off = (id, extra) => ({ id, intended: false, cause: 'fixed-no-shrink', remedy: { _flexShrink: 1 }, ...extra });
  const result = [
    { width: 320, offenders: [off('aa11'), { id: 'tab1', intended: true, cause: 'scroller', remedy: null }] },
    { width: 375, offenders: [off('aa11'), off('bb22', { cause: 'wider-than-parent', remedy: { _widthMax: '100%' } })] },
  ];
  const p = plan(result);
  assert.equal(p.lines.length, 3);
  assert.deepEqual(p.fixes, [{ id: 'aa11', settings: { _flexShrink: 1 } }, { id: 'bb22', settings: { _widthMax: '100%' } }]);
});
