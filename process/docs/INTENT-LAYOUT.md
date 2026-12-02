# Intent layout (responsive engine, experiment on page 2)

Owner's decision 2026-11-27. This is the only responsive engine: there is no switch and no second version. Code: `process/modules/breakpoints/intent/`. The old chain (`fitSoloTemplate`, `fitFluid`, `fitAnvRemainder`, `keepPhoneWrap`, `pinStackedBasis`, row stacking by "does not fit") and its 27 tests were removed on the owner's order; new cases are added one at a time from here, each with a test whose copy is not the failing file's. What stays from before: `holdMobileBand` and `useMobileOnTablet` (copy a pasted phone frame to the bands it owns), `keepPhoneColumns`, `fluidFill`, the step values (`SPACE_STEP`, `TYPE_STEP`).

## Why

The old chain decided from the px of the 1440 frame ("the row does not fit, so it stacks"). One global rule touched every container, so each fix for one container broke another (FAQ rows stacked at 540px, steps centered, read-more button in the middle of the text).

## Conventions

1. **A container is named once, by its shape**, never by a layer name, a word, or a px of one file. `classify()` returns one of:
   - `stack` vertical Auto Layout. Nothing to do besides the guard.
   - `row` children differ and at most one is wide (icon + label, number + text). Children may shrink. It never wraps and never stacks.
   - `split` two or more wide children (>= 200px) that differ. It wraps by itself when the pieces no longer fit. A text block asks for at most 360px, a picture block for at most 480px.
   - `wrap-grid` two or more children drawn at one size (cards, >= 120px). Each card asks for its drawn width, takes the rest of the line, and the browser decides the count.
   - `scroll` slider, tab bar, or a clip frame with `overflow: auto`. Left alone.
   - `overlay` an absolute child placed by px inside a px host. `left` and `width` become a share of the host.
2. **One rule per shape.** No rule reads the window width or the sum of the children's px. A row is not turned into a column because the sum "does not fit"; a `split` or `wrap-grid` wraps because flex says so.
3. **Three zones, each with its own source.** A width a pasted frame drew keeps that frame's numbers (copied by `holdMobileBand` and `useMobileOnTablet`, which are unchanged). The open band (no frame drew it, always under the Figma frame width) takes the shape rules. At and above the Figma frame width nothing changes.
4. **The overflow guard is always on under the frame width**, because it cannot change a look that already fits:
   - `max-width: 100%` on a fixed px width (or `min(cap, 100%)` on a capped one)
   - `min-width: 0` on every flex item (a long word or fixed child no longer holds the row open)
   - `overflow-wrap: break-word` on text, `white-space: pre-wrap` where the text was `pre`
