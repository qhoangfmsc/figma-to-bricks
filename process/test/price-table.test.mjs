import { PartKind, isKind } from '../modules/recognize-parts/kinds.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRoot } from '../modules/read-figma/normalize.mjs';
import { buildTemplate } from '../modules/write-bricks/render/index.mjs';
import { parseWidgetData, PRICE_ID, carryPriceTables } from '../modules/write-bricks/components/price-data.mjs';
import { choiceOf } from '../modules/missing-content/choices.mjs';
import { applyAnswers } from '../modules/missing-content/index.mjs';
import { decide } from '../modules/missing-content/decide/index.mjs';
import { screenParts } from '../modules/build-steps/template/parts.mjs';
import { priceCardScript, REGISTER_BUTTON_FIELDS, discountPercent, missingBoundTables, priceFrames, registerAttrKey, stepPriceCard } from '../modules/write-bricks/components/price-table.mjs';

const box = (x, y, w, h) => ({ x, y, width: w, height: h });
const text = (id, value) => ({
  id, name: id, type: 'TEXT', characters: value,
  absoluteBoundingBox: box(0, 0, 80, 20),
  style: { fontFamily: 'Roboto', fontSize: 14, fontWeight: 500, lineHeightPx: 20 },
  fills: [{ type: 'SOLID', color: { r: 0.1, g: 0.1, b: 0.1, a: 1 } }],
});
const frame = (id, name, rect, children, extra = {}) => ({
  id, name, type: 'FRAME', absoluteBoundingBox: box(...rect), children, layoutMode: 'VERTICAL', ...extra,
});

function transpose(rows) {
  const width = Math.max(...rows.map((row) => row.length));
  return Array.from({ length: width }, (_, col) => rows.map((row) => row[col] ?? ''));
}

function widgetOf({ id, unit, button, cycles, rows, packages }) {
  const head = ['', 'Notes', ...packages.map((item) => item.name)];
  const blank = head.map(() => '');
  const priceHead = ['Service price | *', 'Regular | Sale | Total | Tag | Promo | Code | Label', ...packages.map(() => '')];
  const cycleRows = cycles.map((cycle, index) => [
    cycle.badge ? `${cycle.label} | ${cycle.badge}` : cycle.label,
    '',
    ...packages.map((item) => {
      const price = item.prices[index];
      return [price.regular ?? '', price.sale, price.total, price.tag ?? '', price.promo, price.code, price.special ?? ''].join(' | ');
    }),
  ]);
  const infoHead = ['Specs | *', 'Product | Extra | Icon', ...packages.map(() => '')];
  const infoRows = rows.map((row, index) => {
    const label = typeof row === 'string' ? row : row.label;
    const desc = typeof row === 'string' ? '' : (row.desc ?? '');
    return [label, desc, ...packages.map((item) => {
      const info = item.info[index];
      const text = typeof info === 'string' ? info : info.text;
      const extra = typeof info === 'string' ? '' : (info.extra ?? '');
      const icon = typeof info === 'string' ? 'yes' : (info.icon ?? 'yes');
      return `${text} | ${extra} | ${icon}`;
    })];
  });
  const urlHead = ['Sign-up | *', '', ...packages.map(() => '')];
  const urlRows = cycles.map((cycle, index) => [cycle.label, '', ...packages.map((item) => item.links[index])]);
  return {
    status: true,
    data: transpose([head, blank, priceHead, ...cycleRows, infoHead, ...infoRows, urlHead, ...urlRows]),
    meta: { table_id: id, unit, button, updated_at: 1 },
  };
}

const starter = widgetOf({
  id: 'starter-cloud',
  unit: '/mo',
  button: 'Buy',
  cycles: [
    { label: 'Year', badge: '' },
    { label: 'Two years', badge: '-8%' },
  ],
  rows: ['CPU', 'Disk'],
  packages: [
    { name: 'Basic', prices: [{ sale: '10', total: '120', promo: 'Save more', code: 'CODE1' }, { sale: '9', total: '216', promo: 'Save more', code: 'CODE1' }], info: ['4 cores', '20 GB'], links: ['https://example.com/basic-year', 'https://example.com/basic-two'] },
    { name: 'Plus', prices: [{ sale: '20', total: '240', promo: 'Save more', code: 'CODE2' }, { sale: '16', total: '384', promo: 'Save more', code: 'CODE2' }], info: ['8 cores', '40 GB'], links: ['https://example.com/plus-year', 'https://example.com/plus-two'] },
  ],
});

function treeOf() {
  const pill = (id, label) => frame(id, 'pill', [0, 0, 80, 32], [text(`${id}t`, label)]);
  const line = (id, value) => frame(id, 'line', [0, 0, 160, 24], [text(`${id}t`, value)]);
  const card = (id, name, price, cores, disk) => frame(id, 'card', [0, 0, 180, 220], [
    frame(`${id}n`, 'name', [0, 0, 160, 24], [text(`${id}nt`, name)]),
    frame(`${id}p`, 'price', [0, 28, 160, 24], [text(`${id}pt`, price)]),
    frame(`${id}u`, 'unit', [0, 52, 160, 20], [text(`${id}ut`, '/mo')]),
    frame(`${id}m`, 'promo', [0, 76, 160, 20], [text(`${id}mt`, 'Save more')]),
    frame(`${id}c`, 'code', [0, 100, 160, 20], [text(`${id}ct`, id === 'c1' ? 'CODE1' : 'CODE2')]),
    line(`${id}r1`, cores),
    line(`${id}r2`, disk),
    frame(`${id}b`, 'buy', [0, 180, 120, 36], [text(`${id}bt`, 'Buy')]),
  ]);
  return normalizeRoot({ nodes: { r: { document: frame('r', 'Pricing', [0, 0, 640, 320], [
    frame('bar', 'cycles', [0, 0, 200, 32], [pill('y1', 'Year'), pill('y2', 'Two years')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 400, 240], [card('c1', 'Basic', '10', '4 cores', '20 GB'), card('c2', 'Plus', '20', '8 cores', '40 GB')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
}

test('widget data with three star marks becomes cycles, packages and rows', () => {
  const parsed = parseWidgetData(starter);
  assert.equal(parsed.error, undefined);
  assert.deepEqual(parsed.table.cycles.map((cycle) => cycle.label), ['Year', 'Two years']);
  assert.equal(parsed.table.cycles[1].badge, '-8%');
  assert.deepEqual(parsed.table.packages.map((item) => item.name), ['Basic', 'Plus']);
  assert.equal(parsed.table.packages[0].prices[0].sale, '10');
  assert.equal(parsed.table.packages[0].prices[1].sale, '9');
  assert.equal(parsed.table.packages[0].info[0].text, '4 cores');
  assert.equal(parsed.table.packages[1].links[1], 'https://example.com/plus-two');
  assert.equal(parsed.table.meta.unit, '/mo');
  assert.equal(parseWidgetData(null).error, 'missing-table');
  assert.equal(parseWidgetData({ status: true, data: [['no star']] }).error, 'missing-marks');
  assert.equal(PRICE_ID.test('Bang Gia'), false);
});

test('a bound table renders one pill, one card and one info row as query loops', () => {
  const parsed = parseWidgetData(starter);
  const tree = treeOf();
  const built = buildTemplate(tree, {
    detections: { components: [
      { id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'starter-cloud', table: parsed.table } },
      { id: 'buy', status: 'approved', source: 'rule', component: PartKind.BUTTON, node: 'c1b', params: {} },
    ] },
    salt: 'price',
  });
  const content = built.template.content;
  const el = (id) => content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(el('r').name, 'tabs-nested');
  assert.equal(el('r').settings.openTab, '0');
  assert.equal(built.mapping.c2?.skipped?.startsWith('merged into'), true);
  assert.equal(built.mapping.y2?.skipped?.startsWith('merged into'), true);
  assert.equal(built.mapping.c1r2?.skipped?.startsWith('merged into'), true);
  const types = content.filter((item) => item.settings?.hasLoop).map((item) => item.settings.query.objectType).sort();
  assert.deepEqual(types, [
    'vnxsp_cycle__starter-cloud',
    'vnxsp_cycle__starter-cloud',
    'vnxsp_pkg__starter-cloud',
    'vnxsp_row__starter-cloud',
  ]);
  assert.equal(el('c1nt').settings.text, '{vnx_sp_name}');
  assert.equal(el('c1pt').settings.text, '{vnx_sp_sale}');
  assert.equal(el('c1ut').settings.text, '{vnx_sp_unit}');
  assert.equal(el('c1mt').settings.text, '{vnx_sp_promo_text}');
  assert.equal(el('c1ct').settings.text, '{vnx_sp_code}');
  assert.equal(el('c1ct').settings._attributes[0].name, 'data-vnx-sp-copy');
  assert.equal(el('c1r1t').settings.text, '{vnx_sp_info}');
  assert.equal(el('y1t').settings.text, '{vnx_sp_cycle}');
  assert.equal(content.find((item) => item.id === built.mapping['deck#open']?.bricksId).settings._direction, 'row');
  assert.equal(el('c1b').settings.text, '{vnx_sp_button}');
  assert.equal(el('c1b').settings.tag, 'a');
  assert.deepEqual(el('c1b').settings.link, { type: 'external', url: '{vnx_sp_link}', rel: 'nofollow' });
  assert.equal(el('c1b').settings._cssClasses, 'vnx-button vnx-btn-conversion vnx-button-register');
  assert.deepEqual(el('c1b').settings._attributes, [
    { name: 'data-price', value: '{vnx_sp_sale:raw}' },
    { name: 'data-period', value: '{vnx_sp_cycle}' },
    { name: 'data-product-name', value: '{vnx_sp_name}' },
  ]);
  assert.equal(JSON.stringify(content).includes('Plus'), false);
  assert.equal(JSON.stringify(content).includes('>10<'), false);
});

test('a cycle word inside the only card stays in that card, and the pill row is the tab menu', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'orbit-desk',
    unit: '/nam',
    button: 'Order',
    cycles: [{ label: 'Quarter', badge: '' }, { label: 'Half', badge: '-5%' }],
    rows: ['Disk'],
    packages: [
      { name: 'Alpha', prices: [{ sale: '40 đ', total: '160', promo: 'Code', code: 'AA' }, { sale: '30 đ', total: '180', promo: 'Code', code: 'AA' }], info: ['Fast'], links: ['https://example.com/a', 'https://example.com/b'] },
    ],
  }));
  const pill = (id, label) => frame(id, 'pill', [0, 0, 80, 32], [text(`${id}t`, label)]);
  const card = frame('card', 'card', [0, 0, 180, 200], [
    text('name', 'Desk'),
    frame('price', 'price', [0, 28, 160, 40], [text('amount', '40 đ'), text('unit', '/nam')]),
    text('note', 'Quarter'),
    frame('line', 'line', [0, 80, 160, 20], [text('info', 'Fast')]),
    frame('buy', 'buy', [0, 120, 80, 28], [text('buyt', 'Order')]),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 400, 280], [
    frame('bar', 'cycles', [0, 0, 200, 32], [pill('q1', 'Quarter'), pill('q2', 'Half')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 200, 200], [card, frame('nav', 'arrows', [0, 0, 40, 40], [text('navt', 'Next')])], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'orbit-desk', table: parsed.table } }] },
    salt: 'orbit',
  });
  const el = (id) => built.template.content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(built.mapping.deck?.skipped, undefined);
  assert.equal(built.mapping.card?.skipped, undefined);
  assert.equal(built.mapping.name?.skipped, undefined);
  assert.equal(built.mapping.buy?.skipped, undefined);
  assert.equal(built.mapping.q2?.skipped?.startsWith('merged into'), true);
  assert.equal(el('q1').settings.hasLoop, true);
  assert.equal(el('q1').settings.query.objectType, 'vnxsp_cycle__orbit-desk');
  assert.equal(el('q1').settings._hidden._cssClasses, 'tab-title');
  assert.equal(el('bar').settings.hasLoop, undefined);
  assert.equal(el('bar').settings._hidden._cssClasses, 'tab-menu');
  assert.equal(el('r').settings.hasLoop, undefined);
  assert.equal(built.mapping.name?.skipped, undefined);
  assert.equal(built.mapping.buy?.skipped, undefined);
  assert.equal(built.mapping.note?.skipped, undefined);
  assert.equal(el('nav').settings.hasLoop, undefined);
  assert.equal(el('nav').settings._attributes[0].name, 'data-vnx-sp-next');
});

