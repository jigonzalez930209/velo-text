# Roadmap

This is the **product** plan. For comprehensive architecture and step-by-step task specifications, see [Feature Specifications & Detailed Roadmap](./feature-specifications.md). Status is honest against the code: `[x]` shipped · `[~]` partial · `[ ]` not started.

We are on **`1.3.0`** (minor release focused on usability, editing fidelity, table merge/split on both axes, and full editor support for every v1.2.0 block).

## Shipped through `1.3.0`

**Core.** Versioned JSON AST, operations, normalize (including `callout`/`conditional`/`loop`), canonical hash, history (pre-burst typing coalescing fix), schema + validator (including `colSpan`+`rowSpan` overlap checks and LaTeX parsing via MathJax 4).

**Editor.** `contenteditable` host with caret preservation across renders, IME, expanded paste allowlist + internal fragments + image paste, tables (cells, merge/split on both axes via `core/model/table-grid`, grid-aware resize, Tab/Shift+Tab navigation + auto-row, template `repeat` UI), columns (gap UI, image align), images (`nw`/`se` resize, live caption, align, replace), LaTeX via MathJax 4 (inline ↔ block conversion, labels, SVG in editor, vector PDF, OMML in DOCX, MathML in ODT), four themes.

**Rich & Template Blocks (full editor + PDF/DOCX/ODT parity).** `code-block` (9 languages, line numbers, editor popover), `callout` (5 variants + title), `task-list` (interactive checkboxes with undo), `table-of-contents` (depth/leader config, nested headings, click navigation), `section-break` (orientation + page numbering + page preview), `footnote-ref` + `footnotes` (editor popover + bottom list), `conditional` (`#if`/`else` editable), `loop` (`#each`/`empty` editable), `page.headerFooter` dialog, and H1–H6 in menus and outline.

**Usability (track A — all `[x]`).** Command palette and slash menu, selection bubble (also inside tables and columns, inline link input), variable/link popovers (live preview, unlink, validation errors), find/replace (cursor-aware, multi-hit highlight, Escape/Enter, all block types), template preview, outline, image-as-product, page preview, autosave/restore hooks, keyboard/`?` sheet (safe while typing) and narrow viewport.

**Runtime deps.** Pinned **MathJax 4** only (`@mathjax/src`, `@mathjax/mathjax-newcm-font`, `@mathjax/mathjax-mhchem-font-extension` `4.1.3`), enforced by `check:deps`. Lazy-loaded in browser bundles; eager in Node.

**Export.** `exportDocument` for **PDF, ODT, and DOCX**, including `w:vMerge`/`table:covered-table-cell` and continuous PDF `rowSpan` fills/borders.

**Hosts.** Vanilla / React / Vue / Svelte / Angular / Astro samples. No framework in the core package.

## Next (1.x backlog)

1. **Office CI** — open/save golden ODT and DOCX with system LibreOffice on CI runners.
2. **SVG filters** — shadows and blur, pattern fills and embedded bitmaps when exporting SVG images.
3. **Real PG / S3 in CI** — optional job with `pg` and fake S3 in the workflow.

## Later (2.x / out of 1.x)

| Item | Why it waits |
| --- | --- |
| CRDT / comments / track changes | Second source of truth; breaks the single-AST rule |
| Import arbitrary DOCX/ODT | Inverse of export; unbounded surface |
| Plugin marketplace / AI | Out of core scope |
