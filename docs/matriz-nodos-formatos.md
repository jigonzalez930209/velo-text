# Node × format matrix (`v1.3.0`)

Product columns: **Web + PDF + ODT + DOCX**. This table is the source of truth for “what ships”.

| Nodo / feature | Web (editor) | PDF | ODT | DOCX | Notas |
|---|---|---|---|---|---|
| paragraph | ✅ | ✅ | ✅ text:p | ✅ w:p | alineación, indent, style preservado |
| heading h1-h6 | ✅ (menú + outline) | ✅ size | ✅ text:h | ✅ w:pStyle Heading{n} | outline + TOC |
| quote | ✅ | ✅ italic | ✅ Quotation | ✅ w:pStyle Quote | alineación |
| list ordered/unordered | ✅ nested + Tab/Shift+Tab | ✅ •/1./nested | ✅ text:list | ✅ w:numPr | nested preservado en DOM |
| task list (`checked`) | ✅ checkbox interactivo | ✅ vector square/check | ✅ | ✅ | undo/redo + sync |
| table (merge/split, span, header, repeat) | ✅ colSpan/rowSpan, Tab nav, resize por grilla, repeat UI | ✅ fill/borde continuo en rowSpan | ✅ table:covered-table-cell | ✅ w:vMerge/gridSpan | `core/model/table-grid` |
| columns | ✅ `.pde-columns`, gapUm UI | ✅ celdas lado a lado | ⚠️ table-like | ⚠️ w:tbl | `createColumns` |
| image block PNG | ✅ resize (nw/se), align, replace, caption vivo | ✅ XObject + downscale | ✅ draw:image | ✅ wp:inline | 96 dpi de µm |
| image block JPEG | ✅ | ✅ DCT passthrough | ✅ | ✅ | — |
| image block WebP | ✅ | ✅ decoded | ✅ | ✅ as PNG | — |
| image block SVG | ✅ sanitized | ✅ vector | ✅ | ✅ as PNG | No filters, patterns or embedded bitmaps |
| inline-image | ✅ dims preservadas | ⚠️ | ⚠️ | ⚠️ | — |
| variable `{{path}}` | ✅ chip editable + live preview | ✅ materialized | ✅ | ✅ | valueType preservado |
| variable \| format / fallback ?? | ✅ Intl | ✅ text | ✅ | ✅ | locale explícito |
| repeat rows | ✅ popover UI | ✅ clonado | ✅ | ✅ | límite 1000 |
| conditional (`#if` / `else`) | ✅ editable + popover | ✅ pruned | ✅ | ✅ | evaluator sandboxed |
| loop (`#each` / `empty`) | ✅ editable + popover | ✅ expanded | ✅ | ✅ | límite 1000 |
| code-block | ✅ editor código/lenguaje/números | ✅ syntax highlight | ✅ | ✅ | 9 lenguajes |
| callout | ✅ variante/título + body editable | ✅ accent bar | ✅ | ✅ | info/tip/warning/danger/note |
| table-of-contents | ✅ config + links navegables | ✅ links + outline | ✅ index pre-filled | ✅ TOC field | H1–H6 + anidados |
| section-break | ✅ orientación + numeración | ✅ MediaBox por sección | ✅ master pages | ✅ sectPr | — |
| header / footer (`page.headerFooter`) | ✅ diálogo H/F | ✅ `{{pageNumber}}`/`{{totalPages}}` | ✅ live fields | ✅ PAGE/NUMPAGES | first / odd-even |
| footnote-ref + `footnotes` | ✅ popover + lista al pie | ✅ numeradas por ref | ✅ text:note | ✅ footnotes.xml | customMark o auto |
| page-break | ✅ | ✅ | ✅ | ✅ w:br page | — |
| horizontal-rule | ✅ | ✅ | ✅ | ✅ w:pBdr | — |
| marks bold/italic/underline/strike/code | ✅ toggle off en `code` | ✅ OFL/mono | ✅ estilos reales | ✅ w:rPr | — |
| color/background/font/size | ✅ Office palette + Clear | ✅ `/rg` + OFL TTF | ✅ | ✅ | selection preservada |
| link | ✅ popover con Unlink/title/error | ✅ `/URI` allowlist | ✅ text:a | ✅ w:hyperlink | http/https/mailto/# |
| hard-break | ✅ | ✅ | ✅ | ✅ w:br | — |
| equation inline | ✅ MathJax SVG | ✅ vector outlines | ✅ MathML object | ✅ OMML `m:oMath` | MathJax 4 |
| equation block | ✅ display + `label` | ✅ centered | ✅ MathML object | ✅ `m:oMathPara` | inline ↔ block editable |
| toolbar icons SVG | ✅ currentColor | — | — | — | `src/assets/icons` |

✅ = producto en v1.3.0 · ⚠️ = limitado / fallback · ❌ = fuera de 1.x