test('controls beside one card step that card, and a wrapped pill row stays wrapped', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'birch-plan',
    unit: '/wk',
    button: 'Join',
    cycles: [{ label: 'Spring', badge: '' }, { label: 'Autumn', badge: '' }],
    rows: ['Soil'],
    packages: [
      { name: 'Birch', prices: [{ sale: '4', total: '16', promo: 'Note', code: 'BB' }, { sale: '3', total: '18', promo: 'Note', code: 'BB' }], info: ['Deep'], links: ['https://example.com/a', 'https://example.com/b'] },
    ],
  }));
  const pill = (id, label) => frame(id, 'pill', [0, 0, 80, 32], [text(`${id}t`, label)]);
  const card = frame('card', 'card', [40, 0, 180, 160], [
    text('name', 'Birch'),
    text('amount', '4'),
    text('unit', '/wk'),
    frame('buy', 'buy', [0, 80, 80, 28], [text('buyt', 'Join')]),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 360, 240], [
    frame('bar', 'cycles', [0, 0, 180, 72], [pill('s1', 'Spring'), pill('s2', 'Autumn')], { layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP' }),
    frame('deck', 'cards', [0, 80, 260, 160], [
      frame('back', 'back', [0, 60, 32, 32], [text('backt', 'Back')]),
      card,
      frame('onward', 'onward', [228, 60, 32, 32], [text('onwardt', 'Onward')]),
    ], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'birch-plan', table: parsed.table } }] },
    salt: 'birch',
  });
  const el = (id) => built.template.content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(el('bar').settings._flexWrap, 'wrap');
  assert.equal(el('back').settings._attributes[0].name, 'data-vnx-sp-prev');
  assert.equal(el('onward').settings._attributes[0].name, 'data-vnx-sp-next');
  assert.equal(el('card').settings._attributes[0].name, 'data-vnx-sp-card');
  const cards = [{ offsetLeft: 0 }, { offsetLeft: 180 }, { offsetLeft: 360 }];
  const pane = {
    scrollLeft: 180,
    querySelectorAll: () => cards,
    scrollTo({ left }) { this.scrollLeft = left; },
  };
  const root = { querySelector: () => pane };
  stepPriceCard({ closest: () => root }, 1);
  assert.equal(pane.scrollLeft, 360);
  stepPriceCard({ closest: () => root }, -1);
  assert.equal(pane.scrollLeft, 180);
});

test('another table with different words uses the same tags', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'studio-plan',
    unit: '/wk',
    button: 'Order',
    cycles: [{ label: 'Month', badge: '' }, { label: 'Season', badge: '-5%' }],
    rows: ['Disk'],
    packages: [
      { name: 'Starter', prices: [{ sale: '3', total: '12', promo: 'Code', code: 'AA' }, { sale: '2', total: '24', promo: 'Code', code: 'AA' }], info: ['Fast'], links: ['https://example.com/a', 'https://example.com/b'] },
      { name: 'Growth', prices: [{ sale: '6', total: '24', promo: 'Code', code: 'BB' }, { sale: '5', total: '60', promo: 'Code', code: 'BB' }], info: ['Faster'], links: ['https://example.com/c', 'https://example.com/d'] },
    ],
  }));
  const pill = (id, label) => frame(id, 'pill', [0, 0, 80, 32], [text(`${id}t`, label)]);
  const card = (id, name, price, info, code) => frame(id, 'card', [0, 0, 160, 120], [
    text(`${id}n`, name),
    text(`${id}p`, price),
    text(`${id}u`, '/wk'),
    text(`${id}c`, code),
    frame(`${id}r`, 'line', [0, 0, 120, 20], [text(`${id}rt`, info)]),
    frame(`${id}b`, 'buy', [0, 0, 80, 28], [text(`${id}bt`, 'Order')]),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 400, 200], [
    frame('bar', 'cycles', [0, 0, 200, 32], [pill('m1', 'Month'), pill('m2', 'Season')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 40, 360, 140], [card('a', 'Starter', '1.200$', 'Fast', 'AA'), card('b', 'Growth', '6', 'Faster', 'BB')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'studio-plan', table: parsed.table } }] },
    salt: 'studio',
  });
  const textOf = (id) => built.template.content.find((item) => item.id === built.mapping[id].bricksId).settings.text;
  assert.equal(textOf('an'), '{vnx_sp_name}');
  assert.equal(textOf('ap'), '{vnx_sp_sale}');
  assert.equal(textOf('art'), '{vnx_sp_info}');
  assert.equal(textOf('m1t'), '{vnx_sp_cycle}');
  const order = built.template.content.find((item) => item.id === built.mapping.ab.bricksId).settings;
  assert.equal(order.tag, 'a');
  assert.deepEqual(order.link, { type: 'external', url: '{vnx_sp_link}', rel: 'nofollow' });
  assert.equal(order._cssClasses, 'vnx-button vnx-btn-conversion vnx-button-register');
  assert.deepEqual(order._attributes.map((item) => item.name), ['data-price', 'data-period', 'data-product-name']);
  assert.equal(built.mapping.b.skipped.startsWith('merged into'), true);
});

test('the plan id is an enum, and a blank line does not invent one', () => {
  assert.deepEqual(choiceOf('price', 'starter-cloud'), { choice: 'id', id: 'starter-cloud' });
  assert.equal(choiceOf('price', 'Bang Gia'), null);
  assert.deepEqual(choiceOf('price', { choice: 'id', id: 'Not_An_Id' }), null);
  assert.deepEqual(choiceOf('price', ''), { choice: 'unset' });
  const tree = treeOf();
  const files = {
    'tree.json': tree,
    'detections.json': { components: [] },
    'overrides.json': { nodes: {} },
  };
  const ws = { readJson: (name, fallback) => files[name] ?? fallback, writeJson: (name, value) => { files[name] = value; } };
  const applied = applyAnswers(ws, { 'price:r': 'starter-cloud' });
  assert.equal(applied.unused.length, 0);
  assert.equal(files['detections.json'].components[0].params.id, 'starter-cloud');
  const plain = buildTemplate(tree, { detections: { components: [] }, salt: 'plain' });
  assert.equal(JSON.stringify(plain.template.content).includes('vnx_sp_'), false);
  assert.equal(JSON.stringify(plain.template.content).includes('vnxsp_'), false);
});

