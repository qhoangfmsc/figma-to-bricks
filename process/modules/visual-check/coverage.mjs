// Coverage: every text Figma draws in a frame must be visible in the template rendered at that frame's width.
// Source = the frame's tree.json (visible TEXT nodes). Evidence = the rendered page of this build (innerText of the template root, which leaves out
// display:none). No history, no layer names. A frame that lost content (a desktop box hidden at the phone width with no phone element) is reported here
// even when every box that WAS built matches.
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

// Visible text of a Figma tree: hidden nodes and their children are left out, and so are texts exported as a picture (icon fonts have `svg`).
export function figmaTexts(tree) {
  const out = [];
  (function walk(n) {
    if (n.visible === false) return;
    if (n.type === 'TEXT') {
      const text = norm(n.text?.characters ?? n.characters);
      if (text && !n.svg) out.push({ node: n.id, text });
      return;
    }
    (n.children ?? []).forEach(walk);
  })(tree);
  return out;
}

// Figma texts that the rendered text does not hold. `rendered` is the page text (a string).
export function missingTexts(texts, rendered) {
  const page = norm(rendered);
  return texts.filter((t) => !page.includes(t.text));
}

// The rendered text of the template root at one width. Playwright lives in process/, headless only.
export async function renderedText(url, width, rootId, { height = 900 } = {}) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: Math.round(width), height } });
    await page.goto(url, { waitUntil: 'networkidle' });
    return await page.evaluate((id) => (document.getElementById(id) ?? document.body).innerText, rootId);
  } finally {
    await browser.close();
  }
}

// One frame: { total, missing: [{ node, text }] }.
export async function frameCoverage({ tree, url, rootId }) {
  const texts = figmaTexts(tree);
  const rendered = await renderedText(url, tree.box.w, rootId);
  return { total: texts.length, missing: missingTexts(texts, rendered) };
}
