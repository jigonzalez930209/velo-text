---
name: velo-text
description: >-
  Create PDF, Word (DOCX) and LibreOffice (ODT) files from Markdown and data with
  velo-text: invoices, reports, letters, contracts, certificates, any document with
  tables, images, LaTeX formulas, page numbers or {{variables}}. Also covers the
  velo-text library itself: web editor (createEditor, mountVanillaEditor),
  PortableDocument model, templates, themes, plugins, server export and storage.
  Use when the user wants to generate a PDF, DOCX or ODT, fill a document template
  from JSON, embed a document editor, or mentions velo-text or portable-doc.
---

# velo-text

Markdown + data → PDF, DOCX, ODT. Node >= 18, or the browser. MathJax is the only dependency.

## Pick the path

| The user wants | Do this |
| --- | --- |
| A finished file, now | CLI below, or the MCP tools if they are available: `create_document`, or `save_template` + `fill_template` for documents that repeat |
| Code that generates files | `toPdf` / `toDocx` / `toOdt` below |
| People editing documents in a web page | [editor.md](editor.md) |
| Fine control over nodes, storage or export | [Advanced](#advanced) |

**Always start from Markdown.** Build the JSON document by hand only when Markdown cannot express something (merged cells, per-word font or color, sections with another orientation).

## Make a file (CLI)

1. Read [markdown.md](markdown.md): the syntax, on one page.
2. Write the template, e.g. `invoice.md`, and its data, `invoice.json`.
3. Check what it needs: `npx velo-text inspect invoice.md`
4. Render: `npx velo-text render invoice.md -d invoice.json -o invoice.pdf -o invoice.docx`
5. Read the output. Fix every `warning:`; on `error:`, the message has the line number or lists the missing data.

`npx velo-text init` writes a working invoice to start from. Image paths are relative to the template.

## Make a file (code)

```ts
import { toPdf } from "velo-text/render";

const pdf = await toPdf("# Hello {{name}}", { name: "Ada" }); // Uint8Array
```

`toDocx` and `toOdt` take the same arguments. `render(source, format, data, options)` also returns `warnings`, `pages` and `mediaType`. More, with a server example: [render.md](render.md).

## Rules that save time

- Missing data is an error by default, and it lists **all** the missing fields. Do not silence it with `missing: "empty"`; pass the data or write a default: `{{phone ?? "-"}}`.
- Never paste user data into the Markdown string. Use `{{variables}}`: values are always plain text and cannot break the layout.
- No arithmetic in templates. Compute totals in code or in the data.
- Pass dates as `"2026-12-23"`, numbers as numbers, and format in the template: `{{total | currency:USD}}`, `{{date | date:dd/MM/yyyy}}`.
- The default locale is `es-AR`. Set `locale: en-US` (or the user's) in the front matter.
- PNG, JPEG, WebP and SVG images work in every format, on servers too. SVG stays vector in PDF. In an SVG avoid filters, patterns and embedded bitmaps: they are left out, with a warning.
- A document that will be made again is a template: write all of its text once, with `{{variables}}` only where values change. With the MCP server: `save_template`, then `fill_template`.

## Advanced

Read only the file for the area you are changing:

| Area | File |
| --- | --- |
| Short API: options, images, errors, Express | [render.md](render.md) |
| MCP server: setup and tools | [mcp.md](mcp.md) |
| Which import path to use | [packages.md](packages.md) |
| `PortableDocument` nodes, factories, validation, operations, history | [model.md](model.md) |
| Template engine on JSON documents | [template.md](template.md) |
| Web editor, commands, React / Vue / Svelte / Angular hosts | [editor.md](editor.md) |
| Low-level export, sinks, PDF details | [export.md](export.md) |
| Image detection, SVG, S3 | [assets.md](assets.md) |
| HTTP handlers, Postgres, browser downloads | [adapters.md](adapters.md) |
| Themes and CSS variables | [themes.md](themes.md) |
| Editor commands of your own; limits of plugins | [plugins.md](plugins.md) |
| Untrusted input | [security.md](security.md) |

When touching those areas:

- The `PortableDocument` JSON is the source of truth. HTML is a view; PDF, DOCX and ODT are derived.
- Mount the editor only with `createEditor` / `mountVanillaEditor`, never let a framework render inside its host, and call `destroy()` on unmount.
- Load Markdown into the editor with `markdownToDocument(markdown)`.
- Nested tables and columns go 3 levels deep at most.
