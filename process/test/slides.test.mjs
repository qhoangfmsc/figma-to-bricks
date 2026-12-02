import { test } from 'node:test';
import assert from 'node:assert/strict';
import { floatCards, gridCards, wrapSlides } from '../modules/build-steps/template/slides.mjs';
import { isFluidSlides, writeCarouselStage } from '../modules/write-bricks/components/carousel.mjs';

test('floating blocks keep their place from the picture corner, not from their own frame', () => {
  // the picture frame starts at absolute (100, 50); the frame holding the blocks starts at (340, 20); a block sits at (30, 8) inside it
  const cards = [{ id: 'a', box: { x: 30, y: 8, w: 120, h: 40 } }, { id: 'b', box: { x: 200, y: 90, w: 80, h: 40 } }];
  floatCards(cards, { chips: { absX: 340, absY: 20 }, picture: { absX: 100, absY: 50 } });
  assert.deepEqual(cards.map((c) => [c.box.x, c.box.y, c.place]), [[270, -22, 'ABSOLUTE'], [440, 60, 'ABSOLUTE']]);
});

test('grid blocks share one width, one height and fixed cells', () => {
  const cards = [1, 2, 3].map((n) => ({ id: `c${n}`, box: { x: n * 9, y: n * 7, w: 50 + n * 40, h: 30 + n * 5 } }));
  const out = gridCards(cards, { width: 300, columns: 2, gap: 10, cardHeight: 44 });
  assert.deepEqual([out.cardW, out.cardH, out.rows, out.height], [145, 44, 2, 98]);
  assert.deepEqual(cards.map((c) => [c.box.w, c.box.h, c.gridCell.col, c.gridCell.row, c.sizing.h]), [[145, 44, 0, 0, 'FILL'], [145, 44, 1, 0, 'FILL'], [145, 44, 0, 1, 'FILL']]);
  assert.ok(cards.every((c) => c.sizing.v === 'FILL'));
});

test('a floating slide narrower or shorter than the widest one sits in the middle of the slider', () => {
  const slide = (id, w, h) => ({ id, float: true, box: { x: 0, y: 0, w, h }, children: [{ id: `${id}a`, box: { x: 10, y: 20, w: 5, h: 5 } }] });
  const tree = { id: 'root', box: { w: 900, h: 500 }, children: [{ id: 'at', box: { x: 0, y: 0, w: 900, h: 500 }, children: [] }] };
  const { wrapper } = wrapSlides(tree, 'at', [slide('wide', 800, 400), slide('small', 500, 300)]);
  const [wide, small] = wrapper.children;
  assert.deepEqual([wide.box.w, wide.children[0].box.x], [800, 10]);
  assert.deepEqual([small.box.w, small.box.h, small.children[0].box.x, small.children[0].box.y], [800, 400, 160, 70]);
});

test('a slider of fluid slides takes the width of its place; a slider of floating slides keeps its drawn size', () => {
  const tree = () => ({ id: 'root', box: { w: 900, h: 500 }, children: [{ id: 'at', box: { x: 0, y: 0, w: 343, h: 500 }, children: [] }] });
  const fluid = (id) => ({ id, fluid: true, box: { x: 0, y: 0, w: 343, h: 300 }, children: [] });
  assert.deepEqual(wrapSlides(tree(), 'at', [fluid('a'), fluid('b')]).wrapper.sizing, { h: 'FILL', v: 'HUG' });
  assert.deepEqual(wrapSlides(tree(), 'at', [fluid('a'), { id: 'b', float: true, box: { x: 0, y: 0, w: 343, h: 300 }, children: [] }]).wrapper.sizing, { h: 'FIXED', v: 'FIXED' });
});

test('grid blocks from another frame are centred, text included, like the phone frame draws them', () => {
  const card = (n) => ({ id: `k${n}`, box: { x: 0, y: 0, w: 90, h: 30 }, layout: { mode: 'VERTICAL', primaryAlign: 'MIN', counterAlign: 'MIN', padding: { top: 4, right: 4, bottom: 4, left: 4 } },
    children: [{ id: `t${n}`, type: 'TEXT', text: { characters: 'abc', align: 'LEFT' } }] });
  const cards = [card(1), card(2)];
  gridCards(cards, { width: 200, columns: 2, gap: 8 });
  assert.ok(cards.every((c) => c.layout.mode === 'HORIZONTAL' && c.layout.primaryAlign === 'CENTER' && c.layout.counterAlign === 'CENTER' && c.layout.padding.top === 4));
  assert.ok(cards.every((c) => c.children[0].text.align === 'CENTER'));
});

test('a slider of fluid slides takes the height of its tallest slide: no fixed height, no height that follows the slide in view', () => {
  const s = { height: '300px', autoHeight: true };
  writeCarouselStage(s, { box: { w: 343, h: 300 }, sizing: { h: 'FILL', v: 'HUG' } }, [{ fluid: true }, { fluid: true }]);
  assert.equal(s.height, 'auto');
  assert.equal(s.autoHeight, undefined);
  assert.equal(s._height, 'auto');
  assert.match(s._cssCustom, /\.splide__list \{[^}]*align-items: stretch !important/);
  assert.doesNotMatch(s._cssCustom, /height: \d/);
  assert.match(s._cssCustom, /height: auto !important/);
  assert.equal(isFluidSlides([{ fluid: true }, {}]), false);
});