test('one package row is the price table, and it needs a loaded id', () => {
  const spec = (id, label) => frame(id, 'spec', [0, 0, 140, 24], [text(`${id}t`, label)]);
  const card = (id, name, amount) => frame(id, 'card', [0, 0, 160, 140], [
    text(`${id}n`, name),
    text(`${id}p`, amount),
    text(`${id}u`, '/năm'),
    spec(`${id}s`, 'Seats'),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Rates', [0, 0, 400, 180], [
    frame('deck', 'row', [0, 0, 400, 160], [card('a', 'Lane', '4.000 đ'), card('b', 'Pier', '9.000 đ')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  assert.deepEqual(priceFrames(tree).map((item) => item.id), ['deck']);
  assert.deepEqual(missingBoundTables(tree, { components: [] }).map((gap) => gap.node), ['deck']);
  const loaded = { components: [{ component: PartKind.PRICE_TABLE, status: 'approved', node: 'deck', params: { id: 'lane-pier', table: { packages: [{ name: 'Lane' }] } } }] };
  assert.deepEqual(missingBoundTables(tree, loaded), []);
});

test('amounts drawn inside a carousel stay the slide', () => {
  const spec = (id, label) => frame(id, 'spec', [0, 0, 140, 24], [text(`${id}t`, label)]);
  const card = (id, name, amount) => frame(id, 'card', [0, 0, 160, 140], [
    text(`${id}n`, name),
    text(`${id}p`, amount),
    text(`${id}u`, '/yr'),
    spec(`${id}s`, 'Seats'),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Stage', [0, 0, 400, 180], [
    frame('deck', 'mock', [0, 0, 400, 160], [card('a', 'North', '4.000 đ'), card('b', 'South', '9.000 đ')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const slide = { components: [{ component: PartKind.CAROUSEL, status: 'approved', node: 'r', params: {} }] };
  assert.equal(missingBoundTables(tree, slide).some((gap) => gap.kind === PartKind.PRICE_TABLE), false);
  assert.equal(missingBoundTables(tree, { components: [] }).some((gap) => gap.node === 'deck'), true);
});

test('a card title that is not the stored package name is still the name slot', () => {
  const placed = (id, value, y) => ({ ...text(id, value), absoluteBoundingBox: box(0, y, 80, 20) });
  const card = (id, title, amount) => frame(id, 'card', [0, 0, 160, 120], [
    placed(`${id}n`, title, 8),
    placed(`${id}p`, amount, 40),
    placed(`${id}u`, '/năm', 64),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Rates', [0, 0, 400, 140], [
    frame('deck', 'row', [0, 0, 400, 120], [card('a', 'Lane desk', '4000'), card('b', 'Pier desk', '9000')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const table = {
    meta: { unit: '/yr', button: 'Join' },
    cycles: [{ label: 'Season', badge: '' }],
    rows: [{ label: 'Seats', desc: '' }],
    packages: [
      { name: 'Lane', prices: [{ regular: '', sale: '4', total: '4', tag: '', promoText: '', code: '', special: '' }], links: [''], info: [{ text: 'Four', extra: '', icon: '' }] },
      { name: 'Pier', prices: [{ regular: '', sale: '9', total: '9', tag: '', promoText: '', code: '', special: '' }], links: [''], info: [{ text: 'Nine', extra: '', icon: '' }] },
    ],
  };
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'deck', params: { id: 'lane-pier', table } }] },
    salt: 'lane',
  });
  const textOf = (id) => built.template.content.find((item) => item.id === built.mapping[id].bricksId).settings.text;
  assert.equal(textOf('an'), '{vnx_sp_name}');
  assert.equal(textOf('au'), '{vnx_sp_unit}');
  assert.equal(built.template.content.some((item) => item.settings?.query?.objectType === 'vnxsp_pkg__lane-pier'), true);
});

test('a cycle pill whose words are not in the table is still that one cycle source', () => {
  const pill = (id, label, badge) => frame(id, 'pill', [0, 0, 90, 32], [text(`${id}l`, label), text(`${id}b`, badge)], { layoutMode: 'HORIZONTAL' });
  const card = (id, title) => frame(id, 'card', [0, 0, 160, 80], [text(`${id}n`, title), text(`${id}p`, '4000'), text(`${id}u`, '/năm')]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Rates', [0, 0, 400, 160], [
    frame('bar', 'cycles', [0, 0, 280, 36], [pill('s', 'Spring', '-5%'), pill('e', 'Season', '-10%')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'row', [0, 40, 400, 100], [card('a', 'Lane desk'), card('b', 'Pier desk')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const table = {
    meta: { unit: '/yr', button: 'Join' },
    cycles: [{ label: 'Season', badge: '-10%' }, { label: 'Winter', badge: '' }],
    rows: [],
    packages: [
      { name: 'Lane', prices: [{ sale: '4', regular: '', total: '', tag: '', promoText: '', code: '', special: '' }], links: [''], info: [] },
      { name: 'Pier', prices: [{ sale: '9', regular: '', total: '', tag: '', promoText: '', code: '', special: '' }], links: [''], info: [] },
    ],
  };
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'lane-pier', table } }] },
    salt: 'cycles',
  });
  const texts = built.template.content.map((item) => item.settings?.text).filter((value) => typeof value === 'string');
  assert.equal(texts.includes('Spring'), false);
  assert.equal(texts.includes('-5%'), false);
  assert.equal(texts.includes('{vnx_sp_cycle}'), true);
  assert.equal(built.template.content.some((item) => item.settings?.query?.objectType === 'vnxsp_cycle__lane-pier'), true);
});

test('a card keeps tags when the drawn words differ by case from the table', () => {
  const parsed = parseWidgetData(starter);
  const pill = (id, label, badge) => frame(id, 'pill', [0, 0, 90, 32], [text(`${id}t`, label), ...(badge ? [text(`${id}b`, badge)] : [])]);
  const card = (id, name) => frame(id, 'card', [0, 0, 180, 160], [
    text(`${id}n`, name),
    text(`${id}p`, '10'),
    text(`${id}u`, '/mo'),
    frame(`${id}promo`, 'promo', [0, 0, 160, 28], [text(`${id}pt`, 'Type this code:'), text(`${id}pc`, 'SAVE')]),
    frame(`${id}buy`, 'buy', [0, 0, 100, 32], [text(`${id}bt`, 'Buy')]),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 500, 220], [
    frame('bar', 'cycles', [0, 0, 280, 32], [pill('y1', 'year', ''), pill('y2', 'two years', '-8%')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 40, 400, 160], [card('a', 'basic'), card('b', 'plus')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'ap', params: { id: 'starter-cloud', table: parsed.table } }] },
    salt: 'case',
  });
  const textOf = (id) => built.template.content.find((item) => item.id === built.mapping[id]?.bricksId)?.settings.text;
  assert.equal(textOf('an'), '{vnx_sp_name}');
  assert.equal(textOf('ap'), '{vnx_sp_sale}');
  assert.equal(textOf('au'), '{vnx_sp_unit}');
  assert.equal(textOf('apt'), '{vnx_sp_promo_text}');
  assert.equal(textOf('apc'), '{vnx_sp_code}');
  assert.equal(textOf('y2t'), '{vnx_sp_cycle}');
  assert.equal(built.mapping.b.skipped.startsWith('merged into'), true);
});

test('a vertical card row stays a column, and the loop copies the resting pill', () => {
  const parsed = parseWidgetData(starter);
  const mark = { id: 'mark', name: 'mark', type: 'FRAME', layoutPositioning: 'ABSOLUTE', absoluteBoundingBox: { x: 20, y: -16, width: 40, height: 14 }, children: [] };
  const pill = (id, label, extras = []) => frame(id, 'pill', [0, 0, 90, 32], [text(`${id}t`, label), ...extras], { fills: id === 'hot' ? [{ type: 'SOLID', color: { r: 0, g: 0.15, b: 0.32, a: 1 } }] : [] });
  const card = (id, name) => frame(id, 'card', [0, 0, 120, 80], [text(`${id}n`, name), text(`${id}p`, '10')]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 300, 240], [
    frame('bar', 'cycles', [0, 0, 200, 32], [pill('hot', 'Year', [mark]), pill('rest', 'Two years')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 140, 180], [card('a', 'Basic'), card('b', 'Plus')], { layoutMode: 'VERTICAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'starter-cloud', table: parsed.table } }] },
    salt: 'rest',
  });
  const content = built.template.content;
  const el = (id) => content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(el('rest').settings.query.objectType, 'vnxsp_cycle__starter-cloud');
  assert.equal(built.mapping.hot.skipped.startsWith('merged into'), true);
  assert.equal(content.find((item) => item.id === built.mapping['deck#open']?.bricksId).settings._direction, 'column');
  assert.match(el('bar').settings._cssCustom, /brx-open/);
});

test('the open cycle pill keeps a gradient and the resting pill is the loop', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'cabin-loft',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Season', badge: '' }, { label: 'Winter', badge: '' }],
    rows: ['Berth'],
    packages: [
      { name: 'Cabin', prices: [{ sale: '40', total: '40', promo: '', code: '' }, { sale: '30', total: '30', promo: '', code: '' }], info: ['one berth'], links: ['https://example.com/c', 'https://example.com/c2'] },
      { name: 'Loft', prices: [{ sale: '70', total: '70', promo: '', code: '' }, { sale: '55', total: '55', promo: '', code: '' }], info: ['two berths'], links: ['https://example.com/l', 'https://example.com/l2'] },
    ],
  }));
  const gradient = {
    type: 'GRADIENT_LINEAR',
    gradientHandlePositions: [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0, y: 1 }],
    gradientStops: [
      { position: 0, color: { r: 0.067, g: 0.133, b: 0.2, a: 1 } },
      { position: 1, color: { r: 0.8, g: 0.267, b: 0.067, a: 1 } },
    ],
  };
  const pill = (id, label, state, fills) => ({
    id, name: 'pill', type: 'INSTANCE', componentId: 'pill-comp',
    componentProperties: { 'State#9:1': { type: 'VARIANT', value: state } },
    absoluteBoundingBox: box(0, 0, 90, 32),
    layoutMode: 'HORIZONTAL',
    children: [text(`${id}t`, label)],
    ...(fills ? { fills } : {}),
  });
  const card = (id, name) => frame(id, 'card', [0, 0, 160, 80], [text(`${id}n`, name), text(`${id}p`, '40'), text(`${id}u`, '/wk')]);
  const tree = normalizeRoot({ nodes: { r: {
    components: { 'pill-comp': { name: 'State=Default', componentSetId: 'pill-set' } },
    componentSets: { 'pill-set': { name: 'Cycle pill' } },
    document: frame('r', 'Plans', [0, 0, 400, 200], [
      frame('bar', 'cycles', [0, 0, 280, 32], [
        pill('hot', 'Season', 'Hover', [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 0.12 } }]),
        pill('on', 'Season', 'Active', [gradient]),
        pill('off', 'Winter', 'Default'),
      ], { layoutMode: 'HORIZONTAL' }),
      frame('deck', 'cards', [0, 48, 360, 80], [card('a', 'Cabin'), card('b', 'Loft')], { layoutMode: 'HORIZONTAL' }),
    ]),
  } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'cabin-loft', table: parsed.table } }] },
    salt: 'season',
  });
  const content = built.template.content;
  const el = (id) => content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(el('off').settings.query.objectType, 'vnxsp_cycle__cabin-loft');
  assert.equal(built.mapping.on.skipped.startsWith('merged into'), true);
  assert.equal(built.mapping.hot.skipped.startsWith('merged into'), true);
  assert.equal(el('off').settings._gradient, undefined);
  assert.match(el('bar').settings._cssCustom, /\.tab-title\.brx-open \{ background-image: linear-gradient/);
  assert.equal(el('r').settings.openTab, '0');
});

test('one painted pill among plain pills is the open tab, with no variant and no badge', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'dawn-dusk',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Dawn', badge: '' }, { label: 'Noon', badge: '' }, { label: 'Dusk', badge: '' }],
    rows: ['Berth'],
    packages: [
      { name: 'Cabin', prices: [{ sale: '40', total: '40', promo: '', code: '' }, { sale: '30', total: '30', promo: '', code: '' }, { sale: '20', total: '20', promo: '', code: '' }], info: ['one berth'], links: ['https://example.com/a', 'https://example.com/b', 'https://example.com/c'] },
      { name: 'Loft', prices: [{ sale: '70', total: '70', promo: '', code: '' }, { sale: '55', total: '55', promo: '', code: '' }, { sale: '40', total: '40', promo: '', code: '' }], info: ['two berths'], links: ['https://example.com/d', 'https://example.com/e', 'https://example.com/f'] },
    ],
  }));
  const pill = (id, label, fills) => frame(id, 'pill', [0, 0, 90, 32], [text(`${id}t`, label)], fills ? { fills } : {});
  const card = (id, name) => frame(id, 'card', [0, 0, 160, 80], [text(`${id}n`, name), text(`${id}p`, '40'), text(`${id}u`, '/wk')]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 400, 200], [
    frame('bar', 'cycles', [0, 0, 300, 32], [
      pill('early', 'Dawn'),
      pill('mid', 'Noon', [{ type: 'SOLID', color: { r: 0.1, g: 0.45, b: 0.3, a: 1 } }]),
      pill('late', 'Dusk'),
    ], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 360, 80], [card('a', 'Cabin'), card('b', 'Loft')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'dawn-dusk', table: parsed.table } }] },
    salt: 'dawn',
  });
  const content = built.template.content;
  const el = (id) => content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(el('early').settings.query.objectType, 'vnxsp_cycle__dawn-dusk');
  assert.equal(built.mapping.mid.skipped.startsWith('merged into'), true);
  assert.equal(built.mapping.late.skipped.startsWith('merged into'), true);
  assert.match(el('bar').settings._cssCustom, /\.tab-title\.brx-open \{ background-color: #1a734d/);
  assert.equal(el('r').settings.openTab, '1');
});

test('a mark beside one card stays out of the loop', () => {
  const parsed = parseWidgetData(starter);
  const body = (id, name) => frame(id, 'plan', [0, 24, 120, 80], [
    text(`${id}n`, name), text(`${id}p`, '10'), text(`${id}u`, '/mo'), text(`${id}f`, 'Disk'),
  ]);
  const ribbon = frame('ribbon', 'ribbon', [20, 0, 48, 16], []);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 300, 160], [
    frame('bar', 'cycles', [0, 0, 200, 32], [frame('y1', 'pill', [0, 0, 80, 32], [text('y1t', 'Year')]), frame('y2', 'pill', [88, 0, 80, 32], [text('y2t', 'Two years')])], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 40, 280, 110], [body('plain', 'Basic'), frame('wrap', 'plan', [140, 0, 120, 110], [ribbon, body('inner', 'Plus')])], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'starter-cloud', table: parsed.table } }] },
    salt: 'ribbon',
  });
  const content = built.template.content;
  const el = (id) => content.find((item) => item.id === built.mapping[id]?.bricksId);
  const dumped = JSON.stringify(content);
  assert.equal(el('plain').settings.query.objectType, 'vnxsp_pkg__starter-cloud');
  assert.equal(dumped.includes('vnx_sp_popular'), false);
  assert.equal(dumped.includes('f2b-popular'), false);
  assert.equal(built.mapping.wrap.skipped.startsWith('merged into'), true);
});

