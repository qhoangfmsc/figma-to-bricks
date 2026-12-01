// Component contracts (D). A component carries its own responsive rule in its own file (`responsive` on the component module,
// components/accordion.mjs, tabs.mjs, carousel.mjs, form.mjs). The shape rules of this engine never touch what a component owns.
// This file only collects those rules and writes them under the Figma frame width, so the frame itself is never touched.
// Read-more pins its toggle in components/readmore.mjs and the comparison table fits its tablet in compare-table.mjs, at build time.
import { COMPONENTS } from '../../write-bricks/components/index.mjs';

const TEXT = new Set(['text-basic', 'heading', 'text-link']);

export function componentContracts(template, cap) {
  const content = template.content ?? [];
  const under = `@media (max-width: ${cap}px)`;
  const kids = new Map();
  for (const e of content) {
    if (!kids.has(e.parent)) kids.set(e.parent, []);
    kids.get(e.parent).push(e);
  }
  const byId = new Map(content.map((e) => [e.id, e]));
  const ctx = {
    byId: (id) => byId.get(id),
    kids: (e) => kids.get(e.id) ?? [],
    holdsText: (e, depth = 0) => depth < 5 && (TEXT.has(e.name) || (kids.get(e.id) ?? []).some((c) => ctx.holdsText(c, depth + 1))),
  };
  const contracts = Object.values(COMPONENTS).flatMap((c) => c.responsive ?? []);
  for (const e of content) {
    for (const contract of contracts) {
      if (!contract.match(e)) continue;
      // `selector` lets a rule reach children that Bricks builds from a query loop: a loop child has no css of its own, its host has.
      for (const { id, tag, body, selector } of contract.rules(e, ctx)) {
        const s = (byId.get(id).settings ??= {});
        const marker = `/*i:c:${tag}:${id}*/`;
        if (!String(s._cssCustom ?? '').includes(marker)) s._cssCustom = [s._cssCustom, `${marker} ${under} { ${selector ?? `#brxe-${id}`} { ${body} } }`].filter(Boolean).join(' ');
      }
    }
  }
}
