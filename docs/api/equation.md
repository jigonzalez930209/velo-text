# Equation

LaTeX equations are typeset by **MathJax 4** (`@mathjax/src`, a mandatory runtime dependency). A single engine — `src/core/math/engine.ts` — serves the editor, validation and every exporter, on the server (Node) and in the browser alike.

## Engine — `src/core/math/engine.ts`

- `renderLatex(latex, { display? }) → MathRender` — parses once and returns `{ ok, error?, svg, mathml, widthEm, heightEm, depthEm, tree }`. Never throws; results are kept in a 256-entry LRU cache.
- `checkLatex(latex) → { ok, error? }`
- `latexToMmlTree(latex, display?)` — internal MathML tree (used for OMML). Throws on invalid TeX.
- `MATH_PACKAGES` — TeX packages enabled: `base`, `ams`, `boldsymbol`, `textmacros`, `cancel`, `color`, `mathtools`, `braket`, `cases`, `gensymb`, `upgreek`, `mhchem`.
- `MAX_LATEX_LENGTH = 2000`

The engine is **synchronous** and DOM-free (MathJax `liteAdaptor`). All glyph ranges of the New Computer Modern font are imported statically (`src/core/math/fonts.ts`), so there is no lazy `import()` or network access in either environment.

## Public helpers — `src/core/equation`

- `validateLatex(latex) → { valid, errors }` — error codes: `required`, `too-long`, `forbidden-command` (`\input`, `\def`, `\newcommand`, `\href`, `\require`, …), `unbalanced-braces`, `unknown-command`, `parse-error` (message from the TeX parser).
- `latexToHtml(latex, { display? })` — standalone `<svg>`; invalid input renders `<span class="pde-equation-error" title="…">source</span>`.
- `latexToMathml(latex, { display? })` — presentation MathML, or `null` if invalid.
- `latexToPlainText(latex)` → `$latex$`
- `equationCss` — styles for `.pde-equation`, `.pde-equation--block`, `.pde-equation-error`.

## Exporters

| Format | Implementation | Output |
|---|---|---|
| PDF | `export/pdf/equation.ts` (`parseMath`) | MathJax SVG outlines converted to PDF path operators (`MathBox.vector`) |
| DOCX | `export/docx/omml.ts` (`latexToOmml`) | Native OMML: `m:f`, `m:sSup`/`m:sSub`, `m:rad`, `m:nary`, `m:d`, `m:m`, `m:acc`, … |
| ODT | `export/odt/writer.ts` | `Object N/content.xml` MathML formula objects, `draw:frame` as-char |

Invalid LaTeX never aborts an export: PDF draws the source text and reports `pdf-latex-invalid`; DOCX/ODT write `$source$`.

## Nodes

`InlineEquationNode` (`type:"equation"`, `latex`, `display?`) and `EquationBlockNode` (`type:"equation-block"`), factories `createEquation`/`createEquationBlock`, validated in `validator.ts`, rendered in `editor-web/view` and `export/*`.
