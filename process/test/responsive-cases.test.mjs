import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeResponsive } from '../modules/breakpoints/merge.mjs';
import { fitIntent, stepOpenBreakpoints } from '../modules/breakpoints/intent/index.mjs';
// The one responsive engine: step the open breakpoints, then the shape rules.
const fitEngine = (template, { frameWidth = 1440, coveredUntil = 0, keep = [] } = {}) => { stepOpenBreakpoints(template, { keep }); return fitIntent(template, { frameWidth, coveredUntil, keep }); };
import { holdMobileBand, screensToProve, useMobileOnTablet } from '../modules/breakpoints/phone.mjs';
import { applyAppearance } from '../modules/write-bricks/render/utils/appearance.mjs';

const el = (id, parent, name, settings = {}) => ({ id, parent, name, settings });

test('a tab menu the frame already wraps is not forced onto one line', () => {
  const template = {
    content: [
      el('menu', 0, 'block', { _cssClasses: 'tab-menu', _direction: 'row', _flexWrap: 'wrap', _width: '320px' }),
    ],
  };
  fitEngine(template);
  fitEngine(template);
  const css = template.content[0].settings._cssCustom ?? '';
  assert.equal(/flex-wrap:\s*nowrap/.test(css), false);
});

test('a fixed column wider than the padded content box keeps its Figma width', () => {
  const template = {
    content: [
      el('sec', 0, 'block', { _width: '100%', _padding: { top: '76px', right: '382px', bottom: '76px', left: '382px' } }),
      el('col', 'sec', 'block', { _width: '1200px', _widthMax: 'none' }),
      el('fit', 'sec', 'block', { _width: '1107px', _widthMax: '100%' }),
    ],
  };
  fitEngine(template, { frameWidth: 1905 });
  const by = (id) => template.content.find((e) => e.id === id).settings;
  assert.equal(by('col')._width, '1200px');
  assert.equal(by('col')._widthMax, 'none');
  assert.doesNotMatch(by('col')._cssCustom ?? '', /(?:^|[^-])width: 100%/);
  assert.equal(by('fit')._width, '1107px');
  assert.match(by('fit')._cssCustom, /max-width: 1904px/);
  assert.match(by('fit')._cssCustom, /width: 100%/);
});

test('generate order keeps the spacing steps and does not add a second padding rule', () => {
  const template = {
    content: [
      el('sec', 0, 'section', { _padding: { top: '50px', right: '120px', bottom: '50px', left: '120px' } }),
      el('inner', 'sec', 'block', { _width: '1140px' }),
    ],
  };
  fitEngine(template);
  fitEngine(template);
  const s = template.content.find((e) => e.id === 'sec').settings;
  assert.equal(s._padding.right, '120px');
  assert.equal(s['_padding:tablet_portrait'].right, '80px');
  assert.equal(s['_padding:mobile_portrait'].right, '40px');
  assert.doesNotMatch(s._cssCustom ?? '', /100vw/);
});

test('a pasted phone frame keeps the direction and wrap it drew', () => {
  const base = {
    tree: { id: 'sec', name: 'Section', children: [{ id: 'row', name: 'Row', children: [] }] },
    template: { content: [el('sec', 0, 'section', {}), el('row', 'sec', 'block', { _direction: 'row', _flexWrap: 'nowrap' })] },
    mapping: { sec: { bricksId: 'sec' }, row: { bricksId: 'row' } },
  };
  const phone = {
    key: 'mobile_portrait',
    maxWidth: 478,
    tree: { id: 'msec', name: 'Section', children: [{ id: 'mrow', name: 'Row', children: [] }] },
    template: { content: [el('msec', 0, 'section', {}), el('mrow', 'msec', 'block', { _direction: 'column', _flexWrap: 'wrap' })] },
    mapping: { msec: { bricksId: 'msec' }, mrow: { bricksId: 'mrow' } },
  };
  const row = mergeResponsive({ base, variants: [phone] }).template.content.find((item) => item.id === 'row').settings;
  assert.equal(row._direction, 'row');
  assert.equal(row['_direction:mobile_portrait'], 'column');
  assert.equal(row['_flexWrap:mobile_portrait'], 'wrap');
});

