# Roadmap

What exists, what comes next and what is left out on purpose. Changes by version are in the [changelog](/changelog).

## Available

**Creating documents.** [Markdown](/guide/markdown) and data to PDF, DOCX and ODT with one function, the [command line](/guide/cli), an [MCP server](/guide/mcp) with reusable templates and a skill for coding agents.

**Templates.** Variables with formats and defaults, conditions, loops, repeated rows, headers and footers with variables, and a list of the data each template needs.

**Blocks.** Text, headings, lists, task lists, quotes, tables with merged cells, columns, callouts, code, formulas, images, footnotes, table of contents and sections with their own orientation. The [node × format matrix](/matriz-nodos-formatos) has the details.

**Images.** PNG, JPEG, WebP and SVG in every format, without a browser.

**Editor.** Tables, columns, images, formulas, command palette, find and replace, outline, page preview, undo, paste clean-up and four themes. It works with [any framework](/guide/adapters).

**Hosting.** HTTP handlers for PDF, a PostgreSQL contract and presigned S3 URLs.

## Next

1. **Plugins that render** — use registered formatters and node types in templates, validation and exports. Today they are [only stored](/guide/plugins).
2. **More of SVG** — shadows, blur, pattern fills and embedded bitmaps.
3. **Inline images in PDF** — today they need a line of their own.
4. **PostgreSQL and S3 in CI** — against real services.

## Later

| | Why it waits |
| --- | --- |
| Comments, tracked changes, live collaboration | They need a second source of truth beside the document |
| Importing any DOCX or ODT | The reverse of exporting, with no clear limit |
| Schema for template data, SQLite storage | Designed in the [feature specifications](/guide/feature-specifications), not started |
