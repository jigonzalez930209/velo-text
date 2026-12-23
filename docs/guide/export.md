# Export

> For most uses the [short API](/guide/render) is enough: `toPdf`, `toDocx`, `toOdt`. This page is for sinks, strictness and PDF details.

There is **one PDF constructor**: `exportPdf` in `src/export/pdf/export-pdf.ts` (`PdfWriter` → `buildPdfPages` → `assemblePdf`). No DOM.

| Host | Must call |
| --- | --- |
| Playground preview iframe + download | `previewPdf` (same as `exportPdf` + `PDF_FILL_OPTIONS`) |
| HTTP API (`handlePdfExportJson`) | `exportPdf` + `PDF_FILL_OPTIONS` |
| `exportDocument({ format: "pdf" })` | wraps `exportPdf` |

Same `document` + `data` + `assets` + `clock` → **same bytes**. Do not layout PDF in the editor with a second paginator.

ODT and DOCX go through `exportDocument`: the template first, then their writer. They share the look of the PDF, but Word and LibreOffice break lines and pages on their own ([matrix](/matriz-nodos-formatos)).

```ts
import { previewPdf, exportDocument, PDF_FILL_OPTIONS } from "velo-text";

const { bytes, diagnostics, pages } = await previewPdf({
  document,
  data,
  assets, // id → { mediaType, data: Uint8Array }
});

await exportDocument({ document, data, format: "odt", sink, options: { deterministic: true } });
```

Editor **page chrome** (`setPagePreview`) uses `pdfPageMetrics` / `buildPdfPages` for paper size and page count. It is not a second PDF engine. The pixel-true preview is the `previewPdf` iframe.

## Options

`exportDocument` and `exportPdf` are strict by default: an invalid document or a missing value throws.

| Option | Default | |
| --- | --- | --- |
| `options.strict` | `true` | `false` goes on after errors and reports them in `diagnostics` |
| `options.missingVariable` | `"error"` | `"empty"` or `"keep"` |
| `clock` | now | Fix it to get the same bytes every time |

## Pipeline (PDF)

```
PortableDocument → validate → renderTemplate → PdfWriter (buildPdfPages + images + assemble)
```

Page size and margins: `document.page` (same MediaBox). Unmarked text uses Standard-14 Helvetica + Symbol. The four document faces **Velo Sans, Velo Serif, Velo Mono, Velo Display** (`DOCUMENT_FONTS`) share one generated TTF between editor `@font-face` and PDF `/FontFile2`. Marks `color`, `fontSizePt`, bold/italic, underline/strike, and highlight paint in the content stream. Images: PNG is downscaled to its size on the page, JPEG goes in as it is, WebP is decoded and SVG is drawn as vectors. More in [Images](/guide/assets).

> **Document fonts:** `createEditor` injects `ensureDocumentFonts`. `commands.setFontFamily("Velo Serif")` (aliases: `sans-serif`, `serif`, `monospace`, `cursive`) selects a face that PDF embeds. Unknown families still fall back to Helvetica (`pdf-font-family-ignored`). ODT/DOCX keep the family name for the host app to resolve.

CI compares a raster of page 1 (`pdftoppm`, `pnpm run test:pdf-pages`) against `tests/visual/pdf-pages/`. That tool is not a client dependency.

## ODT / DOCX

| Format | MIME |
| --- | --- |
| ODT | `application/vnd.oasis.opendocument.text` |
| DOCX | `application/vnd.openxmlformats-officedocument.wordprocessingml.document` |

### Same document, three formats

Every block is written natively in each format, with one shared presentation (`export/rich-style.ts`) and one numbering (`export/layout/document-outline.ts`):

| Block | PDF | DOCX | ODT |
| --- | --- | --- | --- |
| Headers / footers | drawn per page | `header*.xml` / `footer*.xml`, `PAGE` / `NUMPAGES` fields | master page zones, `text:page-number` / `text:page-count` |
| Section break | new page size / orientation | `w:sectPr` per section | page layout + master page per section |
| Table of contents | links + outline | `TOC` field, pre-filled | `text:table-of-content`, pre-filled |
| Footnotes | bottom of the page | `footnotes.xml` | `text:note` |
| Lists / tasks | counted, nested | `numbering.xml` (each list restarts) | list styles |
| Code block | mono, coloured | one coloured paragraph per line | coloured spans |
| Callout | tinted band | shaded one-cell table | shaded table cell |
| Table | borders, header fill, header on every page | `w:tbl`, repeated header row | table styles, `table:table-header-rows` |
| Formula | vector outlines | Word equation (OMML) | LibreOffice formula (MathML) |
| SVG / WebP | vectors / pixels | PNG | original file |
| Link | URI annotation | external relationship | `text:a` |

TOC page numbers in DOCX/ODT come from the PDF pagination; Word and LibreOffice can refresh them. Links other than `http:`, `https:` and `mailto:` are written as plain text everywhere.

LibreOffice inserts a hidden blank page when a section restarts at an odd page number on an even physical page, so its page-count field can read one more than the pages it prints. Word and WordCraft count correctly.

## ZIP

Internal `ZipWriter`: CRC-32, local headers, central directory, EOCD. STORE required; DEFLATE optional (`deflate.ts`).

See `src/export/pdf/*`, `src/export/odt/*`, `src/export/docx/*`, `src/export/images/*`.