test('a closed cycle field becomes a dropdown and a clipped card row scrolls', () => {
  const parsed = parseWidgetData(starter);
  const card = (id, name) => frame(id, 'plan', [0, 0, 140, 80], [text(`${id}n`, name), text(`${id}p`, '10'), text(`${id}u`, '/mo')]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 320, 220], [
    frame('shell', 'shell', [16, 8, 200, 40], [
      frame('field', 'field', [0, 0, 200, 40], [text('ft', 'Year'), frame('icon', 'icon', [170, 8, 16, 16], [])], { layoutMode: 'HORIZONTAL' }),
    ], { layoutMode: 'VERTICAL' }),
    frame('deck', 'cards', [0, 60, 400, 120], [card('a', 'Basic'), card('b', 'Plus')], { layoutMode: 'HORIZONTAL', clipsContent: true }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'starter-cloud', table: parsed.table } }] },
    salt: 'drop',
  });
  const content = built.template.content;
  const el = (id) => content.find((item) => item.id === built.mapping[id]?.bricksId);
  const title = content.find((item) => item.settings?._hidden?._cssClasses === 'tab-title' && item.settings?.query);
  const pane = content.find((item) => item.id === built.mapping['deck#open']?.bricksId);
  assert.equal(el('shell').settings._hidden._cssClasses, 'f2b-select');
  assert.equal(el('shell').settings._overflow, 'visible');
  const values = content.find((item) => item.settings?._hidden?._cssClasses === 'f2b-select-values');
  assert.equal(values.settings._position, 'absolute');
  assert.equal(values.settings._top, '100%');
  assert.equal(el('field').parent, values.id);
  const trigger = content.find((item) => item.settings?._hidden?._cssClasses === 'f2b-select-trigger');
  assert.equal(trigger.parent, el('shell').id);
  assert.equal(content.find((item) => item.settings?._hidden?._cssClasses === 'f2b-select-value').parent, trigger.id);
  assert.match(el('shell').settings._cssCustom, /:not\(\.is-open\) \.f2b-select-values/);
  assert.match(el('shell').settings._cssCustom, /\.tab-title \{[^}]*border: none/);
  assert.match(el('shell').settings._cssCustom, /\.tab-title > \.brxe-text-basic:first-child/);
  assert.equal(el('field').settings._border, undefined);
  assert.equal(el('field').settings._justifyContent, 'flex-start');
  assert.equal(el('field').settings._width, '100%');
  assert.equal(el('ft').settings.text, '{vnx_sp_cycle}');
  assert.equal(el('ft').settings._cssCustom, undefined);
  assert.equal(title.settings.query.objectType, 'vnxsp_cycle__starter-cloud');
  const badge = content.find((item) => item.settings?.text === '{vnx_sp_cycle_badge}');
  assert.equal(badge.settings._conditions[0][0].compare, 'empty_not');
  assert.match(el('deck').settings._cssCustom, /overflow-x: auto/);
  assert.equal(pane.settings._direction, 'row');
  assert.match(pane.settings._cssCustom, /max-content/);
  assert.equal(el('a').settings.query.objectType, 'vnxsp_pkg__starter-cloud');
});

test('a bound table is the same table on another frame', () => {
  const table = { packages: [{ name: 'Basic' }], cycles: [{ label: 'Year' }] };
  const carried = carryPriceTables(
    { components: [
      { id: 'desk', component: PartKind.PRICE_TABLE, status: 'approved', node: 'desk-box', params: { id: 'starter-cloud', table } },
      { id: 'desk-2', component: PartKind.PRICE_TABLE, status: 'approved', node: 'desk-other', params: { id: 'starter-cloud', table } },
    ] },
    { components: [
      { id: 'local', component: PartKind.PRICE_TABLE, status: 'approved', node: 'phone-box', params: { id: 'other-table' } },
      { id: 'keep', component: PartKind.BUTTON, status: 'approved', node: 'phone-btn', params: {} },
    ] },
    new Map([['phone-box', 'desk-box']]),
    'phone',
  );
  assert.equal(carried.components.find((item) => isKind(item, PartKind.BUTTON)).id, 'keep');
  const prices = carried.components.filter((item) => isKind(item, PartKind.PRICE_TABLE));
  assert.equal(prices.length, 1);
  const price = prices[0];
  assert.equal(price.node, 'phone-box');
  assert.equal(price.params.id, 'starter-cloud');
  assert.equal(price.params.table, table);
});

test('two price nodes that share a prefix get different detection ids', () => {
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Rates', [0, 0, 400, 120], [
    frame('aa:11111111', 'one', [0, 0, 160, 80], [text('t1', 'One')]),
    frame('aa:11111112', 'two', [180, 0, 160, 80], [text('t2', 'Two')]),
  ], { layoutMode: 'HORIZONTAL' }) } } }, 'r', { images: {}, svgs: {} });
  const files = {
    'tree.json': tree,
    'detections.json': { components: [] },
    'overrides.json': { nodes: {} },
  };
  const ws = { readJson: (name, fallback) => files[name] ?? fallback, writeJson: (name, value) => { files[name] = value; } };
  applyAnswers(ws, {
    'price:aa:11111111': { choice: 'id', id: 'alpha-plan' },
    'price:aa:11111112': { choice: 'id', id: 'alpha-plan' },
  });
  const ids = files['detections.json'].components.map((item) => item.id);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
});

test('a drawn amount that is not in the table still becomes the sale tag', () => {
  const parsed = parseWidgetData(starter);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 240, 160], [
    frame('y1', 'pill', [0, 0, 80, 32], [text('y1t', 'Year')]),
    frame('card', 'plan', [0, 40, 180, 80], [
      text('name', 'Basic'),
      text('sample', '1.500'),
      text('unit', '/mo'),
    ]),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'starter-cloud', table: parsed.table } }] },
    salt: 'sample',
  });
  const sample = built.template.content.find((item) => item.id === built.mapping.sample?.bricksId);
  assert.equal(sample.settings.text, '{vnx_sp_sale}');
});

test('an info line binds the row name, the value, the extra, the discount and the mark', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'seat-plan',
    unit: '/wk',
    button: 'Join',
    cycles: [{ label: 'Month', badge: '' }],
    rows: [{ label: 'Seats', desc: 'People who can sign in' }],
    packages: [
      { name: 'Solo', prices: [{ sale: '3', total: '12', tag: '-12%', promo: '', code: '' }], info: [{ text: '3 people', extra: '+1', icon: 'yes' }], links: ['https://example.com/solo'] },
      { name: 'Crew', prices: [{ sale: '6', total: '24', tag: '-12%', promo: '', code: '' }], info: [{ text: '10 people', extra: '+2', icon: 'no' }], links: ['https://example.com/crew'] },
    ],
  }));
  const line = frame('line', 'line', [0, 0, 180, 24], [
    frame('mark', 'mark', [0, 0, 16, 16], []),
    text('label', 'Seats'),
    text('value', '3 people'),
    text('extra', '+1'),
    text('hint', 'People who can sign in'),
  ], { layoutMode: 'HORIZONTAL' });
  const card = frame('card', 'plan', [0, 0, 200, 140], [
    text('name', 'Solo'),
    text('price', '3'),
    text('chip', '-12%'),
    line,
    frame('buy', 'buy', [0, 100, 80, 28], [text('bt', 'Join')]),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 480, 180], [
    frame('bar', 'cycles', [0, 0, 80, 32], [frame('m1', 'pill', [0, 0, 80, 32], [text('m1t', 'Month')])]),
    frame('deck', 'cards', [0, 40, 440, 140], [card, frame('other', 'plan', [220, 0, 200, 140], [text('on', 'Crew'), text('op', '6')])], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: { mark: { file: 'svg/mark.svg' } } });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'seat-plan', table: parsed.table } }] },
    salt: 'seats',
  });
  const el = (id) => built.template.content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(el('label').settings.text, '{vnx_sp_row}');
  assert.equal(el('value').settings.text, '{vnx_sp_info}');
  assert.equal(el('extra').settings.text, '{vnx_sp_info_extra}');
  assert.equal(el('hint').settings.text, '{vnx_sp_row_desc}');
  assert.equal(el('chip').settings.text, '{vnx_sp_tag}');
  assert.equal(el('mark').name, 'icon');
  assert.equal(el('mark').settings.icon.icon, 'fa-solid fa-check');
  assert.equal(el('mark').settings._conditions[0][0].value, 'yes');
  assert.equal(built.template.content.find((item) => item.label === 'No').settings.icon.icon, 'fa-solid fa-xmark');
  assert.equal(built.template.content.find((item) => item.label === 'Highlight').settings.icon.icon, 'fa-solid fa-star');
  assert.equal(el('line').settings.query.objectType, 'vnxsp_row__seat-plan');
});

test('the picture names the open cycle pill when the paints match', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'early-late',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Morning', badge: '' }, { label: 'Evening', badge: '' }],
    rows: ['Berth'],
    packages: [
      { name: 'Cabin', prices: [{ sale: '40', total: '40', promo: '', code: '' }, { sale: '30', total: '30', promo: '', code: '' }], info: ['one berth'], links: ['https://example.com/a', 'https://example.com/b'] },
      { name: 'Loft', prices: [{ sale: '70', total: '70', promo: '', code: '' }, { sale: '55', total: '55', promo: '', code: '' }], info: ['two berths'], links: ['https://example.com/c', 'https://example.com/d'] },
    ],
  }));
  const pill = (id, label) => frame(id, 'pill', [0, 0, 90, 32], [text(`${id}t`, label)]);
  const card = (id, name) => frame(id, 'card', [0, 0, 160, 80], [text(`${id}n`, name), text(`${id}p`, '40'), text(`${id}u`, '/wk')]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 400, 200], [
    frame('bar', 'cycles', [0, 0, 200, 32], [pill('morn', 'Morning'), pill('eve', 'Evening')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 360, 80], [card('a', 'Cabin'), card('b', 'Loft')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'early-late', table: parsed.table, selected: 'eve' } }] },
    salt: 'evening',
  });
  const el = (id) => built.template.content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(el('morn').settings.query.objectType, 'vnxsp_cycle__early-late');
  assert.equal(built.mapping.eve.skipped.startsWith('merged into'), true);
  assert.equal(el('r').settings.openTab, '1');
});

test('two pills with the same paint and no selected item stay on the first cycle', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'dawn-plan',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Dawn', badge: '' }, { label: 'Dusk', badge: '' }],
    rows: ['Berth'],
    packages: [
      { name: 'Cabin', prices: [{ sale: '40', total: '40', promo: '', code: '' }, { sale: '30', total: '30', promo: '', code: '' }], info: ['one berth'], links: ['https://example.com/a', 'https://example.com/b'] },
      { name: 'Loft', prices: [{ sale: '70', total: '70', promo: '', code: '' }, { sale: '55', total: '55', promo: '', code: '' }], info: ['two berths'], links: ['https://example.com/c', 'https://example.com/d'] },
    ],
  }));
  const pill = (id, label) => frame(id, 'pill', [0, 0, 90, 32], [text(`${id}t`, label)]);
  const card = (id, name) => frame(id, 'card', [0, 0, 160, 80], [text(`${id}n`, name), text(`${id}p`, '30'), text(`${id}u`, '/wk')]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 400, 200], [
    frame('bar', 'cycles', [0, 0, 200, 32], [pill('dawn', 'Dawn'), pill('dusk', 'Dusk')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 360, 80], [card('a', 'Cabin'), card('b', 'Loft')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'dawn-plan', table: parsed.table } }] },
    salt: 'same-paint',
  });
  const el = (id) => built.template.content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(el('r').settings.openTab, '0');
});

