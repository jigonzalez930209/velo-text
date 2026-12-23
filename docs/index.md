---
layout: home
hero:
  name: velo-text
  text: Markdown + data → PDF, Word, ODT
  tagline: On the server, in the browser, from the terminal or from an AI agent
  actions:
    - theme: brand
      text: Get Started
      link: /guide/introduction
    - theme: alt
      text: Markdown syntax
      link: /guide/markdown
    - theme: alt
      text: View API
      link: /api/overview
    - theme: alt
      text: Playground
      link: /playground/
features:
  - title: One function
    details: toPdf(markdown, data). Tables, columns, images, formulas, page numbers, conditions and loops, written in Markdown.
  - title: Ready for AI agents
    details: With the MCP server, an agent writes a template once and then only fills in the values. A skill for coding agents is included.
  - title: Images without a browser
    details: PNG, JPEG, WebP and SVG on the server. SVG stays vector in PDF.
  - title: Rich editor
    details: Tables with merged cells, columns, formulas, footnotes, find and replace, page preview and undo. Works with any framework.
  - title: Templates
    details: Variables with formats and defaults, conditions, loops and repeated rows. Errors name the line, or list all the missing data.
  - title: Three formats, one look
    details: Tables, headings, page numbers and formulas in PDF, Word and LibreOffice. Same input, same bytes.
  - title: Ready to host
    details: HTTP handlers, a PostgreSQL contract with revisions and presigned S3 URLs.
  - title: One dependency
    details: Only MathJax, for the formulas. Everything else is part of the library.
---

## Quick start <Badge type="tip" text="1.4.0" />

```bash
npm install velo-text
```

Requires Node >= 18.

```ts
import { toPdf } from "velo-text/render";

const pdf = await toPdf("# Hello {{name}}", { name: "Ada" }); // Uint8Array
```

`toDocx` and `toOdt` work the same way. See the [Markdown syntax](/guide/markdown) and the [short API](/guide/render).

From the terminal:

```bash
npx velo-text init
npx velo-text render invoice.md -d invoice.json -o invoice.pdf
```

From an AI agent:

```bash
claude mcp add velo-text -- npx -y velo-text mcp
```

Next: [Introduction](/guide/introduction) · [Command line](/guide/cli) · [MCP server](/guide/mcp) · [Playground](/playground/)
