// Horizontal overflow of THIS build's render: detect, judge (intended or not), find the cause from the element's computed properties, and say the
// remedy. Nothing here reads an older build or another section: the evidence is the page just pushed and the element itself.
//   detect  : a width where the page is wider than the window, and the outermost elements past the edge
//   judge   : an element inside a scroller is intended when it is one item among several that each fit the scroller (slider, tab bar) or a track
//             with several columns (a table row). A single leaf wider than the scroller's visible width is not a list: it only makes the scroll, so it is a defect
//   cause   : fixed px width that does not shrink / fixed px width wider than its parent / pinned (absolute) / text that will not wrap
//   remedy  : shrink, cap at 100%, or only report (pinned boxes belong to the engine's pinned rules; text needs a typography setting)

// Pure: one element descriptor -> { intended, cause, remedy }. remedy = Bricks settings to write, or null when it is report-only.
export function judge(d) {
  // a bare line of text is never the item of a slider or a tab bar (those are boxes with children): when it sits past the edge it is the cause
  if (d.scrollerClient > 0 && !d.hasText && (d.width <= d.scrollerClient + 1 || d.childCount >= 2)) return { intended: true, cause: 'scroller', remedy: null };
  if (d.position === 'absolute' || d.position === 'fixed') return { intended: false, cause: 'pinned', remedy: null };
  if (/^(nowrap|pre)$/.test(d.whiteSpace) && d.hasText) return { intended: false, cause: 'text-nowrap', remedy: null };
  const inFlex = /flex/.test(d.parentDisplay ?? '');
  if (inFlex && d.flexShrink === 0 && d.width > 0 && d.parentWidth > 0 && d.width > d.parentWidth - 1) {
    return { intended: false, cause: 'fixed-no-shrink', remedy: { _flexShrink: 1 } };
  }
  if (d.width > 0 && d.parentWidth > 0 && d.width > d.parentWidth + 1 && (d.maxWidth === 'none' || parseFloat(d.maxWidth) > d.parentWidth)) {
    return { intended: false, cause: 'wider-than-parent', remedy: { _widthMax: '100%' } };
  }
  return { intended: false, cause: 'unknown', remedy: null };
}

// In the page: the outermost elements (their parent is not past the edge too) that stick out of the window at this width.
function collect(windowWidth) {
  // visible width of the nearest ancestor that really scrolls sideways (0 when none)
  const scroller = (el) => { for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) { const c = getComputedStyle(a); if (/(auto|scroll)/.test(c.overflowX) && a.scrollWidth > a.clientWidth + 1) return a.clientWidth; } return 0; };
  const past = (el) => { const r = el.getBoundingClientRect(); return r.right > windowWidth + 1 || r.left < -1; };
  const live = (el) => { const d = getComputedStyle(el).display; return d !== 'none' && d !== 'contents'; };
  const out = [];
  for (const el of document.querySelectorAll('[id^=brxe-]')) {
    if (!live(el) || !past(el)) continue;
    const up = el.parentElement?.closest('[id^=brxe-]');
    if (up && live(up) && past(up)) continue;
    const c = getComputedStyle(el), r = el.getBoundingClientRect(), pr = (el.parentElement ?? el).getBoundingClientRect();
    out.push({
      id: el.id.replace(/^brxe-/, ''), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width),
      position: c.position, maxWidth: c.maxWidth, flexShrink: parseFloat(c.flexShrink), whiteSpace: c.whiteSpace,
      hasText: (el.innerText ?? '').trim().length > 0 && el.children.length === 0, parentDisplay: getComputedStyle(el.parentElement ?? el).display,
      parentWidth: Math.round(pr.width), scrollerClient: scroller(el), childCount: el.children.length,
    });
  }
  return { docWidth: document.documentElement.scrollWidth, offenders: out };
}

// Render the page at each width. Returns [{ width, docWidth, over, offenders: [{ ...descriptor, intended, cause, remedy }] }].
export async function diagnoseOverflow(url, widths, { height = 900, prepare = null } = {}) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  const result = [];
  try {
    for (const width of widths) {
      const page = await browser.newPage({ viewport: { width, height } });
      await page.goto(url, { waitUntil: 'networkidle' });
      if (prepare) await prepare(page, width);
      const found = await page.evaluate(collect, width);
      await page.close();
      const offenders = found.offenders.map((d) => ({ ...d, ...judge(d) }));
      result.push({ width, docWidth: found.docWidth, over: found.docWidth > width, offenders });
    }
  } finally {
    await browser.close();
  }
  return result;
}

// What to report and what to write: unintended offenders only, one line each, remedies deduplicated per element.
export function plan(result) {
  const byId = new Map();
  const lines = [];
  for (const row of result) {
    for (const o of row.offenders.filter((x) => !x.intended)) {
      lines.push({ width: row.width, id: o.id, cause: o.cause, remedy: o.remedy });
      if (o.remedy) byId.set(o.id, { ...(byId.get(o.id) ?? {}), ...o.remedy });
    }
  }
  return { lines, fixes: [...byId].map(([id, settings]) => ({ id, settings })) };
}