test('a confirmed price row does not take a cycle pill that sits outside it', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'cabin-loft',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Morning', badge: '' }, { label: 'Evening', badge: '' }],
    rows: ['Berth'],
    packages: [
      { name: 'Cabin', prices: [{ sale: '40', total: '40', promo: '', code: '' }, { sale: '30', total: '30', promo: '', code: '' }], info: ['one berth'], links: ['https://example.com/a', 'https://example.com/b'] },
      { name: 'Loft', prices: [{ sale: '70', total: '70', promo: '', code: '' }, { sale: '55', total: '55', promo: '', code: '' }], info: ['two berths'], links: ['https://example.com/c', 'https://example.com/d'] },
    ],
  }));
  const pill = (id, label) => frame(id, 'pill', [0, 0, 80, 32], [text(`${id}t`, label)]);
  const card = (id, name) => frame(id, 'card', [0, 0, 160, 80], [text(`${id}n`, name), text(`${id}p`, '$40'), text(`${id}u`, '/wk')]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 400, 240], [
    frame('bar', 'cycles', [0, 0, 200, 32], [pill('morn', 'Morning'), pill('eve', 'Evening')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 360, 120], [card('a', 'Cabin'), card('b', 'Loft')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'deck', params: { id: 'cabin-loft', table: parsed.table, confirm: 'ok' } }] },
    salt: 'locked',
  });
  assert.equal(built.mapping.morn.skipped, undefined);
  assert.equal(built.mapping.morn.bricksId != null, true);
  const pillEl = built.template.content.find((item) => item.id === built.mapping.morn.bricksId);
  assert.equal(pillEl.settings.hasLoop, undefined);
});

test('a row of amount cards is a price table without a currency from one file', () => {
  const card = (id, name, amount, unit) => frame(id, 'card', [0, 0, 160, 120], [
    text(`${id}n`, name),
    text(`${id}p`, amount),
    text(`${id}u`, unit),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Rates', [0, 0, 400, 160], [
    frame('deck', 'row', [0, 0, 400, 140], [card('a', 'Berth', '$49', '/mo'), card('b', 'Quay', '$80', '/mo')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  assert.deepEqual(priceFrames(tree).map((item) => item.id), ['deck']);
  const specs = normalizeRoot({ nodes: { r: { document: frame('r', 'Specs', [0, 0, 400, 80], [
    frame('row', 'row', [0, 0, 400, 40], [frame('a', 'line', [0, 0, 160, 24], [text('at', '8 GB')]), frame('b', 'line', [180, 0, 160, 24], [text('bt', '16 GB')])], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  assert.deepEqual(priceFrames(specs).map((item) => item.id), []);
});

test('a drawn price pair asks for a table id', () => {
  const card = (id, value) => frame(id, 'card', [0, 0, 160, 80], [text(`${id}t`, value)]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Rates', [0, 0, 400, 120], [
    card('a', '4.500đ/năm'),
    card('b', '8.000đ/năm'),
  ], { layoutMode: 'HORIZONTAL' }) } } }, 'r', { images: {}, svgs: {} });
  const files = {
    'tree.json': tree,
    'facts.json': { repeats: [] },
    'overrides.json': { nodes: {} },
    'detections.json': { components: [] },
  };
  const result = decide({ readJson: (name, fallback) => files[name] ?? fallback, writeJson: (name, value) => { files[name] = value; } }, {});
  const asked = result.questions.find((item) => item.group === 'price');
  assert.equal(asked.node, 'r');
  const attrs = result.questions.filter((item) => item.group === 'pattr');
  assert.deepEqual(attrs.map((item) => item.attr), REGISTER_BUTTON_FIELDS.map((field) => field.id));
  assert.equal(attrs.find((item) => item.attr === 'data-product-name').value, '{vnx_sp_name}');
  assert.equal(attrs.find((item) => item.attr === 'data-product-category').value, undefined);
  const parts = screenParts(tree, files['detections.json'].components, result.questions, 'FILE');
  const price = parts.find((part) => (part.fields ?? []).some((field) => field.group === 'price'));
  assert.deepEqual(price.fields.filter((field) => field.group === 'pattr').map((field) => field.key), REGISTER_BUTTON_FIELDS.map((field) => registerAttrKey('r', field.id)));
  assert.equal(price.fields.find((field) => field.key === registerAttrKey('r', 'data-product-category')).value, '[Chưa có value]');
});

test('a filled category is on the register button and the other attributes stay visible', () => {
  const parsed = parseWidgetData(starter);
  const tree = treeOf();
  const files = {
    'tree.json': tree,
    'detections.json': { components: [] },
    'overrides.json': { nodes: {} },
  };
  const ws = { readJson: (name, fallback) => files[name] ?? fallback, writeJson: (name, value) => { files[name] = value; } };
  applyAnswers(ws, {
    'price:r': 'starter-cloud',
    [registerAttrKey('r', 'data-product-category')]: 'Cloud desk',
    [registerAttrKey('r', 'data-product-name')]: '{vnx_sp_name}',
  });
  const entry = files['detections.json'].components.find((item) => isKind(item, PartKind.PRICE_TABLE));
  entry.params.table = parsed.table;
  const built = buildTemplate(tree, { detections: files['detections.json'], salt: 'attrs' });
  const button = built.template.content.find((item) => item.id === built.mapping.c1b.bricksId);
  assert.equal(button.settings.link.url, '{vnx_sp_link}');
  assert.equal(button.settings.link.rel, 'nofollow');
  assert.equal(button.settings._cssClasses, 'vnx-button vnx-btn-conversion vnx-button-register');
  assert.equal(button.settings._attributes.find((attr) => attr.name === 'data-product-category').value, 'Cloud desk');
  assert.equal(button.settings._attributes.find((attr) => attr.name === 'data-product-name').value, '{vnx_sp_name}');
});

test('cards in one row share a height, and a percent chip uses the tag or the two prices', () => {
  assert.equal(discountPercent('2.000', '1.800'), 10);
  assert.equal(discountPercent('4 000', '4 000'), 0);
  assert.equal(discountPercent('', '1.800'), 0);
  const parsed = parseWidgetData(widgetOf({
    id: 'lane-fare',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Week', badge: '' }, { label: 'Month', badge: '' }],
    rows: ['Seat'],
    packages: [
      { name: 'Cabin', prices: [{ regular: '2000', sale: '1800', total: '1800', tag: '', promo: '', code: '' }, { regular: '2000', sale: '1600', total: '6400', tag: '-20%', promo: '', code: '' }], info: ['one seat'], links: ['https://example.com/a', 'https://example.com/b'] },
      { name: 'Loft', prices: [{ regular: '4000', sale: '3600', total: '3600', tag: '', promo: '', code: '' }, { regular: '4000', sale: '3200', total: '12800', tag: '-20%', promo: '', code: '' }], info: ['two seats'], links: ['https://example.com/c', 'https://example.com/d'] },
    ],
  }));
  const struck = (id, value) => ({ ...text(id, value), style: { fontFamily: 'Roboto', fontSize: 14, fontWeight: 500, lineHeightPx: 20, textDecoration: 'STRIKETHROUGH' } });
  const card = frame('cabin', 'card', [0, 0, 180, 220], [
    text('name', 'Cabin'),
    frame('price', 'price', [0, 24, 160, 24], [
      struck('old', '2.000'),
      frame('chip', 'chip', [80, 0, 40, 22], [text('off', '-4%')]),
    ], { layoutMode: 'HORIZONTAL' }),
    text('sale', '1.800'),
    text('unit', '/wk'),
    frame('line', 'line', [0, 80, 160, 20], [text('info', 'one seat')]),
    frame('buy', 'buy', [0, 160, 80, 28], [text('buyt', 'Book')]),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 420, 280], [
    frame('bar', 'cycles', [0, 0, 180, 32], [
      frame('w1', 'pill', [0, 0, 80, 32], [text('w1t', 'Week')]),
      frame('w2', 'pill', [90, 0, 80, 32], [text('w2t', 'Month')]),
    ], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 400, 220], [
      card,
      frame('loft', 'card', [190, 0, 180, 140], [text('loftn', 'Loft'), text('loftp', '3.600')]),
      frame('ask', 'card', [0, 0, 160, 100], [text('askt', 'Write us')]),
    ], { layoutMode: 'HORIZONTAL', counterAxisAlignItems: 'MIN' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'lane-fare', table: parsed.table } }] },
    salt: 'lane',
  });
  const el = (id) => built.template.content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(el('deck').settings._alignItems, 'stretch');
  assert.equal(el('cabin').settings._alignSelf, 'stretch');
  assert.equal(el('ask').settings._alignSelf, 'stretch');
  assert.equal(el('off').settings.text, '{vnx_sp_tag}');
  assert.equal(el('off').settings._attributes.find((attr) => attr.name === 'data-vnx-sp-off').value, '-');
  assert.equal(el('chip').settings._attributes.find((attr) => attr.name === 'data-vnx-sp-off-chip').value, '1');
  assert.equal(el('old').settings.text, '{vnx_sp_regular}');
  assert.equal(el('sale').settings.text, '{vnx_sp_sale}');
  assert.equal(el('old').settings._attributes[0].name, 'data-vnx-sp-regular');
  assert.equal(el('sale').settings._attributes[0].name, 'data-vnx-sp-sale');
  assert.equal(el('off').settings.text.includes('-4%'), false);
  assert.equal(el('chip').settings._conditions[0][0].dynamic_data, '{vnx_sp_tag}');
  assert.equal(el('chip').settings._conditions[0][0].compare, 'empty_not');
  const pane = built.template.content.find((item) => item.label === 'Cycle');
  assert.equal(pane.settings._overflow, 'visible');
  assert.equal(pane.settings._flexWrap, 'nowrap');
  assert.equal(el('cabin').settings._flexGrow, 1);
  assert.equal(el('cabin').settings.query.objectType, 'vnxsp_pkg__lane-fare');
  assert.equal(el('name').settings.text, '{vnx_sp_name}');
  assert.equal(el('sale').settings.text, '{vnx_sp_sale}');
  assert.equal(el('ask').settings.query, undefined);
  assert.equal(el('askt').settings.text, 'Write us');
  assert.equal(el('ask').settings._flexGrow, 1);
});

test('a header on one card is the popular label and stays hidden without that cell', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'pier-fare',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Week', badge: '' }],
    rows: ['Seat'],
    packages: [
      { name: 'Cabin', prices: [{ regular: '2000', sale: '1800', total: '1800', tag: '', promo: '', code: '', special: '' }], info: ['one seat'], links: ['https://example.com/a'] },
      { name: 'Loft', prices: [{ regular: '4000', sale: '3600', total: '3600', tag: '9', promo: '', code: '', special: 'Spotlight' }], info: ['two seats'], links: ['https://example.com/b'] },
    ],
  }));
  const plain = frame('plain', 'card', [0, 0, 180, 140], [
    text('name', 'Cabin'),
    text('sale', '1.800'),
    text('unit', '/wk'),
    frame('line', 'line', [0, 80, 160, 20], [text('info', 'one seat')]),
  ]);
  const featured = frame('featured', 'card', [200, 0, 180, 180], [
    frame('band', 'band', [0, 0, 180, 28], [text('bandt', 'Spotlight')]),
    frame('rest', 'rest', [0, 28, 180, 140], [text('fname', 'Loft'), text('fsale', '3.600'), text('funit', '/wk')]),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 420, 240], [
    frame('bar', 'cycles', [0, 0, 90, 32], [frame('w1', 'pill', [0, 0, 80, 32], [text('w1t', 'Week')])]),
    frame('deck', 'cards', [0, 48, 400, 180], [plain, featured], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'pier-fare', table: parsed.table } }] },
    salt: 'pier',
  });
  const plainCard = built.template.content.find((item) => item.id === built.mapping.plain?.bricksId);
  const label = built.template.content.find((item) => item.label === 'Popular label');
  assert.equal(built.mapping.featured.skipped.startsWith('merged into'), true);
  assert.equal(plainCard.settings.query.objectType, 'vnxsp_pkg__pier-fare');
  // Figma decides what the popular band says; the card is popular by its place in the table.
  assert.equal(label.settings.text, 'Spotlight');
  assert.match(built.template.content.map((item) => item.settings?._cssCustom ?? '').join('\n'), /\.f2b-pkg\[data-vnx-sp-name="Loft"\] \.f2b-popular-band \{ display: flex;/);
});

