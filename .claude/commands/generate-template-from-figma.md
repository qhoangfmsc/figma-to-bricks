---
description: One Figma frame -> one Bricks template. Desktop is required. Tablet, Mobile and Widescreen are optional. No WordPress page.
argument-hint: --desktop <url> [--widescreen <url>] [--tablet <url>] [--landscape <url>] [--mobile <url>]
---

Build **one template** for: $ARGUMENTS

The owner attaches the template in Bricks. A page is several of these templates. Split the Figma tree into sections in chat, then run this command once per section.

Reply in Vietnamese. Short. Do the step, then stop. Do not recap these rules. Do not guess a missing link, alt, FAQ answer, or tab pane.

## Eight steps

The engine stays these eight. Chat only gates them.

1. fetch
2. tree
3. detect — name regex (`tab`, `menu`, `nav`, `button`) is a hint. Shape plus the frame picture is the evidence. Layer names are not reliable.
4. export
5. build
6. push
7. verify
8. summary

`read` runs 1–3 and decide. It does not build. `build` runs 4–8, after the owner confirms. Recheck of a pasted Figma link happens inside `build`, before export.

## 1. Liên kết

Desktop is required and needs `node-id`. Widescreen, Tablet portrait, Mobile landscape, Mobile portrait are optional and are not discovered.

If any optional slot is absent from the message, ask once, in one line, which of those four links they have. Wait. A "không" is a blank slot. Do not invent a URL. Do not start `read` before that answer.

Every `read` starts a new template in a new folder `history/{timestamp}-{name}/` (`runs/` and `notes/` inside). Nothing from an older folder is used: no plan, choice, override or detection status. To make a template again, run `read` again; never reuse an old workspace.

Pre-flight: `.env` has `FIGMA_TOKEN`, `WP_URL`, `WP_USER`, `WP_PASSWORD`, `MCP_TOKEN`. That `WP_URL` is the site. The run creates the template there. No upload confirmation. Playwright is headless on this machine. No browser window.

Then run:

`node process/template.mjs read --desktop "<url>" [--widescreen "<url>"] [--tablet "<url>"] [--landscape "<url>"] [--mobile "<url>"]`

A link changed after this read makes the plan stale. Read again. Do not build on the old read.

## 2. Ảnh, nhận dạng, tín hiệu — rồi mới plan