5. **Size changes run only in the open band:** a box with a drawn px height that holds text becomes `height: auto`; a picture box keeps its drawn ratio (`aspect-ratio`) and `max-width: 100%`.
6. **Open breakpoints** (no pasted frame): `stepOpenBreakpoints` gives type, padding and margin the same steps as the old chain, slider `perPage`, and a scrolling tab bar. `keepPhoneColumns` and `fluidFill` still run after the shape rules.
7. **Component contracts** (`intent/contracts.mjs`): accordion (title row never wraps, question shrinks, icon keeps its size), tab pane, slider, tabs root, form fields. Found by the class the component writes, never by a layer name. Read-more pins its toggle to the bottom (`components/readmore.mjs`).
8. **Audit, report only** (`intent/report.mjs`, `intent/audit.mjs`): after the template is pushed, `template.mjs` renders it at every audited width and lists what breaks (overflow, overlap, squeezed, clipped, tall, duplicate, restacked…) in `intent.audit.json` and the build report. Nothing is repaired from the audit and no earlier build or `history` is read (owner's decision 2026-12-01). There is no safe mode: a container that breaks stays as the rules wrote it, and the owner sees it listed.
9. **Phone frame that draws other words** (`match.mjs` `disagreeingPairs`): a paired container whose two frames share less than a third of their words keeps the desktop subtree (desktop data is the data of every breakpoint) and the shape rules; the phone subtree is not added and no pairing happens below it. An alias inside the container keeps the hand pairing.
10. **The class of every container is written to `intent.json` in the workspace** (counts and a map id to class), so a wrong class is visible and a test fixture can be built from it.

## Two ranges (owner's decision 2026-11-30)

Every width belongs to one of two ranges. Two frames (desktop + phone) are enough to cover all of them.

| range | widths | follows | what a rule may do |
|---|---|---|---|
| compact | up to 991 (tablet and below) | the phone frame (the tablet frame when one was pasted) | wrap, take the line, step type and spacing |
| wide | 992 and up (laptop, desktop, widescreen) | the desktop frame | only shrink: a row Figma drew in one line stays one line, a drawn wrap keeps its drawn count per line, a grid keeps its column count, text wraps inside its box |

Rules of the wide range (`COMPACT_MAX = 991` in `intent/index.mjs`):

- `split` / `wrap-grid`: `flex-wrap: nowrap` (drawn wrap: `flex: 0 1 calc((100% - gaps) / n)`), every piece `min-width: 0` and may shrink.
- `grid` of px tracks: the drawn column count, each track `minmax(0, Nfr)`.
- Gutter: a section whose content (widest fixed px box inside) plus two 16px gutters is wider than the window keeps 16px on both sides.
- A box pinned in a centred frame keeps its drawn size and the 16px gutter to the edge: it slides left by the missing half (`left: calc(L + 50vw - D)`), where D is its far edge's distance from the frame centre (taken from the mapping, not from a screenshot).

## Fluid between the two frames (owner's decision 2026-11-30)

`breakpoints/fluid.mjs`. A property both frames drew with a px number and a different value (type size and line height, padding, margin, gaps)
runs on a straight line from the phone number at the phone width to the desktop number at 1440 (or the frame width when it is smaller):
`calc(a + b vw)` between the two widths, the phone number under, the desktop number over. Both frames stay exact at their own width. A side
padding never drops under the 16px gutter on the way down. Only a two-frame template (desktop + phone); a pasted tablet or landscape frame draws its own numbers.

Related rules found by the proof on four sections: a picture frame wider than its clipping parent is a crop and is not clamped; a picture stretched
into its box keeps that box ratio in the wide range; cards drawn at one height stay one height on every line (`align-items: stretch`).
The audit compares pictures and line length with the reference width of the range (375 / 1440), so a crop or a long line the design itself draws is not flagged.

## The proof: 12 widths, 20 checks

`audit.mjs` renders the pushed template at `WIDTHS` = 320, 375, 540, 768, 991, 992, 1024, 1280, 1440, 1536, 1920, 2560 (every boundary of the two ranges, both sides) and names every break:

`overflow` (also a box with words that a clipping frame cuts), `overlap`, `covers`, `squeezed`, `clipped`, `tall`, `duplicate`, `restacked` (row at 1440, column in the wide range), `rewrapped` (more lines than at 1440), `edge` (text under 8px from the screen edge), `distorted` (picture out of its ratio), `enlarged` (picture shown over 1.5x its pixels), `long-picture`, `measure` (over 100 characters a line), `uneven` (two cards one size at the reference width, two sizes here; Figma's own differences are not flagged), `type-inverted` (a text smaller on a wider window).

Every finding is reported in `intent.audit.json`; none of them rewrites the layout.

Limits: a background image cannot be measured by the audit (the phone frame's art scaled over 480-991 can sit over text); the wide range assumes the frame's content is centred (the root centres its children) for the pinned-box slide.

## Tests

`process/test/intent-layout.test.mjs`. Fixtures use copy and numbers that belong to no generated file.

## Result of the check on 14 sections (2026-11-27)

Page 1 sections were rebuilt in a scratch run (since cleaned), each measured by `audit.mjs` at 375, 540, 768, 1024, 1280, 1440 and 1920. The old chain had 8 sections with issues (restacked rows, an overflow, a duplicate). The engine here has 13 with none and 1 with a 6px overflow at 1024 (the three-step section, also in the old chain).

## Limits (listed, not hidden)

- A text inside an absolute step column whose children carry a px width still pushes the page 6px at 1024 (three-step section).
- A phone-frame container that draws other words keeps the desktop content (no two-branch build): two branches would show the phone's own copy.
- Price table and comparison table have no `responsive` contract of their own; the shape rules lay them out. Tablet follows the phone frame (owner's decision).
- Widescreen is the desktop frame with `max-width` on the sections, not a scale (owner's decision).
- Horizontal scroll lists stay as the scroll component drew them (`_overflow: auto`, kind `scroll`); a phone frame that draws cards past the screen is left as drawn.

## Điện thoại bắt buộc (2026-11-30)

Mọi build đều render thêm 360x640 và 412x823 đúng cỡ màn hình (`PHONE_SCREENS` trong `intent/audit.mjs`), lưu `check.360x640.png` và `check.412x823.png` trong workspace, và báo số lỗi từng cỡ trong `phoneChecks` của kết quả build.

## Source grounded (owner's decision 2026-12-01)

A size in the template is a size Figma draws. A piece drawn HUG (`auto`) or FILL (`grow`) gets no `flex-basis` and no floor from this engine: its sizing is already in its settings. A piece drawn with a px width keeps that width as its basis and floor. No default px (the old 320 / 240 basis and the 360 / 480 floors are gone). After every build `modules/maintenance/source-check.mjs` writes `source-check.md`: every px width, height, basis or floor the Figma node does not draw, and every px basis on a HUG / FILL node. Nothing is hidden; the build result carries `sourceCheck.unsourced`.

Known change: cards drawn FILL with no phone frame no longer wrap into rows below 992px; they share the line as Figma draws it.