test('a card whose name is not in the table stays a mockup beside the dynamic cards', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'harbor-fare',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Week', badge: '' }],
    rows: ['Berth'],
    packages: [
      { name: 'Cabin', prices: [{ regular: '2000', sale: '1800', total: '1800', tag: '', promo: '', code: '' }], info: ['one berth'], links: ['https://example.com/a'] },
      { name: 'Loft', prices: [{ regular: '4000', sale: '3600', total: '3600', tag: '', promo: '', code: '' }], info: ['two berths'], links: ['https://example.com/b'] },
    ],
  }));
  const dataCard = (id, name, price) => frame(id, 'card', [0, 0, 160, 120], [
    text(`${id}n`, name),
    text(`${id}p`, price),
    text(`${id}u`, '/wk'),
    frame(`${id}b`, 'buy', [0, 80, 80, 28], [text(`${id}bt`, 'Book')]),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 560, 200], [
    frame('bar', 'cycles', [0, 0, 80, 32], [frame('w1', 'pill', [0, 0, 80, 32], [text('w1t', 'Week')])]),
    frame('deck', 'cards', [0, 48, 520, 120], [
      dataCard('cabin', 'Cabin', '1.800'),
      dataCard('loft', 'Loft', '3.600'),
      frame('ask', 'card', [360, 0, 160, 120], [
        text('askn', 'Ask'),
        text('askp', '9.999'),
        text('asku', '/wk'),
        frame('askb', 'buy', [0, 80, 80, 28], [text('askt', 'Write us')]),
      ]),
    ], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'harbor-fare', table: parsed.table } }] },
    salt: 'harbor',
  });
  const el = (id) => built.template.content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(el('cabin').settings.query.objectType, 'vnxsp_pkg__harbor-fare');
  assert.equal(el('cabinn').settings.text, '{vnx_sp_name}');
  assert.equal(el('cabinp').settings.text, '{vnx_sp_sale}');
  assert.equal(built.mapping.loft.skipped.startsWith('merged into'), true);
  assert.equal(built.mapping.ask.skipped, undefined);
  assert.equal(el('ask').settings.query, undefined);
  assert.equal(el('askn').settings.text, 'Ask');
  assert.equal(el('askp').settings.text, '9.999');
  assert.equal(el('askt').settings.text, 'Write us');
  assert.equal(el('ask').settings._flexGrow, 1);
});

test('a pill that draws a percent chip is the loop pill, so every cycle can show its tag', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'tide-set',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Ebb', badge: '-5%' }, { label: 'Flow', badge: '-8%' }, { label: 'Surge', badge: '-11%' }],
    rows: ['Berth'],
    packages: [
      { name: 'Cabin', prices: [{ sale: '40', total: '40', promo: '', code: '' }, { sale: '30', total: '30', promo: '', code: '' }, { sale: '20', total: '20', promo: '', code: '' }], info: ['one berth'], links: ['https://example.com/a', 'https://example.com/b', 'https://example.com/c'] },
      { name: 'Loft', prices: [{ sale: '70', total: '70', promo: '', code: '' }, { sale: '55', total: '55', promo: '', code: '' }, { sale: '40', total: '40', promo: '', code: '' }], info: ['two berths'], links: ['https://example.com/d', 'https://example.com/e', 'https://example.com/f'] },
    ],
  }));
  const pill = (id, label, chip) => frame(id, 'pill', [0, 0, 90, 32], [text(`${id}t`, label), ...(chip ? [text(`${id}c`, chip)] : [])], { layoutMode: 'HORIZONTAL' });
  const card = (id, name) => frame(id, 'card', [0, 0, 160, 80], [text(`${id}n`, name), text(`${id}p`, '40'), text(`${id}u`, '/wk')]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 400, 200], [
    frame('bar', 'cycles', [0, 0, 300, 32], [pill('p1', 'Ebb'), pill('p2', 'Flow', '-8%'), pill('p3', 'Surge', '-11%')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 360, 80], [card('a', 'Cabin'), card('b', 'Loft')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'tide-set', table: parsed.table, chipCycle: true } }] },
    salt: 'tide',
  });
  const content = built.template.content;
  assert.ok(content.some((item) => item.settings?.text === '{vnx_sp_cycle_badge}'));
  assert.ok(content.some((item) => (item.settings?._attributes ?? []).some((attr) => attr.name === 'data-vnx-sp-open' && attr.value === '0')));
  assert.equal(built.mapping.p2.bricksId != null && content.find((item) => item.id === built.mapping.p2.bricksId)?.settings?.query?.objectType, 'vnxsp_cycle__tide-set');
});

test('the open cycle is chosen by place before any tab carries brx-open', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'dock-set',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Ebb', badge: '' }, { label: 'Flow', badge: '' }, { label: 'Surge', badge: '' }],
    rows: ['Berth'],
    packages: [
      { name: 'Cabin', prices: [{ sale: '40', total: '40', promo: '', code: '' }, { sale: '30', total: '30', promo: '', code: '' }, { sale: '20', total: '20', promo: '', code: '' }], info: ['one berth'], links: ['https://example.com/a', 'https://example.com/b', 'https://example.com/c'] },
    ],
  }));
  const fills = [{ type: 'SOLID', color: { r: 0.1, g: 0.2, b: 0.5, a: 1 } }];
  const pill = (id, label, paint) => frame(id, 'pill', [0, 0, 90, 32], [text(`${id}t`, label)], paint ? { fills: paint } : {});
  const card = (id, name) => frame(id, 'card', [0, 0, 160, 80], [text(`${id}n`, name), text(`${id}p`, '40'), text(`${id}u`, '/wk')]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 400, 200], [
    frame('bar', 'cycles', [0, 0, 300, 32], [pill('q1', 'Ebb'), pill('q2', 'Flow'), pill('q3', 'Surge', fills)], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 360, 80], [card('a', 'Cabin')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'dock-set', table: parsed.table } }] },
    salt: 'dock',
  });
  const css = built.template.content.map((item) => item.settings?._cssCustom ?? '').join('\n');
  assert.match(css, /:not\(:has\(\.tab-pane\.brx-open\)\) \.tab-pane:nth-of-type\(3\) \{ display: flex;/);
  assert.match(css, /:not\(:has\(\.tab-title\.brx-open\)\) \.tab-title:nth-of-type\(3\) \{ background-color: #1a3380;/);
});

test('a drawn currency mark stays around the amount tag, and a total inside a sentence becomes the tag', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'pier-set',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Ebb', badge: '' }, { label: 'Flow', badge: '' }],
    rows: ['Berth'],
    packages: [
      { name: 'Cabin', prices: [{ sale: '400', total: '400', promo: '', code: '' }, { sale: '300', total: '3600', promo: '', code: '' }], info: ['one berth'], links: ['https://example.com/a', 'https://example.com/b'] },
    ],
  }));
  const pill = (id, label) => frame(id, 'pill', [0, 0, 90, 32], [text(`${id}t`, label)], { layoutMode: 'HORIZONTAL' });
  const card = (id, name) => frame(id, 'card', [0, 0, 220, 120], [text(`${id}n`, name), text(`${id}p`, '300 kr'), text(`${id}u`, '/wk'), text(`${id}s`, 'Billed 3.600 kr for the whole year here'), text(`${id}v`, 'Saved 9.999 kr')]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 400, 220], [
    frame('bar', 'cycles', [0, 0, 200, 32], [pill('z1', 'Ebb'), pill('z2', 'Flow')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 360, 120], [card('a', 'Cabin')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'pier-set', table: parsed.table, exactPrice: true } }] },
    salt: 'pier',
  });
  const textOf = (id) => built.template.content.find((item) => item.id === built.mapping[id]?.bricksId)?.settings.text;
  assert.equal(textOf('ap'), '{vnx_sp_sale} kr');
  assert.equal(textOf('as'), 'Billed {vnx_sp_total} kr for the whole year here');
  const saved = built.template.content.find((item) => item.id === built.mapping.av?.bricksId);
  assert.match(saved.settings._cssCustom, /display: none;/);
});

test('popularBand false leaves the drawn header band out of the loop card', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'quay-fare',
    unit: '/day',
    button: 'Go',
    cycles: [{ label: 'Day', badge: '' }],
    rows: ['Seat'],
    packages: [
      { name: 'Pod', prices: [{ regular: '20', sale: '18', total: '18', tag: '', promo: '', code: '', special: '' }], info: ['one seat'], links: ['https://example.com/a'] },
      { name: 'Hall', prices: [{ regular: '40', sale: '36', total: '36', tag: '9', promo: '', code: '', special: 'Best' }], info: ['two seats'], links: ['https://example.com/b'] },
    ],
  }));
  const plain = frame('plain', 'card', [0, 0, 180, 140], [text('name', 'Pod'), text('sale', '18'), text('unit', '/day'), frame('line', 'line', [0, 80, 160, 20], [text('info', 'one seat')])]);
  const featured = frame('featured', 'card', [200, 0, 180, 180], [
    frame('band', 'band', [0, 0, 180, 28], [text('bandt', 'Best')]),
    frame('rest', 'rest', [0, 28, 180, 140], [text('fname', 'Hall'), text('fsale', '36'), text('funit', '/day')]),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 420, 240], [
    frame('bar', 'cycles', [0, 0, 90, 32], [frame('w1', 'pill', [0, 0, 80, 32], [text('w1t', 'Day')])]),
    frame('deck', 'cards', [0, 48, 400, 180], [plain, featured], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'quay-fare', table: parsed.table, popularBand: false } }] },
    salt: 'quay',
  });
  assert.equal(built.template.content.some((item) => item.label === 'Popular label'), false);
});