test('desktop tabs and mobile blocks are two versions; accordion and form stay on both', () => {
  const baseTree = {
    id: 'sec', name: 'Section', children: [
      { id: 'acc', name: 'FAQ', children: [{ id: 'q', name: 'Item', children: [{ id: 'qt', name: 'Answer', children: [] }] }] },
      { id: 'tabs', name: 'Tabs', children: [{ id: 'bar', name: 'Bar', children: [] }, { id: 'pane', name: 'Pane', children: [] }] },
      { id: 'form', name: 'Form', children: [] },
    ],
  };
  const mobileTree = {
    id: 'msec', name: 'Section', children: [
      { id: 'macc', name: 'FAQ', children: [{ id: 'mq', name: 'Item', children: [{ id: 'mqt', name: 'Answer', children: [] }] }] },
      { id: 'info', name: 'Info', children: [] },
      { id: 'mform', name: 'Form', children: [] },
    ],
  };
  const answer = { text: 'Câu trả lời đã điền' };
  const fields = [{ type: 'email', label: 'Email', errorMessage: 'Email chưa đúng' }];
  const base = {
    tree: baseTree,
    template: {
      content: [
        el('sec', 0, 'section', {}),
        el('acc', 'sec', 'accordion-nested', {}),
        el('q', 'acc', 'block', {}),
        el('qt', 'q', 'text-basic', answer),
        el('tabs', 'sec', 'tabs-nested', {}),
        el('bar', 'tabs', 'block', { _cssClasses: 'tab-menu' }),
        el('pane', 'tabs', 'block', { _cssClasses: 'tab-pane' }),
        el('form', 'sec', 'form', { fields }),
      ],
    },
    mapping: Object.fromEntries(['sec', 'acc', 'q', 'qt', 'tabs', 'bar', 'pane', 'form'].map((id) => [id, { bricksId: id, element: 'block' }])),
  };
  const mobile = {
    key: 'mobile_portrait',
    maxWidth: 478,
    tree: mobileTree,
    template: {
      content: [
        el('msec', 0, 'section', {}),
        el('macc', 'msec', 'accordion-nested', {}),
        el('mq', 'macc', 'block', {}),
        el('mqt', 'mq', 'text-basic', answer),
        el('info', 'msec', 'block', { text: 'Window OS và Control Panel' }),
        el('mform', 'msec', 'form', { fields }),
      ],
    },
    mapping: {
      msec: { bricksId: 'msec', element: 'section' },
      macc: { bricksId: 'macc', element: 'accordion-nested' },
      mq: { bricksId: 'mq', element: 'block' },
      mqt: { bricksId: 'mqt', element: 'text-basic' },
      info: { bricksId: 'info', element: 'block' },
      mform: { bricksId: 'mform', element: 'form' },
    },
  };
  const merged = mergeResponsive({ base, variants: [mobile] });
  const by = (id) => merged.template.content.find((e) => e.id === id);
  assert.equal(by('qt').settings.text, 'Câu trả lời đã điền');
  assert.equal(by('qt').settings['_display:mobile_portrait'], undefined);
  assert.equal(by('form').settings.fields[0].errorMessage, 'Email chưa đúng');
  assert.equal(by('form').settings['_display:mobile_portrait'], undefined);
  assert.equal(by('tabs').settings['_display:mobile_portrait'], 'none');
  const info = by('info');
  assert.equal(info.settings.text, 'Window OS và Control Panel');
  assert.match(info.settings._cssCustom, /display: none/);
  assert.equal(info.settings['_display:mobile_portrait'], undefined);
});

