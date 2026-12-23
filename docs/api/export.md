# Export

`src/export/xml/writer.ts` — `XmlWriter` (escape, `declaration`, `open`/`selfClose`/`close`, `toBytes`).

`src/export/zip/*` — `crc32`, `ZipWriter` (STORE mandatory, DEFLATE optional via `deflate.ts`), `build()` → `Uint8Array`.

`src/export/layout/*` — `units` (µm), `text` (`breakLines`, `getFontMetrics`), `pagination` (`paginateDocument` widows/orphans, diagnostics), `buildLayout`.

`src/export/pdf/writer.ts` — `PdfWriter` (`layout-pages.ts`, `stream.ts`, `assemble.ts`, `pdf-model.ts`). Tables: contiguous cell rects (row height from layout). Images: XObjects, `align`; next to text in a cell or a column they keep the written order.

`src/export/images/` — `prepareExportImages` (downscales PNG to its size on the page), `encodePng`, `toPng`.

`src/export/images/webp/` — `decodeWebp`: lossy, lossless, transparency, first frame of animations.

`src/export/images/svg/` — `loadSvg` parses an SVG into a scene, with its text as outlines; `rasterize` turns it into pixels. In PDF, `src/export/pdf/svg-form.ts` writes the scene as vectors when it can.

These image modules are internal: the exporters call them.

`src/export/odt/writer.ts` / `src/export/docx/writer.ts` — ODT/DOCX packages via `exportDocument`.

`src/export/index.ts` — `exportDocument({ document, data, format, sink, assets, options })` with `format: "pdf" | "odt" | "docx"`.

Guide: [Export](/guide/export). The short form: [`render`](/api/render).