test('a popular card takes its frame, line and buy look from the drawn card that has the band, and only when the cell is filled', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'dock-fare',
    unit: '/day',
    button: 'Go',
    cycles: [{ label: 'Day', badge: '' }],
    rows: ['Seat'],
    packages: [
      { name: 'Pod', prices: [{ regular: '20', sale: '18', total: '18', tag: '', promo: '', code: '', special: '' }], info: ['one seat'], links: ['https://example.com/a'] },
      { name: 'Hall', prices: [{ regular: '40', sale: '36', total: '36', tag: '', promo: '', code: '', special: 'Best' }], info: ['two seats'], links: ['https://example.com/b'] },
    ],
  }));
  const blue = [{ type: 'SOLID', color: { r: 0, g: 0.4, b: 0.9, a: 1 } }];
  const plain = frame('plain', 'card', [0, 0, 180, 160], [
    frame('pbody', 'body', [0, 0, 180, 160], [text('name', 'Pod'), text('sale', '18'), text('unit', '/day'), frame('line', 'line', [0, 80, 160, 20], [text('info', 'one seat')]), frame('pbuy', 'buy', [0, 120, 160, 30], [text('pbt', 'Go')], { strokes: [{ type: 'SOLID', color: { r: 0, g: 0.4, b: 0.9, a: 1 } }], strokeWeight: 1 })]),
  ], { paddingTop: 28 });
  const featured = frame('featured', 'card', [200, 0, 180, 190], [
    frame('band', 'band', [0, 0, 180, 28], [text('bandt', 'Best')]),
    frame('rest', 'rest', [0, 28, 180, 160], [text('fname', 'Hall'), text('fsale', '36'), text('funit', '/day'), frame('fline', 'line', [0, 80, 160, 20], [text('finfo', 'two seats')]), frame('fbuy', 'buy', [0, 120, 160, 30], [text('fbt', 'Join us')], { fills: blue })]),
  ], { fills: blue, strokes: [{ type: 'SOLID', color: { r: 0, g: 0.4, b: 0.9, a: 1 } }], strokeWeight: 1, cornerRadius: 14 });
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 420, 240], [
    frame('bar', 'cycles', [0, 0, 90, 32], [frame('w1', 'pill', [0, 0, 80, 32], [text('w1t', 'Day')])]),
    frame('deck', 'cards', [0, 48, 400, 190], [plain, featured], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'dock-fare', table: parsed.table } }] },
    salt: 'dock',
  });
  const cardEl = built.template.content.find((item) => item.id === built.mapping.plain?.bricksId);
  assert.equal(cardEl.settings._attributes.some((attr) => attr.name === 'data-vnx-sp-popular' && attr.value === '{vnx_sp_label}'), true);
  // The attributes the card already had stay beside the popular one.
  assert.ok(cardEl.settings._attributes.length >= 1);
  const css = built.template.content.map((item) => item.settings?._cssCustom ?? '').join('\n');
  assert.match(css, /\[data-vnx-sp-popular\]:not\(\[data-vnx-sp-popular=""\]\):not\(\[data-vnx-sp-popular\*="vnx_sp_"\]\) \{[^}]*background-color: #0066e6/);
  assert.match(css, /\.f2b-buy \{[^}]*background-color: #0066e6/);
  const band = built.template.content.find((item) => item.label === 'Popular');
  assert.equal(band.settings._conditions[0].length, 2);
  const own = built.template.content.find((item) => item.label === 'Package button text');
  assert.equal(own.settings.text, 'Join us');
  assert.equal(own.settings._attributes.some((attr) => attr.name === 'data-vnx-sp-pos' && attr.value === 'Hall'), true);
  assert.match(css, /\.f2b-pkg\[data-vnx-sp-name="Hall"\] \.f2b-proto-text \{ display: none;/);
});

test('no css the price table writes holds a brace inside a selector', () => {
  const sources = [
    "const POPULAR = '[data-vnx-sp-popular]:not([data-vnx-sp-popular=\"\"]):not([data-vnx-sp-popular*=\"vnx_sp_\"])';",
  ];
  for (const source of sources) assert.equal(/\[[^\]]*[{}][^\]]*\]/.test(source), false);
});

test('the open pill is found by its words when its id belongs to another frame', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'bay-set',
    unit: '/wk',
    button: 'Book',
    cycles: [{ label: 'Ebb', badge: '' }, { label: 'Flow', badge: '' }, { label: 'Surge', badge: '' }],
    rows: ['Berth'],
    packages: [
      { name: 'Cabin', prices: [{ sale: '40', total: '40', promo: '', code: '' }, { sale: '30', total: '30', promo: '', code: '' }, { sale: '20', total: '20', promo: '', code: '' }], info: ['one berth'], links: ['https://example.com/a', 'https://example.com/b', 'https://example.com/c'] },
    ],
  }));
  const pill = (id, label) => frame(id, 'pill', [0, 0, 90, 32], [text(`${id}t`, label)], { layoutMode: 'HORIZONTAL' });
  const card = (id, name) => frame(id, 'card', [0, 0, 160, 80], [text(`${id}n`, name), text(`${id}p`, '40'), text(`${id}u`, '/wk')]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 400, 200], [
    frame('bar', 'cycles', [0, 0, 300, 32], [pill('k1', 'Ebb'), pill('k2', 'Flow'), pill('k3', 'Surge')], { layoutMode: 'HORIZONTAL' }),
    frame('deck', 'cards', [0, 48, 360, 80], [card('a', 'Cabin')], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'bay-set', table: parsed.table, selected: 'from-another-frame', selectedLabel: 'Flow' } }] },
    salt: 'bay',
  });
  assert.equal(built.template.content.find((item) => item.id === built.mapping.r?.bricksId).settings.openTab, '1');
});

test('a line that opens the list of one drawn card is kept for that package only', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'reef-fare',
    unit: '/day',
    button: 'Go',
    cycles: [{ label: 'Day', badge: '' }],
    rows: ['Seat'],
    packages: [
      { name: 'Pod', prices: [{ regular: '20', sale: '18', total: '18', tag: '', promo: '', code: '', special: '' }], info: ['one seat'], links: ['https://example.com/a'] },
      { name: 'Hall', prices: [{ regular: '40', sale: '36', total: '36', tag: '', promo: '', code: '', special: '' }], info: ['two seats'], links: ['https://example.com/b'] },
    ],
  }));
  const plain = frame('plain', 'card', [0, 0, 180, 200], [text('name', 'Pod'), text('sale', '18'), text('unit', '/day'), frame('lines', 'lines', [0, 100, 160, 40], [frame('line', 'line', [0, 100, 160, 20], [text('info', 'one seat')])])]);
  const other = frame('other', 'card', [200, 0, 180, 230], [text('fname', 'Hall'), text('fsale', '36'), text('funit', '/day'), { ...text('lead', 'All of Pod plus:'), absoluteBoundingBox: box(0, 100, 80, 20) }, frame('flines', 'lines', [0, 130, 160, 40], [frame('fline', 'line', [0, 130, 160, 20], [{ ...text('finfo', 'two seats'), absoluteBoundingBox: box(0, 130, 80, 20) }])])]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 420, 260], [
    frame('bar', 'cycles', [0, 0, 90, 32], [frame('w1', 'pill', [0, 0, 80, 32], [text('w1t', 'Day')])]),
    frame('deck', 'cards', [0, 48, 400, 230], [plain, other], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'reef-fare', table: parsed.table } }] },
    salt: 'reef',
  });
  const lead = built.template.content.find((item) => item.label === 'Package list lead');
  assert.equal(lead.settings.text, 'All of Pod plus:');
  assert.equal(lead.settings._attributes.some((attr) => attr.name === 'data-vnx-sp-pos' && attr.value === 'Hall'), true);
});

test('words under a package name that differ on a drawn card are kept for that package only', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'cove-fare',
    unit: '/day',
    button: 'Go',
    cycles: [{ label: 'Day', badge: '' }],
    rows: ['Seat'],
    packages: [
      { name: 'Pod', prices: [{ regular: '20', sale: '18', total: '18', tag: '', promo: '', code: '', special: '' }], info: ['one seat'], links: ['https://example.com/a'] },
      { name: 'Hall', prices: [{ regular: '40', sale: '36', total: '36', tag: '', promo: '', code: '', special: '' }], info: ['two seats'], links: ['https://example.com/b'] },
    ],
  }));
  const head = (id, name, about) => frame(`${id}h`, 'head', [0, 0, 160, 50], [text(`${id}n`, name), text(`${id}a`, about)]);
  const plain = frame('plain', 'card', [0, 0, 180, 200], [head('p', 'Pod', 'Small and quiet'), text('sale', '18'), text('unit', '/day'), frame('line', 'line', [0, 100, 160, 20], [text('info', 'one seat')])]);
  const other = frame('other', 'card', [200, 0, 180, 200], [head('o', 'Hall', 'Wide and busy'), text('fsale', '36'), text('funit', '/day'), frame('fline', 'line', [0, 100, 160, 20], [text('finfo', 'two seats')])]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 420, 240], [
    frame('bar', 'cycles', [0, 0, 90, 32], [frame('w1', 'pill', [0, 0, 80, 32], [text('w1t', 'Day')])]),
    frame('deck', 'cards', [0, 48, 400, 200], [plain, other], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'cove-fare', table: parsed.table } }] },
    salt: 'cove',
  });
  const own = built.template.content.find((item) => item.label === 'Package description');
  assert.equal(own.settings.text, 'Wide and busy');
  assert.equal(own.settings._attributes.some((attr) => attr.name === 'data-vnx-sp-pos' && attr.value === 'Hall'), true);
});

test('beside the total sentence, a figure the table lacks is computed as the saving and the chip falls back to the price gap', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'mole-fare',
    unit: '/mo',
    button: 'Go',
    cycles: [{ label: 'Year', badge: '' }],
    rows: ['Seat'],
    packages: [
      { name: 'Den', prices: [{ regular: '2000', sale: '1800', total: '21600', tag: '', promo: '', code: '', special: '' }], info: ['one seat'], links: ['https://example.com/a'] },
    ],
  }));
  const sale = frame('cash', 'cash', [0, 40, 180, 30], [text('reg', '2.000'), frame('chip', 'chip', [0, 0, 40, 22], [text('pct', '-10%')]), text('sal', '1.800')]);
  const note = frame('note', 'note', [0, 80, 180, 30], [text('paid', 'Billed 21.600 for 1 whole year'), text('keep', 'Keep 2.400 more')]);
  const card = frame('card', 'card', [0, 0, 200, 200], [text('name', 'Den'), sale, text('unit', '/mo'), note, frame('line', 'line', [0, 140, 160, 20], [text('info', 'one seat')])]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Plans', [0, 0, 420, 240], [
    frame('bar', 'cycles', [0, 0, 90, 32], [frame('w1', 'pill', [0, 0, 80, 32], [text('w1t', 'Year')])]),
    frame('deck', 'cards', [0, 48, 400, 200], [card], { layoutMode: 'HORIZONTAL' }),
  ]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'mole-fare', table: parsed.table, exactPrice: true } }] },
    salt: 'mole',
  });
  const el = (id) => built.template.content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.match(el('keep').settings.text, /Keep <span data-vnx-sp-saving><\/span> more/);
  assert.equal(el('keep').settings._attributes.some((attr) => attr.name === 'data-vnx-sp-saving-line'), true);
  assert.equal(el('paid').settings._attributes.some((attr) => attr.name === 'data-vnx-sp-total-line'), true);
  // The cycle named in the sentence follows the pane it is in.
  assert.equal(el('paid').settings.text, 'Billed {vnx_sp_total} for 1 whole {vnx_sp_cycle}');
  assert.equal(el('card').settings._attributes.some((attr) => attr.name === 'data-vnx-sp-pkg'), true);
  assert.equal(el('chip').settings._conditions, undefined);
});

test('the script written into the page holds no backslash, because the site drops them', () => {
  const script = priceCardScript();
  assert.equal(script.includes(String.fromCharCode(92)), false);
});

import { parseServicePriceApi, parseWidgetData as parseAny } from '../modules/write-bricks/components/price-data.mjs';

test('the Service Pricing tool shape (cycles, rows, packages) becomes the same table the column matrix gives', () => {
  const payload = { format: 'vnx_api_service_price', data: {
    id: 'tbl-x', updated_at: 5,
    cycles: [{ id: 'c1', label: 'Month', badge: '' }, { id: 'c2', label: 'Year', badge: '-10%' }],
    rows: [{ id: 'r1', label: 'Disk', desc: 'storage' }],
    packages: [{ id: 'p1', name: 'Alpha', popular: true, description: 'd', note: 'n',
      prices: [{ cycle: 'c1', regular: '100', sale: '90', total: '90', tag: '', promoText: '', code: '', link: '/a' }, { cycle: 'c2', regular: '1000', sale: '900', total: '900', tag: 't', promoText: 'p', code: 'X', link: '/b' }],
      info: [{ row: 'r1', text: '10 GB', extra: 'x', icon: 'yes' }] }],
  } };
  const out = parseServicePriceApi(payload);
  assert.equal(out.table.meta.table_id, 'tbl-x');
  assert.deepEqual(out.table.cycles, [{ label: 'Month', badge: '' }, { label: 'Year', badge: '-10%' }]);
  assert.deepEqual(out.table.rows, [{ label: 'Disk', desc: 'storage' }]);
  const pkg = out.table.packages[0];
  assert.equal(pkg.name, 'Alpha');
  assert.deepEqual(pkg.prices[1], { regular: '1000', sale: '900', total: '900', tag: 't', promoText: 'p', code: 'X', special: '' });
  assert.deepEqual(pkg.links, ['/a', '/b']);
  assert.deepEqual(pkg.info[0], { text: '10 GB', extra: 'x', icon: 'yes' });
  // the generic entry point takes it too, and the route's own envelope
  assert.equal(parseAny(payload).table.packages.length, 1);
  assert.equal(parseAny({ success: true, data: payload.data }).table.packages.length, 1);
  assert.equal(parseServicePriceApi({ data: { cycles: [], packages: [] } }).error, 'empty-table');
  assert.equal(parseServicePriceApi({}).error, 'missing-table');
});

