import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, fitIntent } from '../modules/breakpoints/intent/index.mjs';

// Fixtures use copy and numbers that belong to no generated file: the rules name a shape, not a section.
const el = (id, parent, name, settings = {}) => ({ id, parent, name, settings });
const sec = (...kids) => [
  el('root', 0, 'section', { _display: 'flex', _direction: 'column', _width: '100%' }),
  ...kids,
];
const css = (template, id) => template.content.find((e) => e.id === id).settings._cssCustom ?? '';

test('children of one drawn size are a wrap-grid and wrap by themselves', () => {
  const card = (id) => el(id, 'row', 'block', { _width: '300px', _height: '200px', _display: 'flex', _direction: 'column' });
  const template = { content: sec(
    el('row', 'root', 'block', { _display: 'flex', _direction: 'row', _columnGap: '20px', _width: '980px' }),
    card('c1'), card('c2'), card('c3'),
  ) };
  assert.equal(classify(template).kind.get('row'), 'wrap-grid');
  fitIntent(template, { frameWidth: 1280 });
  // compact range (<= 991): the browser decides the count
  assert.match(css(template, 'row'), /@media \(max-width: 991px\) \{ #brxe-row \{ flex-wrap: wrap; row-gap: 20px/);
  assert.match(css(template, 'c1'), /@media \(max-width: 991px\) \{ #brxe-c1 \{ flex: 0 1 300px; width: auto; min-width: min\(300px, 100%\)/);
  // wide range (>= 992): the drawn line stays one line, every card may shrink
  assert.match(css(template, 'row'), /@media \(max-width: 1279px\) and \(min-width: 992px\) \{ #brxe-row \{ flex-wrap: nowrap/);
  assert.match(css(template, 'c1'), /\(min-width: 992px\) \{ #brxe-c1 \{ flex: 0 1 300px; width: auto; min-width: 0/);
});

test('a row of one icon and one label is a row: it never wraps or stacks', () => {
  const template = { content: sec(
    el('bar', 'root', 'block', { _display: 'flex', _direction: 'row', _width: '600px' }),
    el('label', 'bar', 'text-basic', { _width: '520px' }),
    el('mark', 'bar', 'icon', { _width: '24px', _flexShrink: 0 }),
  ) };
  assert.equal(classify(template).kind.get('bar'), 'row');
  fitIntent(template, { frameWidth: 1280 });
  assert.doesNotMatch(css(template, 'bar'), /flex-wrap|flex-direction/);
});

test('a text block beside a wide picture is a split, its floor is the drawn width', () => {
  const template = { content: sec(
    el('hero', 'root', 'block', { _display: 'flex', _direction: 'row', _columnGap: '48px', _width: '1100px' }),
    el('copy', 'hero', 'block', { _display: 'flex', _direction: 'column', _width: '520px' }),
    el('h', 'copy', 'heading', { _width: '520px' }),
    el('art', 'hero', 'block', { _width: '500px', _height: '420px' }),
    el('img', 'art', 'image', {}),
  ) };
  assert.equal(classify(template).kind.get('hero'), 'split');
  fitIntent(template, { frameWidth: 1280 });
  assert.match(css(template, 'copy'), /flex: 0 1 520px; width: auto; min-width: min\(520px, 100%\)/);
  assert.match(css(template, 'hero'), /flex-wrap: wrap/);
});

test('a width a pasted frame drew is not restyled; the guard still holds', () => {
  const template = { content: sec(
    el('row', 'root', 'block', { _display: 'flex', _direction: 'row', _columnGap: '10px', _width: '900px' }),
    el('a', 'row', 'block', { _width: '400px', _height: '100px' }),
    el('b', 'row', 'block', { _width: '400px', _height: '100px' }),
  ) };
  fitIntent(template, { frameWidth: 1280, coveredUntil: 1279 });
  assert.doesNotMatch(css(template, 'row'), /flex-wrap/);
  assert.match(css(template, 'a'), /max-width: 100%/);
});

test('every fixed px width gets max-width 100% and a flex item gets min-width 0', () => {
  const template = { content: sec(
    el('col', 'root', 'block', { _display: 'flex', _direction: 'column', _width: '700px' }),
    el('t', 'col', 'text-basic', { _width: '640px', _typography: { 'white-space': 'pre' } }),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  assert.match(css(template, 'col'), /max-width: 100%/);
  assert.match(css(template, 't'), /overflow-wrap: break-word/);
  assert.match(css(template, 't'), /white-space: pre-wrap/);
  assert.match(css(template, 't'), /min-width: 0/);
});

test('a card block with a drawn height that holds text grows; a picture keeps its ratio', () => {
  const template = { content: sec(
    el('box', 'root', 'block', { _display: 'flex', _direction: 'column', _width: '500px', _height: '240px' }),
    el('p', 'box', 'text-basic', {}),
    el('pic', 'root', 'block', { _width: '400px', _height: '300px' }),
    el('im', 'pic', 'image', {}),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  assert.match(css(template, 'box'), /height: auto/);
  assert.match(css(template, 'pic'), /aspect-ratio: 400 \/ 300/);
});

test('an absolute column inside a px host becomes a share of the host', () => {
  const template = { content: sec(
    el('host', 'root', 'block', { _display: 'flex', _direction: 'column', _width: '1000px', _height: '300px' }),
    el('abs', 'host', 'block', { _position: 'absolute', _left: '250px', _width: '300px' }),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  assert.match(css(template, 'abs'), /left: min\(250px, 25%\); width: min\(300px, 30%\)/);
});

test('a scroll row is left alone', () => {
  const template = { content: sec(
    el('clip', 'root', 'block', { _display: 'flex', _direction: 'row', _overflow: 'auto', _width: '800px' }),
    el('a', 'clip', 'block', { _width: '400px', _height: '90px' }),
    el('b', 'clip', 'block', { _width: '400px', _height: '90px' }),
  ) };
  assert.equal(classify(template).kind.get('clip'), 'scroll');
  fitIntent(template, { frameWidth: 1280 });
  assert.doesNotMatch(css(template, 'clip'), /flex-wrap/);
});

import { stepOpenBreakpoints } from '../modules/breakpoints/intent/index.mjs';

test('open breakpoints step type and spacing down; a pasted frame keeps its own', () => {
  const mk = () => ({ content: sec(el('h', 'root', 'heading', { _typography: { 'font-size': '72px', 'line-height': '80px' }, _padding: { top: '96px', left: '96px', right: '96px', bottom: '96px' } })) });
  const solo = mk();
  stepOpenBreakpoints(solo, { keep: [] });
  const h = solo.content.find((e) => e.id === 'h').settings;
  assert.equal(h['_typography:mobile_portrait']['font-size'], '48px');
  assert.ok(h['_padding:tablet_portrait']);
  const framed = mk();
  stepOpenBreakpoints(framed, { keep: ['mobile_portrait'] });
  assert.equal(framed.content.find((e) => e.id === 'h').settings['_typography:mobile_portrait'], undefined);
});

test('accordion contract: title row never wraps, the question shrinks, the icon keeps its size', () => {
  const template = { content: sec(
    el('title', 'root', 'block', { _display: 'flex', _direction: 'row', _cssClasses: 'accordion-title-wrapper' }),
    el('q', 'title', 'text-basic', {}),
    el('plus', 'title', 'icon', { _width: '24px' }),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  assert.match(css(template, 'title'), /flex-wrap: nowrap/);
  assert.match(css(template, 'q'), /flex: 1 1 0; min-width: 0/);
  assert.match(css(template, 'plus'), /flex: 0 0 auto/);
});

test('a grid of equal px tracks fits as many columns as there is room; unequal tracks fall back to one column', () => {
  const equal = { content: sec(
    el('g', 'root', 'block', { _display: 'grid', _gridTemplateColumns: '240px 240px 240px', _width: '760px' }),
    el('a', 'g', 'block', {}), el('b', 'g', 'block', {}),
  ) };
  const r = fitIntent(equal, { frameWidth: 1280 });
  assert.equal(r.kinds.g, 'grid');
  assert.match(css(equal, 'g'), /repeat\(auto-fit, minmax\(min\(240px, 100%\), 1fr\)\)/);
  const unequal = { content: sec(
    el('g', 'root', 'block', { _display: 'grid', _gridTemplateColumns: '300px 120px', _width: '460px' }),
    el('a', 'g', 'block', {}), el('b', 'g', 'block', {}),
  ) };
  assert.equal(fitIntent(unequal, { frameWidth: 1280 }).kinds.g, 'grid-single');
  assert.match(css(unequal, 'g'), /grid-template-columns: minmax\(0, 1fr\)/);
});

test('an element the pasted phone frame did not draw takes the shape rules at every width; a drawn one only in the open band', () => {
  const mk = () => ({ content: sec(
    el('row', 'root', 'block', { _display: 'flex', _direction: 'row', _columnGap: '16px', _width: '1000px' }),
    el('a', 'row', 'block', { _width: '300px', _height: '120px' }),
    el('b', 'row', 'block', { _width: '300px', _height: '120px' }),
  ) });
  const undrawn = mk();
  fitIntent(undrawn, { frameWidth: 1280, coveredUntil: 991, drawn: new Set(['root']) });
  assert.match(css(undrawn, 'row'), /@media \(max-width: 991px\) \{ #brxe-row \{ flex-wrap: wrap/);
  const drawn = mk();
  fitIntent(drawn, { frameWidth: 1280, coveredUntil: 991, drawn: new Set(['row']) });
  // the compact range is the phone frame's: no wrap there. The wide range keeps the drawn line.
  assert.doesNotMatch(css(drawn, 'row'), /flex-wrap: wrap/);
  assert.match(css(drawn, 'row'), /\(min-width: 992px\) \{ #brxe-row \{ flex-wrap: nowrap/);
});

test('an overlay share never exceeds the drawn px', () => {
  const template = { content: sec(
    el('host', 'root', 'block', { _display: 'flex', _direction: 'column', _width: '1000px', _height: '300px' }),
    el('abs', 'host', 'block', { _position: 'absolute', _left: '250px', _width: '300px' }),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  assert.match(css(template, 'abs'), /left: min\(250px, 25%\); width: min\(300px, 30%\)/);
});

test('a fixed width with a drawn cap keeps the cap and never passes its parent', () => {
  const template = { content: sec(el('col', 'root', 'block', { _display: 'flex', _direction: 'column', _width: '1296px', _widthMax: '1440px' })) };
  fitIntent(template, { frameWidth: 1600 });
  assert.match(css(template, 'col'), /max-width: min\(1440px, 100%\)/);
});

test('a pinned box with a left offset cannot pass the right edge of its host', () => {
  const template = { content: sec(
    el('host', 'root', 'block', { _display: 'flex', _direction: 'column', _position: 'relative' }),
    el('pin', 'host', 'block', { _position: 'absolute', _left: '4.5px', _width: '100%' }),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  assert.match(css(template, 'pin'), /max-width: calc\(100% - 4.5px\)/);
});

test('a pinned box offset by a share of its host is held inside it too', () => {
  const template = { content: sec(
    el('host', 'root', 'block', { _display: 'flex', _direction: 'column', _position: 'relative' }),
    el('pin', 'host', 'block', { _position: 'absolute', _left: '0.5%', _width: '100%' }),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  assert.match(css(template, 'pin'), /max-width: calc\(100% - 0.5%\)/);
});

test('a box whose text is pinned keeps its drawn height; a flow text box grows only below the laptop width', () => {
  const template = { content: sec(
    el('art', 'root', 'block', { _display: 'flex', _direction: 'column', _width: '900px', _height: '420px' }),
    el('pinned', 'art', 'text-basic', { _position: 'absolute', _left: '10px' }),
    el('card', 'root', 'block', { _display: 'flex', _direction: 'column', _width: '500px', _height: '240px' }),
    el('p', 'card', 'text-basic', {}),
  ) };
  fitIntent(template, { frameWidth: 2284 });
  assert.doesNotMatch(css(template, 'art'), /height: auto/);
  assert.match(css(template, 'card'), /@media \(max-width: 1024px\) \{ #brxe-card \{ height: auto/);
});

test('price table contract: the package row wraps and its looped cards keep the drawn width while they fit', () => {
  const template = { content: sec(
    el('plans', 'root', 'block', { _display: 'flex', _direction: 'row', _columnGap: '20px', _width: '1000px' }),
    el('plan', 'plans', 'block', { _width: '300px', _height: '400px', _hidden: { _cssClasses: 'f2b-pkg' } }),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  assert.match(css(template, 'plans'), /flex-wrap: wrap; row-gap: 20px/);
  assert.match(css(template, 'plans'), /#brxe-plans > \.f2b-pkg \{ flex: 0 1 300px; min-width: min\(300px, 100%\)/);
});

test('an unwrapped text (nowrap) may wrap under the frame width, a button keeps its line', () => {
  const template = { content: sec(
    el('t', 'root', 'text-basic', { _typography: { 'white-space': 'nowrap' } }),
    el('b', 'root', 'button', { _typography: { 'white-space': 'nowrap' } }),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  assert.match(css(template, 't'), /white-space: normal/);
  assert.doesNotMatch(css(template, 'b'), /white-space/);
});

// Two ranges (owner's decision 2026-11-30): tablet and below follow the phone design, laptop and up follow the desktop design.
test('wide range: a row drawn in one line stays in one line and shrinks; it wraps only in the compact range', () => {
  const stat = (id) => el(id, 'bar', 'block', { _width: '250px', _flexShrink: 0, _display: 'flex', _direction: 'column' });
  const template = { content: sec(
    el('bar', 'root', 'block', { _display: 'flex', _direction: 'row', _flexWrap: 'nowrap', _width: '1000px', _columnGap: '0px' }),
    stat('s1'), stat('s2'), stat('s3'), stat('s4'),
  ) };
  fitIntent(template, { frameWidth: 1600, coveredUntil: 991, drawn: new Set(['bar', 's1', 's2', 's3', 's4']) });
  assert.match(css(template, 'bar'), /\(min-width: 992px\) \{ #brxe-bar \{ flex-wrap: nowrap/);
  assert.doesNotMatch(css(template, 'bar'), /flex-wrap: wrap/);
  assert.match(css(template, 's1'), /\(min-width: 992px\) \{ #brxe-s1 \{ flex: 0 1 250px; width: auto; min-width: 0/);
});

test('wide range: cards that Figma drew in two lines keep two lines of the same count', () => {
  const card = (id) => el(id, 'list', 'block', { _width: '300px', _height: '160px', _display: 'flex', _direction: 'column' });
  const template = { content: sec(
    el('list', 'root', 'block', { _display: 'flex', _direction: 'row', _flexWrap: 'wrap', _columnGap: '20px', _rowGap: '20px', _width: '940px' }),
    card('k1'), card('k2'), card('k3'), card('k4'), card('k5'), card('k6'),
  ) };
  fitIntent(template, { frameWidth: 1600, coveredUntil: 991, drawn: new Set(['list', 'k1']) });
  assert.match(css(template, 'k1'), /flex: 0 1 calc\(\(100% - 40px\) \/ 3\)/);
});

test('wide range: px tracks keep their column count, compact range still fits by room', () => {
  const template = { content: sec(
    el('tiles', 'root', 'block', { _display: 'grid', _gridTemplateColumns: '210px 210px 210px 210px', _width: '900px' }),
    el('t1', 'tiles', 'block', { _width: '210px', _height: '90px' }),
    el('t2', 'tiles', 'block', { _width: '210px', _height: '90px' }),
  ) };
  fitIntent(template, { frameWidth: 1600, coveredUntil: 991, drawn: new Set(['tiles']) });
  assert.match(css(template, 'tiles'), /\(min-width: 992px\) \{ #brxe-tiles \{ grid-template-columns: minmax\(0, 210fr\) minmax\(0, 210fr\) minmax\(0, 210fr\) minmax\(0, 210fr\)/);
  assert.doesNotMatch(css(template, 'tiles'), /auto-fit/);
});

test('a section whose content is narrower than the window plus gutters keeps 16px on each side', () => {
  const template = { content: [
    el('top', 0, 'section', { _display: 'flex', _direction: 'column', _width: '100%', _padding: { top: '40px', left: '0px', right: '0px' } }),
    el('inner', 'top', 'block', { _width: '1040px', _display: 'flex', _direction: 'column' }),
  ] };
  fitIntent(template, { frameWidth: 1800, coveredUntil: 991, drawn: new Set(['top', 'inner']) });
  assert.match(css(template, 'top'), /@media \(max-width: 1072px\) and \(min-width: 992px\) \{ body #brxe-top \{ padding-left: 16px; padding-right: 16px/);
  // the compact range belongs to the phone frame: no gutter rule there
  assert.doesNotMatch(css(template, 'top'), /\(max-width: 991px\)/);
});

test('a box pinned in a centred frame keeps its size and slides left only when the window has no room for it', () => {
  const template = { content: [
    el('top', 0, 'section', { _display: 'flex', _direction: 'column', _alignItems: 'center', _width: '100%' }),
    el('host', 'top', 'block', { _width: '600px', _position: 'relative' }),
    el('badge', 'host', 'block', { _position: 'absolute', _left: '260px', _top: '10px', _width: '380px', _height: '70px' }),
  ] };
  // frame 2000 wide, badge drawn at x 1230..1610: 1230 + 380 - 1000 = 610 past the centre, +16 gutter = 626
  fitIntent(template, { frameWidth: 2000, coveredUntil: 991, drawn: new Set(['top', 'host', 'badge']), anchors: new Map([['badge', { x: 1230, w: 380 }]]) });
  assert.match(css(template, 'badge'), /@media \(max-width: 1252px\) and \(min-width: 992px\) \{ #brxe-badge \{ left: calc\(260px \+ 50vw - 626px\); max-width: none/);
  // the host-width guard is the compact range's
  assert.doesNotMatch(css(template, 'badge'), /\(max-width: 1999px\) \{ #brxe-badge \{ max-width: calc/);
});

test('cards drawn at one height are stretched to one height on every line', () => {
  const card = (id) => el(id, 'cards', 'block', { _width: '240px', _height: '210px', _display: 'flex', _direction: 'column' });
  const template = { content: sec(
    el('cards', 'root', 'block', { _display: 'flex', _direction: 'row', _columnGap: '16px', _width: '1000px', _alignItems: 'flex-start' }),
    card('m1'), card('m2'), card('m3'), card('m4'),
  ) };
  fitIntent(template, { frameWidth: 1600, coveredUntil: 991, drawn: new Set(['cards']) });
  assert.match(css(template, 'cards'), /\(min-width: 992px\) \{ #brxe-cards \{ align-items: stretch/);
});

test('a picture stretched into its box keeps that box ratio in the wide range', () => {
  const template = { content: sec(
    el('frame', 'root', 'block', { _width: '300px', _height: '200px', _display: 'flex' }),
    el('pic', 'frame', 'image', { _width: '100%', _height: '100%', _objectFit: 'fill' }),
  ) };
  fitIntent(template, { frameWidth: 1600, coveredUntil: 991, drawn: new Set(['pic']), anchors: new Map([['pic', { x: 0, w: 300, h: 200 }]]) });
  assert.match(css(template, 'pic'), /\(min-width: 992px\) \{ #brxe-pic \{ height: auto; aspect-ratio: 300 \/ 200/);
});

test('a picture frame wider than its clipping parent is a crop and is not clamped; a box with words in the same parent is', () => {
  const template = { content: sec(
    el('window', 'root', 'block', { _width: '320px', _height: '180px', _overflow: 'hidden' }),
    el('photo', 'window', 'block', { _width: '440px', _height: '180px' }),
    el('shot', 'photo', 'image', { _width: '100%', _height: '100%' }),
    el('note', 'window', 'block', { _width: '440px' }),
    el('words', 'note', 'text-basic', {}),
  ) };
  fitIntent(template, { frameWidth: 1400 });
  assert.doesNotMatch(css(template, 'photo'), /i:g:photo\*\/[^}]*max-width: 100%/);
  assert.match(css(template, 'note'), /i:g:note\*\/[^}]*max-width: 100%/);
});

test('equal phone pieces share the line: a drawn 2 x 2 stays 2 x 2 at every phone width', () => {
  const cell = (id) => el(id, 'quad', 'block', { _width: '220px', '_width:mobile_portrait': '150px', '_flexShrink:mobile_portrait': 0 });
  const template = { content: sec(
    el('quad', 'root', 'block', { _display: 'flex', _direction: 'row', _width: '900px', '_columnGap:mobile_portrait': '20px', '_flexWrap:mobile_portrait': 'wrap' }),
    cell('q1'), cell('q2'), cell('q3'), cell('q4'),
  ) };
  fitIntent(template, { frameWidth: 1280, coveredUntil: 991, keep: ['mobile_portrait'], phoneWidth: 360 });
  // (320 + 20) / (150 + 20) = 2 columns, each an equal share, so the cells scale with the window
  assert.match(css(template, 'q1'), /max-width: 478px\) \{ body #brxe-q1 \{ flex: 1 1 calc\(\(100% - 20px\) \/ 2\); width: auto; min-width: 0/);
  assert.match(css(template, 'quad'), /align-items: stretch/);
});

test('a box that holds text has no fixed height: the drawn height is its floor at every width', () => {
  const template = { content: sec(
    el('note', 'root', 'block', { _display: 'flex', _direction: 'column', _width: '420px', _height: '96px', '_height:mobile_portrait': '70px' }),
    el('words', 'note', 'text-basic', { _width: '100%' }),
  ) };
  fitIntent(template, { frameWidth: 1280, coveredUntil: 991, keep: ['mobile_portrait'] });
  assert.match(css(template, 'note'), /max-width: 991px\) \{ body #brxe-note \{ height: auto; min-height: 70px/);
  assert.match(css(template, 'note'), /min-width: 992px\) \{ body #brxe-note \{ height: auto; min-height: 96px/);
});

test('a table of subgrid columns keeps its column widths and its box scrolls sideways when the window is narrower', () => {
  const col = (id, w) => el(id, 'grid', 'block', { _flexBasis: `${w}px`, _cssCustom: `#brxe-${id} { display: grid; grid-template-rows: subgrid; grid-row: 1 / span 5; }` });
  const template = { content: sec(
    el('frame', 'root', 'block', { _display: 'flex', _direction: 'row', _width: '900px', _padding: { left: '10px', right: '10px' }, _overflow: 'hidden' }),
    el('grid', 'frame', 'block', { _cssCustom: '#brxe-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }' }),
    col('a', 200), col('b', 210), col('c', 190),
  ) };
  const { kinds } = fitIntent(template, { frameWidth: 1280 });
  assert.equal(kinds.grid, 'table');
  assert.match(css(template, 'grid'), /max-width: 652px\) \{ body #brxe-grid \{ min-width: 600px; grid-template-columns: 200px 210px 190px/);
  assert.match(css(template, 'frame'), /body #brxe-frame \{ overflow-x: auto/);
});

test('a piece Figma drew without a px width (HUG or FILL) gets no flex-basis and no floor', () => {
  const template = { content: sec(
    el('line', 'root', 'block', { _display: 'flex', _direction: 'row', _columnGap: '30px', _width: '900px' }),
    el('icon', 'line', 'block', { _width: 'auto', _flexShrink: 0, _display: 'flex', _direction: 'column' }),
    el('iconlabel', 'icon', 'text-basic', {}),
    el('body', 'line', 'block', { _width: 'auto', _flexGrow: 1, _flexShrink: 1, _display: 'flex', _direction: 'column' }),
    el('bodyh', 'body', 'heading', {}),
    el('side', 'line', 'block', { _width: '340px', _flexGrow: 0, _display: 'flex', _direction: 'column' }),
    el('sideh', 'side', 'heading', {}),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  for (const id of ['icon', 'body']) {
    assert.doesNotMatch(css(template, id), /flex: [\d.]+ [\d.]+ \d+px/);
    assert.doesNotMatch(css(template, id), /min-width: min\(/);
  }
  // the piece with a drawn width keeps it
  assert.match(css(template, 'side'), /flex: 0 1 340px/);
});

test('a FILL piece (grow) that measured a px width keeps its grow and gets no basis', () => {
  const template = { content: sec(
    el('bar', 'root', 'block', { _display: 'flex', _direction: 'row', _columnGap: '14px', _width: '800px' }),
    el('left', 'bar', 'block', { _width: '250px', _flexGrow: 0, _display: 'flex', _direction: 'column' }),
    el('leftt', 'left', 'text-basic', {}),
    el('fill', 'bar', 'block', { _width: '536px', _flexGrow: 1, _flexShrink: 1, _display: 'flex', _direction: 'column' }),
    el('fillt', 'fill', 'text-basic', {}),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  assert.doesNotMatch(css(template, 'fill'), /flex: [\d.]+ [\d.]+ \d+px/);
  assert.doesNotMatch(css(template, 'fill'), /min-width: min\(/);
});


test('a hugged box that holds a fixed-width child may not pass its parent', () => {
  const template = { content: sec(
    el('wrap', 'root', 'block', { _display: 'flex', _direction: 'column', _width: 'auto', _alignItems: 'center' }),
    el('inner', 'wrap', 'block', { _display: 'flex', _direction: 'column', _width: '860px' }),
    el('t', 'inner', 'text-basic', { _width: '860px' }),
  ) };
  fitIntent(template, { frameWidth: 1280 });
  assert.match(css(template, 'wrap'), /#brxe-wrap \{[^}]*max-width: 100%/);
  // a box with no fixed child under it keeps no clamp
  const plain = { content: sec(
    el('w2', 'root', 'block', { _display: 'flex', _direction: 'column', _width: 'auto' }),
    el('t2', 'w2', 'text-basic', {}),
  ) };
  fitIntent(plain, { frameWidth: 1280 });
  assert.doesNotMatch(css(plain, 'w2'), /max-width: 100%/);
});

test('an element the phone frame drew is not stepped down in the compact range, one it did not draw is', () => {
  const template = { content: sec(
    el('hd', 'root', 'heading', { _typography: { 'font-size': '30px', 'line-height': '40px' }, _padding: { top: '24px', right: '0px', bottom: '24px', left: '48px' } }),
    el('ft', 'root', 'heading', { _typography: { 'font-size': '30px', 'line-height': '40px' }, _padding: { top: '24px', right: '0px', bottom: '24px', left: '48px' } }),
  ) };
  stepOpenBreakpoints(template, { keep: ['mobile_portrait'], drawn: new Set(['hd']) });
  const get = (id) => template.content.find((e) => e.id === id).settings;
  // drawn by the phone frame: no tablet or landscape step, so the phone's own numbers hold
  assert.equal(get('hd')['_typography:tablet_portrait'], undefined);
  assert.equal(get('hd')['_padding:mobile_landscape'], undefined);
  // not drawn: stepped at every breakpoint
  assert.ok(get('ft')['_typography:mobile_landscape']);
  assert.ok(get('ft')['_padding:tablet_portrait']);
});

test('a pinned box wider than the window plus gutters shrinks with its column instead of sliding off the screen', () => {
  const template = { content: [
    el('top', 0, 'section', { _display: 'flex', _direction: 'column', _alignItems: 'center', _width: '100%' }),
    el('host', 'top', 'block', { _width: '1100px', _position: 'relative' }),
    el('rule', 'host', 'block', { _position: 'absolute', _left: '8px', _top: '30px', _width: '1100px', _height: '3px' }),
  ] };
  // frame 2000 wide, the rule drawn at x 450..1550: 450 + 1100 - 1000 = 550 past the centre, +16 gutter = 566
  fitIntent(template, { frameWidth: 2000, coveredUntil: 991, drawn: new Set(['top', 'host', 'rule']), anchors: new Map([['rule', { x: 450, w: 1100 }]]) });
  // it needs 1100 + 32 = 1132 of window to keep its size: under that it takes its column's width (no slide), not only in the compact range
  assert.match(css(template, 'rule'), /@media \(max-width: 1131px\) \{ #brxe-rule \{ max-width: calc\(100% - 8px\)/);
  assert.doesNotMatch(css(template, 'rule'), /\(min-width: 992px\) \{ #brxe-rule \{ left: calc/);
});

test('boxes pinned side by side inside a host scale the host down in steps instead of sliding over each other', () => {
  const template = { content: [
    el('top', 0, 'section', { _display: 'flex', _direction: 'column', _alignItems: 'center', _width: '100%' }),
    el('host', 'top', 'block', { _width: '1000px', _position: 'relative' }),
    el('one', 'host', 'block', { _position: 'absolute', _left: '0px', _top: '0px', _width: '300px', _height: '200px' }),
    el('two', 'host', 'block', { _position: 'absolute', _left: '350px', _top: '0px', _width: '300px', _height: '200px' }),
    el('three', 'host', 'block', { _position: 'absolute', _left: '700px', _top: '0px', _width: '300px', _height: '200px' }),
  ] };
  fitIntent(template, { frameWidth: 1800, coveredUntil: 991, drawn: new Set(['top', 'host', 'one', 'two', 'three']), anchors: new Map([['three', { x: 1200, w: 300 }]]) });
  // the host needs 1000 + 32 = 1032 of window: from 992 the host zooms to what the window holds, never more than that
  assert.match(css(template, 'host'), /@media \(max-width: 1023px\) and \(min-width: 992px\) \{ body #brxe-host \{ zoom: 0\.96; \}/);
  assert.match(css(template, 'host'), /@media \(max-width: 1031px\) and \(min-width: 1024px\) \{ body #brxe-host \{ zoom: 0\.992; \}/);
  // no slide rule on a pinned card, and no host-width guard in the wide range
  assert.doesNotMatch(css(template, 'three'), /50vw/);
  assert.doesNotMatch(css(template, 'three'), /\(max-width: 1799px\) \{ #brxe-three \{ max-width: calc/);
});

test('a host that fills its parent is scaled by the width Figma drew it at', () => {
  const template = { content: [
    el('top', 0, 'section', { _display: 'flex', _direction: 'column', _alignItems: 'center', _width: '100%' }),
    el('host', 'top', 'block', { _width: '100%', _position: 'relative' }),
    el('one', 'host', 'block', { _position: 'absolute', _left: '0px', _top: '0px', _width: '250px', _height: '120px' }),
    el('two', 'host', 'block', { _position: 'absolute', _left: '300px', _top: '0px', _width: '250px', _height: '120px' }),
  ] };
  fitIntent(template, { frameWidth: 1600, coveredUntil: 991, drawn: new Set(['top', 'host', 'one', 'two']), anchors: new Map([['host', { x: 400, w: 800 }]]) });
  // drawn 800 wide: it needs 832 of window, so 992 and up need no scaling at all
  assert.doesNotMatch(css(template, 'host'), /zoom/);
  const wide = { content: structuredClone(template.content) };
  wide.content.forEach((e) => { delete e.settings._cssCustom; });
  fitIntent(wide, { frameWidth: 1600, coveredUntil: 991, drawn: new Set(['top', 'host', 'one', 'two']), anchors: new Map([['host', { x: 300, w: 1100 }]]) });
  assert.match(css(wide, 'host'), /@media \(max-width: 1023px\) and \(min-width: 992px\) \{ body #brxe-host \{ zoom: 0\.872; \}/);
});
