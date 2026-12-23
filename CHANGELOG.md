# Changelog

All notable changes follow [Keep a Changelog](https://keepachangelog.com/) and [SemVer](https://semver.org/).

## [Unreleased]

### Documentation
- Whole site reviewed for 1.4: new pages for the command line and the short API reference; images, templates, export, security, roadmap and the node × format matrix rewritten; the site shows this changelog.
- Corrected: `registerFormatter`, `registerNodeType` and `registerPlugin` only store definitions. Templates, validation and exports do not use them yet.
- New example: `examples/render.mjs`.

## [1.4.0] — 2026-12-23

Minor release: write documents in Markdown, from code, the command line or an AI agent, and get finished PDF, Word and ODT files.

### Added
- **Markdown in, document out**: `toPdf`, `toDocx`, `toOdt` and `render` (`velo-text/render`) take Markdown or a `PortableDocument` plus data. `markdownToDocument` (`velo-text/markdown`) also feeds the editor. Mistakes are reported with their line number, and `MissingDataError` lists every missing value at once.
- `inspectTemplate`: the data and images a template needs, with sample data.
- **CLI**: `velo-text init`, `render`, `inspect` and `mcp`.
- **MCP server** (`velo-text mcp`, no new dependencies) to write templates once (`save_template`) and then only pass the values (`fill_template`), plus `list_templates`, `inspect_template`, `create_document` and `get_syntax_guide`. Supports protocol 2026-07-28 and the earlier versions, and is confined to `--root`.
- **SVG and WebP images on the server**, with no browser and no new dependencies. PDF keeps SVG as vectors; Word gets a PNG at full detail.
- **Skill** rewritten around tasks, with a one-page syntax guide; it is also installed in `.claude/skills`.
- Templates: `{{#if}}` inside a line may wrap variables, links and marks; variables work in link targets, headers and footers; `{{itemIndex}}` in repeated table rows.

### Changed
- `velo-text` without a command prints the help instead of installing the skill (`velo-text skill` still does).
- **DOCX and ODT look like the PDF**: tables have borders, header fill, column widths and repeated header rows; body text is Arial (it was the application default, usually Times); headings, and in ODT paragraphs, keep their alignment.
- PDF: formulas have no box around them.
- PDF: long tables repeat their header on every page; space above headings, which never end a page alone; quotes are indented with a bar; wrapped list and callout lines align with their text; headings and header cells honour `align`.

### Fixed
- **Dates without a time were printed one day early** west of UTC: `"2026-12-23"` is now a calendar day.
- PDF: a table right after columns drew its first row off the page.
- PDF: hard line breaks were ignored in paragraphs; lists inside callouts were dropped; ordered lists in columns were all numbered 1.
- DOCX: SVG and WebP images came out as a gray dot, and WebP left an undeclared file in the package.
- SVG path arcs were drawn as straight lines.
- PDF: in columns and table cells, images were drawn over the text; now one goes below the other, undistorted.
- DOCX/ODT: documents with large images failed with "Maximum call stack size exceeded".
- DOCX: adjacent tables merged into one.
- ODT: horizontal rules printed `---`.
- Repeated table rows: lists, links and conditions inside a cell see the item, and copies get unique ids.
- Editor: left-aligned table headers stay left-aligned.
- `inspectVariables` finds variables inside callouts, columns, conditions, loops, links and footnotes.

## [1.3.1] — 2026-12-20

### Fixed
- **Table `repeat.templateRowId` preserved and self-healed**: `normalizeDocument` now remaps `repeat.templateRowId` when canonicalizing table row IDs, and both `normalizeDocument` and `renderTemplate` automatically repair stale `templateRowId` references (e.g. documents saved by `1.3.0`) by locating the row containing `${alias}.*` variables.
- **Variable marks preserved in repeat rows and editor round-trip**: `renderTemplate` keeps `marks` (`fontSizePt`, `bold`, `color`, …) when resolving variables inside repeated table rows and links, and the editor wraps variable spans with their marks so round-tripping through `domToAst` no longer strips font size or styles.
- **Dark-mode floating menus & popovers**: `placeOverlay` propagates the active `data-pde-theme` attribute to menus portaled into `document.body`, and `editor-chrome.css` explicitly binds surface, text, border, and control colors inside floating menus/popovers to theme tokens so controls like "Repeat rows" remain legible in dark themes.

## [1.3.0] — 2026-12-20

Minor release focused on editing reliability, usability, complete interactive support for v1.2.0 blocks, and finishing both-axis table cell merging/splitting without breaking `1.x` compatibility.

### Added
- **Merge and split table cells on both axes**: "Merge and split cells" menu in the table bar merges the selected range, merges right/down, and splits merged cells back into a grid. Edge merge buttons are disabled cleanly and no-op merges never pollute undo history.
- `core/model/table-grid`: resolves a table into a rows × columns grid (HTML semantics) with span-aware merge, split, and row/column insert and delete.
- **Span-aware table `Tab` / `Shift+Tab` navigation** in the editor (appends a blank row when tabbing past the last cell), and **`Repeat rows (template)`** popover in the table bar.
- **Full interactive editing for v1.2.0 blocks**:
  - `code-block`: popover to edit code (`Tab` inserts 2 spaces), language (9 languages), line numbers toggle, and copy button.
  - `callout`: popover to switch variant (`info`, `tip`, `warning`, `danger`, `note`) and edit/toggle title while body remains editable.
  - `task-list`: creatable from palette/menus; checkboxes sync reliably to AST with undo/redo.
  - `table-of-contents`: config popover (`maxDepth` 1–6, `leaderStyle`), nested heading scanning (columns, callouts, tables), and clickable jump navigation.
  - `section-break`: popover for orientation (`portrait`/`landscape`) and page-number restart; respected in `page-preview`.
  - `footnote-ref` & `document.footnotes`: `commands.insertFootnote`, edit/delete popover (including `customMark`), and a rendered footnotes list at the bottom of the editor.
  - `conditional` (`#if`/`else`) & `loop` (`#each`/`empty`): clickable header bar to edit expression/path/alias and toggle `else`/`empty` branches; bodies are directly editable.
  - `page.headerFooter`: `editor.openHeaderFooterDialog()` for left/center/right zones, different first page, and odd/even pages.
  - **Headings H4–H6** in menus, command palette, and outline (`getOutline()` now returns levels 1–6 and traverses callout/conditional/loop).
- **Clipboard & image UX**: `copy`/`cut` write `application/x-pde-fragment`, image paste via `onImageFile`, expanded HTML paste allowlist (headings 4–6, `pre`, `del`, `hr`, `aside`, `sup`, `sub`, `figure`, `img`, safe inline styles), inline link input in selection bubble, live image caption updates, L/C/R alignment and Replace button in image popover, Clear/Default button in Office color palette, and expanded font size options (8–48pt).
- Playground seed showcases merged table cells, `code-block`, `callout`, `task-list`, `table-of-contents`, `footnote-ref`, `conditional`, and `loop`.

### Fixed
- **Undo/redo typing coalescing**: `History.push()` now preserves the pre-burst snapshot instead of overwriting it, so Undo reverts the whole typing burst.
- **Nested list DOM corruption**: `domToAst` removes nested `<ul>/<ol>` from the cloned element instead of mutating the live DOM.
- **Table cell inline text duplication**: direct inline elements (`<strong>`, `<a>`, …) in `<td>`/`<th>` are no longer pushed twice during parsing.
- **Duplicate block IDs on native `Enter` split**: `domToAst` deduplicates repeated `data-node-id` values.
- **Silent metadata loss on DOM round-trip**: preserves `TableNode.repeat`, `ColumnsNode.gapUm`, `ParagraphNode.style`, `EquationBlockNode.label`, `LinkNode.title`, `InlineImageNode.widthUm`/`heightUm`, `VariableNode.valueType`, and `HeadingNode`/`QuoteNode` `align`.
- **Caret preservation across `s.render()`**: saves and restores caret position during undo/redo, block operations, and lazy MathJax re-renders.
- **Table merge/split edge cases**: right-to-left move order in `deleteGridRows` (2+ `rowSpan` origins), validator rejects `colSpan` overlapping `rowSpan` carry slots, grid-aware column resize handles when row 0 is merged, `table-ui` cell lookup & insert-after-span, rectangular drag-selection in header/first column, and pure helpers `insertRowAfter`/`setCellSpan`/`getNextCell`.
- **Exports**: PDF `rowSpan` cells inherit origin fill and omit internal horizontal borders; DOCX writes `w:vMerge` continuation cells; ODT writes `table:covered-table-cell`; image alignment inside table cells is saved and respected in PDF.
- **Keyboard & overlays**: `?` no longer blocks typing inside `contenteditable` (and shortcuts/find listeners attach once); `Tab`/`Shift+Tab` nests/unnests list items; `toggleMark("code")` unwraps existing `<code>`; escape hatch for `contenteditable="false"` atomic blocks at document edges; `normalizeDocument` and `nesting.ts` recurse into `callout`/`conditional`/`loop`.
- **Find & Replace**: single Replace targets `cursor`, multi-hit highlighting within the same block, `Escape`/`Enter`/`Shift+Enter`, and traversal of `code-block`, `callout`, `conditional`, `loop`, and `footnotes`.
- **Link, Equation, Variable & Toolbar**: Link popover unwraps the exact `<a>` (no `clearFormat()`), adds `title`, inline URL errors, `Enter`/`Escape`; Equation editor avoids focusing hidden textarea in Preview, honors inline ↔ block conversion when editing, adds `label`, and click-outside dismiss; Variable popover live-updates preview, shows validation errors, adds `Delete`/`Enter`/`Escape`; Selection bubble works inside tables and columns (inline marks only) with `strike`, `code`, and `aria-pressed`; Toolbar color/highlight preserve selection, toggle between palettes, fix `Strikethrough` pressed state, keep innermost styles, and reset font/size selects; `size-picker` closes on `Escape`; `nw` image resize handle widens when dragged left (and defers undo snapshot past drag threshold); drag handles can drop at index 0 and respect nested containers.

## [1.2.0] — 2026-12-19

Integrates the `dev` branch (archived as tag `archive/dev`) and brings every new block to all four outputs: editor, PDF, DOCX and ODT.

### Added
- **Running headers and footers** (`page.headerFooter`): left/centre/right zones, different first page, different even pages, `{{pageNumber}}`, `{{totalPages}}`, `{{documentTitle}}`, `{{date}}`. Page numbers are live fields in DOCX (`PAGE`/`NUMPAGES`) and ODT.
- **Sections** (`section-break`): per-section size, margins, orientation and page-number restart (DOCX section properties, ODT master pages).
- **Table of contents** (`table-of-contents`): PDF with links and outline; DOCX `TOC` field and ODT index, both pre-filled with linked titles and page numbers; live list in the editor.
- **Footnotes** (`footnote-ref` + `document.footnotes`): numbered 1, 2, 3 by first reference in every format, custom marks, notes keep links and marks (DOCX `footnotes.xml`, ODT `text:note`).
- **Code blocks** with built-in syntax highlighting (TS/JS, HTML, CSS, JSON, SQL, Python, Bash), line numbers.
- **Callouts** (info, tip, warning, danger, note), **task lists** (`checked`), clickable **PDF links** with a protocol allowlist (http, https, mailto).
- **Template conditionals** (`conditional` block and inline `{{#if}}…{{else}}…{{/if}}`) with a sandboxed expression evaluator (no `eval`), and **`loop` blocks** (`path`, `alias`, `<alias>Index`, `emptyChildren`, limit 1000). Both expand at any depth (callouts, columns, table cells, loops, footnotes).
- DOCX/ODT honour the document's page size, margins and orientation.
- ODT: every text mark (bold, italic, underline, strike, code, colour, size) is a real style; headings, quotes and lists are declared styles.
- `tokenizeCode`, `tokenizeLine`, `highlightCodeToHtml`, `THEME_COLORS` in the public API.

### Fixed
- PDF: ordered lists counted `1.` for every item; nested lists were dropped (`pdf-skip-nested-list` is gone); inline `code` was bold instead of monospace.
- DOCX lists use real Word numbering (each list restarts, nested levels); links have relationships (they were broken references).
- ODT page breaks (`text:page-break` is not ODF and was ignored).
- Editor: typing re-parsed the DOM and destroyed code blocks, callouts, task states, sections, TOC and template blocks; links with unsafe targets are no longer rendered with an `href`.
- `validateDocx` read only the first 8 KB of the package and confused numbering ids with relationship ids.

## [1.1.0] — 2026-12-18

### Breaking
- **Runtime dependency added: MathJax 4** (`@mathjax/src`, `@mathjax/mathjax-newcm-font`, `@mathjax/mathjax-mhchem-font-extension`, all `4.1.3`). The package is no longer zero-dependency; `check:zero-deps` is replaced by `check:deps` (pinned MathJax allowlist).
- `latexToHtml` now returns MathJax SVG instead of `<sup>`/`.pde-frac`/`.pde-sqrt` markup; those CSS classes were removed from `equationCss`.
- `validateLatex` reports real TeX parse errors (`unknown-command`, `parse-error`, …); unknown commands are no longer accepted.
- PDF diagnostic `pdf-latex-unmapped` is replaced by `pdf-latex-invalid`; `MathBox` gains `vector`/`error` and no longer uses Helvetica/Symbol runs for math.

### Added
- LaTeX equations typeset by MathJax 4 in one isomorphic, synchronous engine (`src/core/math`) used by the editor, validation and all exporters, on server and client: AMS environments, matrices, `cases`, `\mathbb`/`\mathcal`/`\mathfrak`, `\ce{}` (mhchem), `\color`, `\cancel`, stretchy delimiters
- PDF: equations drawn as vector glyph outlines (identical to the editor rendering)
- DOCX: native, editable Word equations (OMML) — `latexToOmml`
- ODT: embedded MathML formula objects, editable in LibreOffice Math. The MathML is adapted to LibreOffice's importer (single `<mrow>`, fences for `cases`/matrices, mhchem arrows and subscripts, `\binom`, accents, `\mathbb`/`\mathcal`/`\mathfrak` as Unicode letters), verified by rendering with LibreOffice 26.2
- DOCX/ODT: mhchem arrows mapped from MathJax private-use glyphs to standard Unicode; `\mathbb`, `\mathcal`, `\mathbf`… keep their style in OMML (`m:scr`/`m:sty`)
- `renderLatex`, `checkLatex`, `latexToMathml`, `MATH_PACKAGES` in the public API
- Equation dialog shows the TeX error live and refuses to insert invalid LaTeX
- CLI `npx velo-text@beta skill` / `pnpx velo-text@beta skill` installs the agent skill into `.cursor/skills` and `.agents/skills`
- Four document faces (Velo Sans / Serif / Mono / Display): same TTF in the editor and PDF FontFile2
- Lazy loading in the browser: MathJax, extended glyph ranges and the OFL font bytes load with `import()`, so bundlers split them out (editor initial chunk ≈ 180 KB instead of ≈ 26 MB). Equations show their source until MathJax arrives, then re-render. Server entries stay eager and synchronous. New: `loadMathEngine`, `onMathEngineReady`, `onMathEngineChange`, `loadExtendedMathFonts`, `loadDocumentFonts`, `documentFontsLoaded`, `loadExportAssets`
- `validateDocument(doc, { latexParse: true })` parses formulas with MathJax (default stays structural)
- PDF diagnostic `pdf-latex-unmapped-char`: formula text the PDF cannot encode (e.g. CJK in `\text{}`)
- ODT keeps `marks.fontSizePt` on text and formulas follow the size of the text before them
- Text width uses a precomputed OFL metrics table (`src/fonts/ofl-metrics.ts`, checked against the fonts at build time)

### Fixed
- DOCX `docProps/core.xml` declares the `xsi` namespace; ODT `content.xml`/`meta.xml` declare `table`/`meta` namespaces (strict XML parsers rejected them)
- Inline equations keep `display` when the editor re-reads the DOM
- `\label` no longer fails (TeX state is reset per formula)
- DOCX: the body of `∑`/`∫` ends at the next relation (`∑ xᵢ = 5` keeps `= 5` outside)
- Equation dialog inserted at the start of the document instead of the caret (typing in the dialog moved the selection); its TeX error was only visible in the Preview tab
- DOCX: `\lim`, `\sin`, `\max`, `\log`… are written as `m:func` (name + argument), as Word does; LibreOffice nested them wrongly before. `\mathbb`/`\mathcal`/`\mathfrak`/`\mathbf` letters are written as Unicode math letters (ℝ 𝓛 𝔤 𝐯), so readers that ignore `m:scr`/`m:sty` still show them
- Math engine was rebuilt on every uncached render (and re-registered MathJax's document handler each time)
- ODT formulas were scaled to an estimated frame size, shrinking short formulas; LibreOffice now sizes the frame (and `MathBaselineAlignment` is set)
- Schema validator: `\definecolor` is no longer mistaken for `\def`, escaped `\{`/`\}` no longer count as braces; inline and block equations share one rule set

### Changed
- Package root has `browser` and `node` conditions: bundlers get the lazy entry (`dist/public-api/index.js`), Node gets `dist/public-api/node.js` (MathJax and fonts loaded eagerly)
- `ensureDocumentFonts(doc)` returns a `Promise` (it loads the font bytes first when needed)
- Toolbar and table chrome wrap instead of nested horizontal scroll
- Chrome metrics via `--pde-icon-size` / `--pde-control-size` (default 16px / 28px); hosts override on `[data-pde-theme]`
- Table/column chrome docks in the main toolbar when present; row/column ops and row height are dropdowns
- Table styles flyout: look icons and grid presets in one horizontal pad, `|` between the two groups
- Office theme + standard palette for text, highlight, and cell fill; PDF cell fills encode as `#hex` (no `rgb()` tokens)














## [1.0.4] - 2026-09-04

### Added
- 

## [1.0.3] - 2026-09-03

### Added
- 

## [1.0.2] - 2026-09-02

### Added
- 

## [1.0.1] - 2026-08-31

### Added
- 

## [1.0.0] - 2026-08-30

### Added
- 

## [1.0.0-beta.8] - 2026-08-29

### Added
- 

## [1.0.0-beta.7] - 2026-08-29

### Added
- 

## [1.0.0-beta.6] - 2026-08-29

### Added
- 

## [1.0.0-beta.5] - 2026-08-28

### Added
- 

## [1.0.0-beta.4] - 2026-08-28

### Added
- 

## [1.0.0-beta.3] - 2026-08-28

### Added
- 

## [1.0.0-beta.2] - 2026-08-28

### Added
- 

## [1.0.0-beta.1] - 2026-08-28

### Added
- 

## [1.0.0-beta.0] - 2026-08-28

First public **beta** on npm (`velo-text@beta`). Treat it as a trial API: layout, editor chrome, and export can still change before 1.0.0.

### Added
- npm package surface: `files`, `exports` (including `./themes/*` and `./backend`), `publishConfig.tag` `beta`, GitHub Action **Publish npm** (`NPM_TOKEN` secret)
- Playground in VitePress (`docs:dev` → `/playground/`); framework samples (Vanilla, React, Vue, Svelte, Angular, Astro)
- PDF **keep-together**: images, table rows, and lines move to the next page instead of being split; images scale to the usable page
- Overlay menus: `placeOverlay` keeps dropdowns inside the viewport (right-side icons open to the left)
- Editor page preview pushes blocks that would straddle a page band
- `History` drives editor undo; paste goes through `handlePaste`; shortcuts via `attachInputPipeline` (`nativeTyping`)
- Table **row height** drag (`heightUm`) and a table actions button beside the table
- Image **align** (`left`/`center`/`right`) on `ImageBlockNode`
- PDF: contiguous table rows; PNG **area-average downscale**
- Playground, examples, and HTTP API export **PDF, ODT, and DOCX**
- `scripts/soak.js`; property tests in CI

### Changed
- Version scheme jumps from `0.1.0` to `1.0.0-beta.0` for a named public trial
- Source files capped at **250 lines** where split
- Table cell alignment (`setAlign`) targets the cell paragraph

### Fixed
- Toolbar dropdowns inheriting VitePress muted colors (looked disabled)
- Menus clipped by `backdrop-filter` / overflow when still inside the toolbar
- Typing in table cells; column resize; image resize box
- PDF table row gaps

## [0.1.0] - 2026-08-27

### Added
- Phase 0–12 initial implementation — Hito A/B/C verticals:
  - Core: PortableDocument envelope, 8 block + 5 inline nodes + equations, factories with injected `IdGenerator`/`Clock`
  - Schema: JSON Schema `schemas/portable-doc-v1.json`, validator with JSON Pointer, canonical `sha256`
  - Normalize: idempotent merge of adjacent texts, table repair
  - Operations: insert/delete/split/join, selection mapping, `History` with coalescing
  - Template: lexer/parser for `{{path | format ?? "fallback"}}`, safe `safeResolve` (blocks `__proto__`), formatters `currency`/`date`/`number`, repeat rows with alias
  - Equation: simple LaTeX subset (`\frac`, `\sqrt`, `^/_`, greek) via `src/core/equation`, atomic nodes, export fallback `$latex$`
  - Icons: 28 inline SVGs via `currentColor` (`src/assets/icons`), recolorable via CSS
  - Editor: `contenteditable` reconciler, `MutationObserver`, IME, `beforeinput` pipeline, keyboard shortcuts, Tab tables, clipboard allowlist (1 MB), a11y toolbar nav & contrast
  - Assets: sniff (PNG/JPEG/WebP/SVG), dimensions, SHA-256, `AssetStore` dedupe/GC, S3 SigV4 presigned URLs
  - Layout: units (µm/pt/twip/EMU), greedy line break, pagination with widows/orphans, diagnostics, deterministic hash
  - Export: `XmlWriter`, `ZipWriter` STORE (+ DEFLATE optional), `PdfWriter`, `OdtWriter`, `DocxWriter`, `exportDocument` pipeline, validators `validatePdf/Odt/Docx`
  - Adapters: `postgres-contract` (jsonb + `001_init.sql`, optimistic concurrency, idempotency, keyset pagination), `s3-compatible`
  - Themes: 4 presets (`light-neutral`, `light-warm`, `dark-slate`, `dark-contrast`) + `themes/components.css`
  - Tests: unit + 99 conformance fixtures × 3 formats, 33 fixtures, golden sample `tests/conformance/golden`, visual HTML `tests/visual/snapshots`
  - CI: `pnpm` 11.24.0, `.github/workflows/ci.yml`, `check:types`/`circular`/`fixtures`/`smoke`/`fuzz`/`benchmark`
  - Docs: `docs/api-report.md`, `docs/threat-model.md`, `docs/perf-budgets.md`, `docs/release-checklist.md`, `docs/matriz-nodos-formatos.md`

### Security
- HTML paste allowlist, `javascript:` blocked, SVG sanitization, Zip bomb limits, S3 scoped keys, tenant isolation

[1.0.0-beta.1]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.0-beta.1
[1.0.0-beta.3]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.0-beta.3
[1.0.0-beta.4]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.0-beta.4
[1.0.0-beta.5]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.0-beta.5
[1.0.0-beta.6]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.0-beta.6
[1.0.0-beta.7]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.0-beta.7
[1.0.0-beta.8]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.0-beta.8
[1.0.0]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.0
[1.0.1]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.1
[1.0.2]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.2
[1.0.3]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.3
[1.0.4]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.0.4
[1.1.0]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.1.0
[1.2.0]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.2.0
[1.3.0]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.3.0
[1.3.1]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.3.1
[1.4.0]: https://github.com/jigonzalez930209/velo-text/releases/tag/v1.4.0
[Unreleased]: https://github.com/jigonzalez930209/velo-text/compare/v1.4.0...HEAD