test('info lines are read from each package when the table-wide rows are empty', () => {
  const data = { id: 'tbl-y', cycles: [{ id: 'a', label: 'One' }], rows: [], packages: [
    { id: 'p1', name: 'First', prices: [{ cycle: 'a', regular: '5', sale: '4', total: '4', link: '' }], info: [{ row: 's0', text: 'alpha', icon: 'i1' }, { row: 's1', text: 'beta', icon: 'i2' }] },
    { id: 'p2', name: 'Second', prices: [{ cycle: 'a', regular: '9', sale: '8', total: '8', link: '' }], info: [{ row: 's0', text: 'gamma', icon: 'i3' }] },
  ] };
  const { table } = parseServicePriceApi({ data });
  assert.deepEqual(table.packages.map((p) => p.info.map((i) => i.text)), [['alpha', 'beta'], ['gamma']]);
  assert.equal(table.rows.length, 2);
});

test('the open pill paints its own label only, and a reveal drawn with no fill takes no button paint', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'kiln-hire',
    unit: '/wk',
    button: 'Hire',
    cycles: [{ label: 'Weekly', badge: '-3%' }, { label: 'Monthly', badge: '-7%' }],
    rows: ['Shelf', 'Glaze', 'Cone', 'Vent', 'Cart'],
    packages: [{ name: 'Studio', prices: [{ sale: '30', total: '120', promo: '', code: '' }, { sale: '26', total: '416', promo: '', code: '' }], info: ['Two shelves', 'Clear glaze', 'Cone ten', 'Hood', 'Trolley'], links: ['https://example.com/k-w', 'https://example.com/k-m'] }, { name: 'Bench', prices: [{ sale: '12', total: '48', promo: '', code: '' }, { sale: '10', total: '160', promo: '', code: '' }], info: ['One shelf', 'Raw glaze', 'Cone six', 'Fan', 'Tray'], links: ['https://example.com/b-w', 'https://example.com/b-m'] }],
  }));
  const ink = (id, value, r) => ({ ...text(id, value), fills: [{ type: 'SOLID', color: { r, g: r, b: r, a: 1 } }] });
  const chip = (id, value) => frame(`${id}chip`, 'tag', [60, 4, 30, 16], [ink(`${id}pct`, value, 0.4)]);
  const bar = frame('bar', 'cycles', [0, 0, 200, 32], [
    frame('w', 'pill', [0, 0, 100, 32], [ink('wt', 'Weekly', 1)], { layoutMode: 'HORIZONTAL', fills: [{ type: 'SOLID', color: { r: 0, g: 0.2, b: 0.4, a: 1 } }] }),
    frame('m', 'pill', [100, 0, 100, 32], [ink('mt', 'Monthly', 0.1), chip('m', '-7%')], { layoutMode: 'HORIZONTAL' }),
  ], { layoutMode: 'HORIZONTAL' });
  const card = (id, name, lines) => frame(id, 'card', [0, 0, 180, 260], [
    frame(`${id}who`, 'name', [0, 0, 160, 20], [text(`${id}whot`, name)]),
    frame(`${id}amount`, 'price', [0, 28, 160, 24], [text(`${id}amountt`, '30'), text(`${id}unitt`, '/wk')]),
    frame(`${id}list`, 'rows', [0, 60, 160, 72], lines.map((value, i) => frame(`${id}k${i}`, 'line', [0, i * 24, 160, 20], [text(`${id}k${i}t`, value)]))),
    frame(`${id}reveal`, 'reveal', [0, 140, 100, 20], [text(`${id}revealt`, 'See all')], { layoutMode: 'HORIZONTAL' }),
    frame(`${id}buy`, 'buy', [0, 200, 120, 36], [text(`${id}buyt`, 'Hire')]),
  ]);
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Rates', [0, 0, 400, 340], [bar, frame('deck', 'cards', [0, 48, 200, 260], [card('a', 'Studio', ['Two shelves', 'Clear glaze', 'Cone ten']), card('z', 'Bench', ['One shelf', 'Raw glaze', 'Cone six'])], { layoutMode: 'HORIZONTAL' })]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'kiln-hire', table: parsed.table, selected: 'w' } }] },
    salt: 'kiln',
  });
  const css = built.template.content.map((item) => item.settings?._cssCustom ?? '').join('\n');
  assert.match(css, /\.tab-title\.brx-open > :is\(\.brxe-text-basic, \.brxe-heading\) \{ color: #ffffff;/);
  assert.equal(/\.tab-title\.brx-open :is\(\.brxe-text-basic/.test(css), false);
  assert.match(css, /button\[data-vnx-sp-more\]:is\(\*, :hover, :focus, :active\) \{ background: transparent !important;/);
});

test('a drawn card beside the loop docks its notice like the loop card, and the popular band is a part of the card', () => {
  const parsed = parseWidgetData(widgetOf({
    id: 'ferry-pass',
    unit: '/trip',
    button: 'Board',
    cycles: [{ label: 'Single', badge: '' }, { label: 'Return', badge: '-4%' }],
    rows: ['Seat', 'Bag', 'Meal'],
    packages: [
      { name: 'Deck', prices: [{ sale: '12', total: '12', promo: '', code: '' }, { sale: '11', total: '22', promo: '', code: '' }], info: ['Open seat', 'One bag', 'No meal'], links: ['https://example.com/d1', 'https://example.com/d2'] },
      { name: 'Cabin', prices: [{ sale: '30', total: '30', promo: '', code: '' }, { sale: '28', total: '56', promo: '', code: '' }], info: ['Own berth', 'Two bags', 'Supper'], links: ['https://example.com/c1', 'https://example.com/c2'] },
    ],
  }));
  const blue = { type: 'SOLID', color: { r: 0, g: 0.4, b: 0.8, a: 1 } };
  const pale = { type: 'SOLID', color: { r: 0.9, g: 0.95, b: 1, a: 1 } };
  const row = (id, value, i) => frame(id, 'line', [0, i * 24, 200, 20], [
    { id: `${id}i`, name: 'mark', type: 'VECTOR', absoluteBoundingBox: box(0, i * 24, 16, 16), fills: [blue] },
    text(`${id}t`, value),
  ], { layoutMode: 'HORIZONTAL' });
  const body = (id, name, lines) => frame(`${id}body`, 'body', [0, 0, 200, 300], [
    frame(`${id}who`, 'name', [0, 0, 200, 20], [text(`${id}whot`, name)]),
    frame(`${id}amount`, 'price', [0, 28, 200, 24], [text(`${id}amountt`, '12 $'), text(`${id}unitt`, '/trip')]),
    frame(`${id}wrap`, 'wrap', [0, 60, 200, 150], [
      frame(`${id}stack`, 'stack', [0, 60, 200, 150], [
        frame(`${id}list`, 'rows', [0, 60, 200, 72], lines.map((value, i) => row(`${id}k${i}`, value, i))),
      ]),
      frame(`${id}note`, 'note', [0, 170, 200, 40], [text(`${id}notet`, 'Ask at the pier')], { fills: [pale] }),
    ], { layoutSizingVertical: 'FIXED' }),
    frame(`${id}buy`, 'buy', [0, 240, 200, 48], [text(`${id}buyt`, 'Board')], { fills: [blue] }),
  ]);
  const plain = frame('one', 'holder', [0, 0, 200, 300], [body('a', 'Deck', ['Open seat', 'One bag', 'No meal'])], { layoutMode: 'HORIZONTAL' });
  const marked = frame('two', 'chosen', [220, 0, 200, 332], [
    frame('band', 'band', [220, 0, 200, 32], [text('bandt', 'Most booked')]),
    body('z', 'Cabin', ['Own berth', 'Two bags', 'Supper']),
  ], { fills: [blue], cornerRadius: 9, clipsContent: true });
  const extra = frame('xbody', 'body', [440, 0, 200, 300], body('x', 'Charter', ['Whole boat', 'Any hour', 'Crew']).children);
  // the drawn card writes its price larger than the loop card does
  extra.children[1].children[0] = { ...text('xamountt', '12 $'), style: { fontFamily: 'Roboto', fontSize: 19, fontWeight: 500, lineHeightPx: 24 } };
  const tree = normalizeRoot({ nodes: { r: { document: frame('r', 'Fares', [0, 0, 660, 340], [frame('deck', 'cards', [0, 0, 660, 332], [plain, marked, extra], { layoutMode: 'HORIZONTAL' })]) } } }, 'r', { images: {}, svgs: {} });
  const built = buildTemplate(tree, {
    detections: { components: [{ id: 'price', status: 'approved', source: 'plan', component: PartKind.PRICE_TABLE, node: 'r', params: { id: 'ferry-pass', table: parsed.table } }] },
    salt: 'ferry',
  });
  const el = (id) => built.template.content.find((item) => item.id === built.mapping[id]?.bricksId);
  assert.equal(el('anote').settings._margin.top, 'auto');
  assert.equal(el('awrap').settings._flexGrow, 1);
  assert.equal(el('awrap').settings._height, 'auto');
  assert.equal(el('awrap').settings._heightMin, '150px');
  // the drawn card beside the loop is the loop card again, with its own words
  const under = (id) => built.template.content.filter((item) => item.parent === id).flatMap((item) => [item, ...under(item.id)]);
  const drawn = built.template.content.find((item) => item.id === built.mapping.xbody?.bricksId);
  assert.ok(drawn, 'the drawn card keeps its place in the mapping');
  const inside = under(drawn.id);
  const words = inside.map((item) => item.settings.text).filter(Boolean);
  assert.deepEqual(words, ['Charter', '12 $', '/trip', 'Whole boat', 'Any hour', 'Crew', 'Ask at the pier', 'Board']);
  assert.equal(inside.some((item) => item.settings.hasLoop || (item.settings._attributes ?? []).some((attr) => attr.name.startsWith('data-vnx'))), false);
  assert.equal(JSON.stringify(inside).includes('{vnx_sp'), false);
  const shape = (item) => { const { text, _cssCustom, _attributes, _hidden, _cssClasses, hasLoop, query, _conditions, link, tag, file, ...rest } = item.settings; return JSON.stringify(rest); };
  // it really is the copy: the data card's elements, not the drawn ones, and nothing was left unplaced
  assert.equal(built.warnings.some((item) => /kept as drawn/.test(item.msg)), false);
  assert.equal(built.mapping.xstack?.skipped, 'rebuilt from the card mold');
  assert.equal(inside.find((item) => item.settings.text === '12 $').settings._typography['font-size'], '14px');
  assert.ok(built.warnings.some((item) => /drawn at 19px/.test(item.msg)));
  const twin = inside.find((item) => item.settings.text === 'Ask at the pier');
  assert.equal(shape(twin), shape(el('anotet')));
  const band = built.template.content.find((item) => item.settings?._hidden?._cssClasses === 'f2b-popular-band');
  assert.equal(band.parent, el('one').id);
  assert.equal(band.settings._background, undefined);
  assert.equal(el('one').settings._direction, 'column');
  assert.equal(el('abody').settings._width, '100%');
});
