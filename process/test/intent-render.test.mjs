import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitIntent } from '../modules/breakpoints/intent/index.mjs';
import { findIssues, snapshotInPage, WIDTHS } from '../modules/breakpoints/intent/audit.mjs';

// The contract in a real browser: fixtures (copy and sizes that belong to no generated file) are drawn from their Bricks settings,
// the intent rules are applied, and the page is measured at every width. A fixture that breaks at any width fails the change.
const FRAME = 1280;
const el = (id, parent, name, settings = {}, text) => ({ id, parent, name, settings, ...(text && { text }) });
const FIXTURES = {
  'card grid': [
    el('root', 0, 'section', { _display: 'flex', _direction: 'column', _width: '100%', _padding: { top: '24px', right: '24px', bottom: '24px', left: '24px' } }),
    el('row', 'root', 'block', { _display: 'flex', _direction: 'row', _columnGap: '24px', _width: '1160px' }),
    ...['c1', 'c2', 'c3', 'c4'].flatMap((id) => [
      el(id, 'row', 'block', { _display: 'flex', _direction: 'column', _width: '270px', _height: '180px', _flexShrink: 0 }),
      el(`${id}t`, id, 'text-basic', {}, 'Quản trị hệ thống theo dõi 24 giờ mỗi ngày'),
    ]),
  ],
  'text beside picture': [
    el('root', 0, 'section', { _display: 'flex', _direction: 'column', _width: '100%' }),
    el('hero', 'root', 'block', { _display: 'flex', _direction: 'row', _columnGap: '48px', _width: '1100px' }),
    el('copy', 'hero', 'block', { _display: 'flex', _direction: 'column', _width: '520px' }),
    el('h', 'copy', 'heading', { _width: '520px' }, 'Tiêu đề dài của một khối giới thiệu dịch vụ quản trị'),
    el('art', 'hero', 'block', { _width: '500px', _height: '420px' }),
    el('img', 'art', 'image', {}),
  ],
  'question row': [
    el('root', 0, 'section', { _display: 'flex', _direction: 'column', _width: '100%' }),
    el('item', 'root', 'block', { _display: 'flex', _direction: 'column', _width: '1000px' }),
    el('title', 'item', 'block', { _display: 'flex', _direction: 'row', _justifyContent: 'space-between', _cssClasses: 'accordion-title-wrapper' }),
    el('q', 'title', 'text-basic', { _width: '900px' }, 'Sự cố nào là khẩn cấp và thời gian xử lý được tính từ lúc nào?'),
    el('plus', 'title', 'icon', { _width: '24px', _height: '24px', _flexShrink: 0 }),
  ],
  'long word in a fixed box': [
    el('root', 0, 'section', { _display: 'flex', _direction: 'column', _width: '100%', _padding: { top: '24px', right: '24px', bottom: '24px', left: '24px' } }),
    el('box', 'root', 'block', { _display: 'flex', _direction: 'column', _width: '700px', _height: '200px' }),
    el('t', 'box', 'text-basic', { _width: '640px' }, 'Địa-chỉ-rất-dài-không-có-khoảng-trắng-để-ngắt-dòng-trên-màn-hình-hẹp-abcdefghijklmnop'),
  ],
};

const SIDES = (b) => (b ? `${b.top ?? 0} ${b.right ?? 0} ${b.bottom ?? 0} ${b.left ?? 0}` : '');
function html(template) {
  const kids = (id) => template.content.filter((e) => e.parent === id);
  const style = (e) => {
    const s = e.settings;
    const d = [];
    if (s._display) d.push(`display:${s._display}`);
    if (s._direction) d.push(`flex-direction:${s._direction}`);
    if (s._width) d.push(`width:${s._width}`);
    if (s._height) d.push(`height:${s._height}`);
    if (s._columnGap) d.push(`column-gap:${s._columnGap}`);
    if (s._justifyContent) d.push(`justify-content:${s._justifyContent}`);
    if (s._padding) d.push(`padding:${SIDES(s._padding)}`);
    return d.join(';');
  };
  const node = (e) => {
    const tag = e.name === 'image' ? 'img' : e.name === 'heading' ? 'h2' : e.name === 'text-basic' ? 'p' : 'div';
    // Bricks writes flex-shrink in a class rule, so an id rule of the engine beats it (an inline style would not)
    const cls = `${e.settings._cssClasses ?? ''}${e.settings._flexShrink != null ? ` fs-${e.id}` : ''}`;
    const inner = e.text ?? kids(e.id).map(node).join('');
    const attrs = tag === 'img' ? ' src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt=""' : '';
    return `<${tag} id="brxe-${e.id}" class="${cls}" style="margin:0;${style(e)}"${attrs}>${tag === 'img' ? '' : inner}</${tag}>`;
  };
  const base = template.content.filter((e) => e.settings._flexShrink != null).map((e) => `.fs-${e.id}{flex-shrink:${e.settings._flexShrink}}`).join('');
  const css = base + template.content.map((e) => e.settings._cssCustom ?? '').join('\n');
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body{margin:0}${css}</style></head><body>${node(template.content[0])}</body></html>`;
}

async function audit(template) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  const out = {};
  try {
    for (const width of WIDTHS.filter((w) => w < FRAME)) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.setContent(html(template));
      out[width] = findIssues(await page.evaluate(snapshotInPage)).filter((i) => i.kind !== 'restacked');
      await page.close();
    }
  } finally { await browser.close(); }
  return out;
}

for (const [name, content] of Object.entries(FIXTURES)) {
  test(`render contract: ${name} breaks at no width`, async () => {
    const without = { content: structuredClone(content) };
    const before = Object.values(await audit(without)).flat().length;
    const fitted = { content: structuredClone(content) };
    fitIntent(fitted, { frameWidth: FRAME });
    const after = await audit(fitted);
    const bad = Object.entries(after).filter(([, list]) => list.length).map(([w, list]) => `${w}px: ${list.map((i) => `${i.kind} ${i.id}`).join(', ')}`);
    assert.deepEqual(bad, [], `before the rules: ${before} issue(s)`);
  });
}

test('render contract: where the drawn widths fit, the rules leave every drawn width as it was', async () => {
  const { chromium } = await import('playwright');
  for (const name of ['card grid', 'text beside picture']) {
    const fitted = { content: structuredClone(FIXTURES[name]) };
    fitIntent(fitted, { frameWidth: 2284 }); // the viewport below is under the frame, so the rules are on
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1920, height: 900 } });
      await page.setContent(html(fitted));
      const drawn = fitted.content.filter((e) => /^c\d$|^copy$|^art$/.test(e.id));
      for (const e of drawn) {
        const w = await page.evaluate((id) => document.getElementById(`brxe-${id}`).getBoundingClientRect().width, e.id);
        assert.equal(Math.round(w), parseInt(e.settings._width, 10), `${name}: ${e.id}`);
      }
    } finally { await browser.close(); }
  }
});