`read` writes `look.png` (Figma's render of the section), `look.json` (the signals), and a `plan.md` that says it is not ready. Do not point the owner at that file yet. Do not build in the same turn.

Read `look.png`. For every group write `{ "node", "kind", "selected", "children", "see" }`. `kind` is a key of `PartKind` in `process/modules/recognize-parts/kinds.mjs`, or `block`. `selected` is the chosen node, or `""`. `children` uses the part ids of that kind in the same file, each a node id or `null`. A null part does not cancel the group. A part id is not a `kind`. `see` is one sentence. Do not measure pixels. Do not copy the signal's kind unless the picture shows that kind. The working rules are `process/docs/recognition.md`.

Write that list to `look-ai.json` in the desktop workspace, then:

`node process/template.mjs look --desktop "<url>" --ai "<workspace>/look-ai.json"`

That rewrites `plan.md`. Each component then has the picture, the reading, the signal, and one conclusion. The same kind is built. A different kind is `drop` and stays a block. A picture group with no signal stays a block. A plan whose Chứng cứ says the reading is missing is not the plan to confirm.

Order when reading the picture: `repeats[]` (same child shape), then `look.png`, then a layer name. Compare picture and tree the way a Figma hover does: the selected layer is the box on the canvas. A row that shares a child shape is one component even when the layer is `Frame 12` or `Service Card`. A name match the picture contradicts does not stay as that component. Do not edit the rule in this run.

Point to `plan.md` only after `look` says `ready: true`. Then stop.

During this run, do not edit `process/` or the theme, not even when a build fails or a frame looks wrong. The code stays fixed so that a hundred files run the same way. The chat decides with data only: `look-ai.json`, `choices.json`, `overrides.json`, and `aliases` in `responsive.json`. Every component the picture names on the desktop frame is built on every breakpoint frame, with the same params. The code pairs the nodes of two frames by what they draw (images, texts), never by layer name, because the layer names are not reliable. A pair the code cannot find is a decision for the chat: write the `aliases` entry (variant node id -> desktop node id) in `responsive.json`, then build again. When a miss comes from the code (a rule that does not exist, a setting Bricks 1.12.3 does not have, a pair no alias can fix), do not patch it. Write it as one line under `## Lỗi do code (không sửa trong lúc generate)` at the end of `plan.md` (build writes the ones it finds itself between `<!-- code-notes -->` markers), add it to `notes/gaps.md` of the session (`history/{timestamp}-{name}/notes/`), and finish the template with what the code can do. Say the miss in the final report. A group the rules are unsure about stays a question in `plan.md`. A rule change is a later task the owner asks for, with a test whose copy is not the failing file's. Build creates the template on `WP_URL` without an upload confirmation. Never write Bricks theme styles. CSS loading stays External files.

The file, in this order:

- Title, frame name, width. Then `Gộp` with each pasted variant and its width, or omit that line.
- `Xác nhận: không`. The line does not block the upload.
- **Chứng cứ.** The section picture, then for each component: AI reading, tree signal, conclusion. `drop` and `attach` on a key line are already the enum. Copy them. A blank part line of an agreed component stays keep.
- **Loại Template.** One line `` `type:<node>`: section ``. section, header, footer, popup, content, archive, search, or error. A sure header, footer, or popup is already filled. A weak guess stays section and the line above says why.
- **Component Detected.** One numbered block per plain block: kind, Figma link, then `Kết quả mong muốn` (`expect:<id>`). A component the owner keeps or drops is under **Cần User quyết định**: `Quyết định dựng <loại>` (`part:<id>`), then the same kết quả line. A value Figma drew is filled. A value Figma does not have is `[Chưa có value]`. `note:plan` is under **Kết quả cần đạt được**. Tabs and tab-switch still list every pane.
- **Chưa chắc** and **Nhóm lặp** only when a row is not already inside a section above.
- `Sửa:` only when the owner already typed one. Blank means keep the values shown.

A new `read` keeps typed values and resets `Xác nhận` to `không`.

Every part under **Cần User quyết định** has a line `Quyết định` (`part:<id>`) that starts as `Đồng ý`. The owner who only sets `Xác nhận: có` agrees with everything in the plan. A sentence that says no ("không", "bỏ", "đừng dựng") is drop. Any other note on that line is applied by its meaning, or asked back when it cannot be mapped. The code keeps the words as typed; the chat maps them to the enum.

Blank stays the safe default. Never invent content. The owner writes any words. Before build, read `plan.md` and write `choices.json`. Map each sentence to one enum in `process/modules/missing-content/choices.mjs` by what it means. `part` and `guess` are keep or drop: "xóa", "bỏ", "đừng dựng" are drop. A blank line is the default, not a sentence. A blank price id or compare id is not that default: ask for the id and do not build. The drawn words are not the table. Do not add those words to the code. A sentence you cannot map is a question in the same turn. Do not edit `process/` because the words differ. A Figma link in a field is read again and reduced to the part the question asked for. A tab bar still in that read, or two item groups of the same size, stops the run. A miss during the run goes to `notes/gaps.md` of the session (`history/{timestamp}-{name}/notes/`).

## 3. Build

Read `plan.md`. Parse the `` `key`: value `` lines. Blank stays the default. Do not wait for an upload confirmation. The template is created on `WP_URL`. Apply `Sửa:` when it is not blank: `detections.json` with `source: "ai"` and a cite that exists in `tree.md`, or `overrides.json` with a `reason` quoting them. Do not add a name regex for this file.

`node process/template.mjs build --desktop "<url>" --answers '<json>'`

Sign-off is `owner (chat)`. Then look at `verify.figma.png`, `verify.png`, and `verify.diff.png` for each frame. One wrong component: fix that detection and build this template once more. Then stop.

**Content coverage (every frame), automatic.** `build` checks that every text Figma draws in a frame is visible in the render at that frame's width (`[<frame> coverage @<w>px] N/M texts visible`). A breakpoint frame that lost content is a severe miss, not a style gap: `build` tries `whole: true` on that variant by itself (the frame is built by itself, not paired), keeps it only when the frame shows more text and no other frame shows less, and otherwise puts the file back. The result has `remedies` (what was tried, kept or not) and `contentLost` (frames still lacking text). Report both. A non-empty `contentLost` means the template is NOT done: say so first, with the node list from `verify*.md`, and write the cause in `notes/gaps.md`. Never report a template with `contentLost` as finished. `aliases` do not help once a group is cut for other words.

**Horizontal overflow (every build, automatic, owner's standing rule 2026-12-01).** After the push `build` renders the template at 10 widths (320 to 1440), judges every element past the edge (a slider, tab bar or table that scrolls on purpose is intended and left alone; a bare line of text or a single box wider than the scroller that holds it is a defect), names the cause from the element's computed properties and, when the cause is clear (fixed width that does not shrink, fixed width wider than its parent), writes the remedy into `overrides.json` with a reason, builds again and keeps it only when fewer unintended overflows remain. Pinned boxes and no-wrap text are named, not rewritten. The result has `overflow.remaining` and `overflow.repairs`: report both. When `remaining` is not empty say "tràn ngang ở <w>px" first, name the node, its Figma size and the template value. The evidence is this build's render only: no older build, no other section, no case library. Every remedy the tool wrote is a deviation from Figma and goes into the final report.

Report: title, `Mở template trong Bricks` (`builderUrl`), one line per frame (`lệch N%` and the review notes), `Template đã nằm trong Bricks. Bạn tự gắn nó vào trang.`, designer list. No page assemble. The template is on the site in `WP_URL`. Do not offer a second upload to another site.

## Bảng giá

Một section có bảng giá (thẻ gói cộng hàng chu kỳ) làm theo [process/docs/PRICE-TABLE.md](../../process/docs/PRICE-TABLE.md), không tự nghĩ cách khác. Điều kiện tiên quyết: bố cục và kiểu giống Figma, dữ liệu luôn động (đổi bảng trên server thì giá, % giảm, tiết kiệm, danh sách, gói và chu kỳ nổi bật đổi theo; ô dữ liệu nào thiếu thì giao diện vẫn đúng Figma).

Trước khi build: nhìn `look.png` và liệt kê từng thành phần (tên gói, mô tả, giá gốc, giá bán, chip % của gói, câu tổng, tiết kiệm, danh sách, hộp lưu ý, nút, gói nổi bật, pill chu kỳ, chip % của tab, nhãn nổi bật của tab) cùng nguồn của nó (dữ liệu, tính từ dữ liệu, hoặc Figma theo tên gói), rồi báo cho chủ trước khi build. Sau khi build: bấm từng tab chu kỳ ở từng khung và đối chiếu số với bảng dữ liệu, chụp cả trang để so Figma. Một biến thể không dựng được bằng dữ liệu hay case có sẵn là lỗi do code: ghi vào `plan.md` và `notes/gaps.md` of the session (`history/{timestamp}-{name}/notes/`), không vá tay.

## Nguồn Figma: lấy trước, kiểm sau

Source grounded: mọi giá trị trong template phải đến từ Figma. Không tự đặt `width`, `height`, `flex`, `flex-basis` hay số px nào. Chỉ breakpoint và tỉ lệ co là ngoại lệ.

1. **Lấy giá trị trước khi chỉnh.** Trước khi viết một dòng vào `overrides.json`, `aliases`, `look-ai.json` hoặc `choices.json`, đọc node đó trong `tree.md` và chép đúng giá trị Figma vẽ, đủ ba kiểu: `HUG` = `auto`, `FILL` = grow, `FIXED` = đúng số px. `reason` ghi node và dòng đã đọc. Figma có `HUG` thì không đi tìm một số px.
2. **Kiểm lại sau build.** Đối chiếu giá trị trong template (`bricks.json`, `_cssCustom`) với `tree.md`. Số nào template có mà Figma không vẽ (ví dụ `flex: 0 1 320px` cho cột `w HUG`) là lỗi: sửa theo Figma, hoặc nếu code tự thêm thì ghi vào `notes/gaps.md`.
3. **Không im lặng.** Mọi giá trị khác Figma (không có nguồn, hoặc Bricks không làm đúng được) phải nằm trong báo cáo cuối: node, giá trị Figma, giá trị template, lý do. Không có dòng này thì coi như template khớp Figma.

## Pixels

The one responsive engine is `process/modules/breakpoints/intent/` (`process/docs/INTENT-LAYOUT.md`), called from `process/modules/build-steps/05-build.mjs`. A pasted frame keeps its own numbers. Every container is named once by its shape (stack, row, split, wrap-grid, grid, scroll, overlay) and gets one rule for the widths no frame drew; a row wraps by itself, it is not turned into a column by a px sum. A pasted phone frame holds until 768, and through 991 when there is no tablet frame. After the push the template is rendered at seven widths and a container that breaks falls back to one column. Do not patch `bricks.json`.

Values come from the Figma attributes. The picture decides what a group is. The tree supplies the numbers. Components follow `process/modules/write-bricks/components/README.md` and `CATALOG.md`. Another file with the same crop is `sources` at that breakpoint. A crop that moves keeps that frame's own element.
