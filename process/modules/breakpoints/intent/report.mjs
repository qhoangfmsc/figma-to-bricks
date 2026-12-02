// The audit renders the pushed template at every width and names what breaks. It only reports: nothing is repaired from it and nothing
// is read back by a later build (owner's decision 2026-12-01: every build is decided by Figma and the render of this build alone).
// The result goes to intent.audit.json and the build report, for the owner to read.
import { auditPage, PHONE_SCREENS, WIDTHS } from './audit.mjs';

export async function auditAndReport(ws, url, { widths = WIDTHS } = {}) {
  const result = await auditPage(url, { widths, shotDir: ws.dir });
  const total = Object.values(result).reduce((n, list) => n + list.length, 0);
  ws.writeJson('intent.audit.json', result);
  const phone = PHONE_SCREENS.map(({ width, height }) => ({ size: `${width}x${height}`, issues: (result[width] ?? []).length, shot: `check.${width}x${height}.png` }));
  return { result, total, phone };
}