test('a narrow accordion the wide frame did not pair stays clickable at that width', () => {
  const base = {
    tree: {
      id: 'desk', name: 'Questions', children: [{
        id: 'list', name: 'List', children: [
          { id: 'a', name: 'Row', children: [] },
          { id: 'b', name: 'Row', children: [] },
          { id: 'c', name: 'Row', children: [] },
        ],
      }],
    },
    template: { content: [el('desk', 0, 'section', {}), el('wrap', 'desk', 'block', {}), el('acc', 'wrap', 'accordion-nested', {})] },
    mapping: { desk: { bricksId: 'desk' }, list: { bricksId: 'wrap' }, a: { bricksId: 'acc' } },
  };
  const mobile = {
    key: 'mobile_portrait',
    maxWidth: 478,
    tree: {
      id: 'phone', name: 'Questions', children: [{
        id: 'plist', name: 'Stack', children: [
          { id: 'p1', name: 'Line', children: [] },
          { id: 'p2', name: 'Line', children: [] },
        ],
      }],
    },
    template: { content: [el('phone', 0, 'section', {}), el('pacc', 'phone', 'accordion-nested', {})] },
    mapping: { phone: { bricksId: 'phone' }, plist: { bricksId: 'pacc' } },
  };
  const merged = mergeResponsive({ base, variants: [mobile] });
  const by = (id) => merged.template.content.find((item) => item.id === id);
  assert.equal(by('pacc').name, 'accordion-nested');
  assert.equal(by('pacc').settings['_display:mobile_portrait'], undefined);
  assert.equal(by('wrap').settings['_display:mobile_portrait'], 'none');
});

test('two price tables stay two whole frames and keep the base card', () => {
  const query = { hasLoop: true, query: { objectType: 'vnxsp_pkg__studio-plan' } };
  const base = {
    tree: { id: 'desk', name: 'Plans', children: [{ id: 'card', name: 'Card', children: [] }] },
    template: { content: [el('desk', 0, 'tabs-nested', {}), el('card', 'desk', 'block', { ...query, text: '{vnx_sp_name}' })] },
    mapping: { desk: { bricksId: 'desk' }, card: { bricksId: 'card' } },
  };
  const mobile = {
    key: 'mobile_portrait',
    maxWidth: 478,
    tree: { id: 'mob', name: 'Plans', children: [{ id: 'mcard', name: 'Card', children: [] }] },
    template: { content: [el('mob', 0, 'tabs-nested', {}), el('mcard', 'mob', 'block', { ...query, text: '{vnx_sp_name}', _direction: 'column' })] },
    mapping: { mob: { bricksId: 'mob' }, mcard: { bricksId: 'mcard' } },
  };
  const merged = mergeResponsive({ base, variants: [mobile] });
  const by = (id) => merged.template.content.find((e) => e.id === id);
  assert.equal(by('card').settings.text, '{vnx_sp_name}');
  assert.equal(by('card').settings._direction, undefined);
  assert.equal(by('desk').settings['_display:mobile_portrait'], 'none');
  assert.equal(by('mcard').settings.text, '{vnx_sp_name}');
  assert.equal(by('mcard').settings._direction, 'column');
  assert.match(by('mob').settings._cssCustom ?? '', /display: none/);
});

