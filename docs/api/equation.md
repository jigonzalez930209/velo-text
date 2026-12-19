# Equation

LaTeX equations are typeset by **MathJax 4** (`@mathjax/src`, a mandatory runtime dependency). A single engine — `src/core/math/engine.ts` — serves the editor, validation and every exporter, on the server (Node) and in the browser alike.

## Engine — `src/core/math/engine.ts`

- `renderLatex(latex, { display? }) → MathRender` — parses once and returns `{ ok, error?, svg, mathml, widthEm, heightEm, depthEm, tree }`. Never throws; results are kept in a 256-entry LRU cache.
- `checkLatex(latex) → { ok, error? }`
- `latexToMmlTree(latex, display?)` — internal MathML tree (used for OMML). Throws on invalid TeX.
- `MATH_PACKAGES` — TeX packages enabled: `base`, `ams`, `boldsymbol`, `textmacros`, `cancel`, `color`, `mathtools`, `braket`, `cases`, `gensymb`, `upgreek`, `mhchem`.
- `MAX_LATEX_LENGTH = 2000`

The engine is **synchronous** and DOM-free (MathJax `liteAdaptor`). Glyph ranges of the New Computer Modern font are imported statically: core ranges with the engine (`src/core/math/fonts.ts`), rarely used scripts in `src/core/math/fonts-extended.ts`.

## Loading — `src/core/math/registry.ts`

Everything outside the engine reaches it through a small registry, so browser bundles can load MathJax with `import()`:

- `loadMathEngine() → Promise<MathEngine>` — loads (once) and resolves the engine.
- `mathEngine()` — the engine or `null` (never triggers a load); `requireMathEngine()` throws a clear error instead of `null`.
- `onMathEngineReady(fn)` — once, when loaded. `onMathEngineChange(fn)` — when loaded and whenever output may change (extended glyphs arrived); the editor re-renders on it.
- `loadExtendedMathFonts()` — extended glyph ranges. The engine requests them itself the first time a formula needs one; that render is not cached and listeners are notified when they arrive.

Server entry points (`velo-text`, `velo-text/backend`) import `src/public-api/eager.ts`, which loads the engine, the extended ranges and the document fonts up front. Every async exporter awaits `loadExportAssets()` (`src/export/assets.ts`).

## Public helpers — `src/core/equation`

- `validateLatex(latex) → { valid, errors }` — error codes: `required`, `too-long`, `forbidden-command` (`\input`, `\def`, `\newcommand`, `\href`, `\require`, …), `unbalanced-braces`, `unknown-command`, `parse-error` (message from the TeX parser).
- `latexToHtml(latex, { display? })` — standalone `<svg>`; invalid input renders `<span class="pde-equation-error" title="…">source</span>`; before the engine has loaded, `<span class="pde-equation-pending">source</span>`.
- `latexToMathml(latex, { display? })` — presentation MathML, or `null` if invalid or not loaded yet.
- `latexToPlainText(latex)` → `$latex$`
- `equationCss` — styles for `.pde-equation`, `.pde-equation--block`, `.pde-equation-error`, `.pde-equation-pending`.
- Schema validator: structural LaTeX checks by default; `validateDocument(doc, { latexParse: true })` adds the MathJax parse (warning `latex-parse-skipped` if the engine is not loaded).

## Exporters

| Format | Implementation | Output |
|---|---|---|
| PDF | `export/pdf/equation.ts` (`parseMath`) | MathJax SVG outlines converted to PDF path operators (`MathBox.vector`) |
| DOCX | `export/docx/omml.ts` (`latexToOmml`) | Native OMML: `m:f`, `m:sSup`/`m:sSub`, `m:rad`, `m:nary`, `m:d`, `m:m`, `m:acc`, … |
| ODT | `export/odt/formula.ts` | `Object N/content.xml` MathML formula objects, `draw:frame` as-char sized by LibreOffice; `<mstyle mathsize>` follows the preceding text size |

Invalid LaTeX never aborts an export: PDF draws the source text and reports `pdf-latex-invalid`; DOCX/ODT write `$source$`. PDF also reports `pdf-latex-unmapped-char` for formula text it cannot encode.

## Nodes

`InlineEquationNode` (`type:"equation"`, `latex`, `display?`) and `EquationBlockNode` (`type:"equation-block"`), factories `createEquation`/`createEquationBlock`, validated in `validator.ts`, rendered in `editor-web/view` and `export/*`.