test('a tab frame and a plain mobile frame stay two whole frames', () => {
  const base = {
    tree: { id: 'desk', name: 'OS', children: [{ id: 'title', name: 'Title', children: [] }] },
    template: { content: [el('desk', 0, 'tabs-nested', {}), el('title', 'desk', 'text-basic', { text: 'HỆ ĐIỀU HÀNH' })] },
    mapping: { desk: { bricksId: 'desk' }, title: { bricksId: 'title' } },
  };
  const mobile = {
    key: 'mobile_portrait',
    maxWidth: 478,
    tree: { id: 'mob', name: 'OS', children: [{ id: 'mtitle', name: 'Title', children: [] }, { id: 'block', name: 'WINDOW OS', children: [] }] },
    template: {
      content: [
        el('mob', 0, 'section', { _padding: { top: '32px', right: '16px', bottom: '32px', left: '16px' } }),
        el('mtitle', 'mob', 'text-basic', { text: 'HỆ ĐIỀU HÀNH', _typography: { 'font-size': '24px' } }),
        el('block', 'mob', 'block', {}),
      ],
    },
    mapping: { mob: { bricksId: 'mob' }, mtitle: { bricksId: 'mtitle' }, block: { bricksId: 'block' } },
  };
  const merged = mergeResponsive({ base, variants: [mobile] });
  const by = (id) => merged.template.content.find((e) => e.id === id);
  assert.equal(by('desk').settings['_display:mobile_portrait'], 'none');
  assert.doesNotMatch(by('desk').settings._cssCustom ?? '', /display: contents/);
  assert.equal(by('mob').parent, 0);
  assert.equal(by('mtitle').parent, 'mob');
  assert.equal(by('mtitle').settings.text, 'HỆ ĐIỀU HÀNH');
  assert.match(by('mob').settings._cssCustom ?? '', /display: none/);
});

test('a missing tablet uses the mobile frame, and a pasted tablet frame stays', () => {
  const open = {
    content: [
      el('booth', 0, 'block', { _display: 'flex', '_display:mobile_portrait': 'none' }),
      el('lane', 0, 'block', {
        _direction: 'column',
        '_direction:mobile_portrait': 'column',
        '_width:mobile_portrait': '280px',
        '_typography:mobile_portrait': { 'font-size': '18px' },
        '_width:tablet_portrait': '100%',
        _cssCustom: '@media (max-width: 767px) { #brxe-lane { gap: 12px; } } @media (min-width: 768px) { body #brxe-lane { display: none; } }',
      }),
    ],
  };
  useMobileOnTablet(open, { keep: ['mobile_portrait'] });
  const lane = open.content.find((e) => e.id === 'lane').settings;
  const booth = open.content.find((e) => e.id === 'booth').settings;
  assert.equal(lane['_direction:tablet_portrait'], 'column');
  assert.equal(lane['_width:tablet_portrait'], '280px');
  assert.equal(lane['_typography:tablet_portrait']['font-size'], '18px');
  assert.equal(booth['_display:tablet_portrait'], 'none');
  assert.match(lane._cssCustom, /max-width: 991px/);
  assert.match(lane._cssCustom, /min-width: 992px/);
  assert.doesNotMatch(lane._cssCustom, /767px|768px/);
  const pasted = { content: [el('lane', 0, 'block', { '_direction:mobile_portrait': 'column', '_direction:tablet_portrait': 'row' })] };
  useMobileOnTablet(pasted, { keep: ['mobile_portrait', 'tablet_portrait'] });
  assert.equal(pasted.content[0].settings['_direction:tablet_portrait'], 'row');
});

test('a pasted phone keeps the base type; the landscape step does not shrink it', () => {
  const template = { content: [el('h', 0, 'heading', { _typography: { 'font-size': '24px', 'line-height': '36px', 'white-space': 'nowrap' } })] };
  fitEngine(template, { keep: ['mobile_portrait'] });
  const stepped = template.content[0].settings['_typography:mobile_landscape'];
  assert.equal(stepped['font-size'], '18px');
  assert.equal(stepped['white-space'], 'normal');
  holdMobileBand(template, { keep: ['mobile_portrait'] });
  useMobileOnTablet(template, { keep: ['mobile_portrait'] });
  const s = template.content[0].settings;
  assert.equal(s['_typography:mobile_portrait']['font-size'], '24px');
  assert.equal(s['_typography:mobile_portrait']['white-space'], 'nowrap');
  assert.equal(s['_typography:mobile_landscape']['font-size'], '24px');
  assert.equal(s['_typography:mobile_landscape']['white-space'], 'nowrap');
  assert.equal(s['_typography:tablet_portrait']['font-size'], '24px');
  assert.equal(s['_typography:tablet_portrait']['white-space'], 'nowrap');
});

test('a pasted phone keeps the width it drew when the tablet step stretches the element', () => {
  const template = { content: [el('pag', 0, 'slider-nested', { _width: 'auto', '_width:tablet_portrait': '100%', '_width:mobile_landscape': '100%' })] };
  holdMobileBand(template, { keep: ['mobile_portrait'] });
  useMobileOnTablet(template, { keep: ['mobile_portrait'] });
  const s = template.content[0].settings;
  assert.equal(s['_width:mobile_portrait'], 'auto');
  assert.equal(s['_width:mobile_landscape'], 'auto');
  assert.equal(s['_width:tablet_portrait'], 'auto');
});

test('a pasted phone keeps its slider count through the open band', () => {
  const template = { content: [el('slide', 0, 'slider-nested', { perPage: 3 })] };
  fitEngine(template, { keep: ['mobile_portrait'] });
  assert.equal(template.content[0].settings['perPage:mobile_portrait'], 3);
  assert.equal(template.content[0].settings['perPage:tablet_portrait'], 2);
  holdMobileBand(template, { keep: ['mobile_portrait'] });
  useMobileOnTablet(template, { keep: ['mobile_portrait'] });
  assert.equal(template.content[0].settings['perPage:mobile_landscape'], 3);
  assert.equal(template.content[0].settings['perPage:tablet_portrait'], 3);
  const drawn = { content: [el('one', 0, 'slider-nested', { perPage: 3, 'perPage:mobile_portrait': 1 })] };
  fitEngine(drawn, { keep: ['mobile_portrait'] });
  assert.equal(drawn.content[0].settings['perPage:mobile_portrait'], 1);
});

test('a clipped frame hides overflow the way Figma clips it', () => {
  const frame = {
    clip: true,
    box: { x: 0, y: 0, w: 1905, h: 400 },
    layout: { padding: { top: 76, right: 382, bottom: 76, left: 382 } },
    children: [{ box: { x: 352.5, y: 76, w: 1200, h: 100 } }],
  };
  const kept = {};
  applyAppearance({ node: frame, s: kept, css: {}, warn() {} });
  assert.equal(kept._overflow, 'hidden');
  const open = {};
  applyAppearance({ node: { ...frame, clip: false }, s: open, css: {}, warn() {} });
  assert.equal(open._overflow, undefined);
  const outside = { ...frame, children: [{ box: { x: -20, y: 0, w: 100, h: 40 } }] };
  const cut = {};
  applyAppearance({ node: outside, s: cut, css: {}, warn() {} });
  assert.equal(cut._overflow, 'hidden');
  const inset = { ...frame, children: [{ box: { x: 400, y: 76, w: 1100, h: 100 } }] };
  const normal = {};
  applyAppearance({ node: inset, s: normal, css: {}, warn() {} });
  assert.equal(normal._overflow, 'hidden');
  const sticker = {
    clip: true,
    box: { x: 0, y: 0, w: 562, h: 264, absX: 100, absY: 200 },
    layout: { padding: { top: 24, right: 24, bottom: 24, left: 24 } },
    children: [
      { box: { x: 0, y: 0, w: 562, h: 264, absX: 100, absY: 200 } },
      { box: { x: 0, y: 0, w: 562, h: 263, absX: 100, absY: 201 }, children: [{ box: { x: 352, y: 181, w: 210, h: 153, absX: 452, absY: 382 } }] },
    ],
  };
  const cutSticker = {};
  applyAppearance({ node: sticker, s: cutSticker, css: {}, warn() {} });
  assert.equal(cutSticker._overflow, 'hidden');
});
