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
      text: Install (npm beta)
      link: /guide/publish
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
    details: MCP server and agent skill included. Errors name the line, or list all the missing data.
  - title: Pure core, no DOM
    details: Canonical JSON AST, immutable transactions, selection, history, validation and canonical hash. Zero window/document/fs in core.
  - title: Rich editor
    details: contenteditable reconciler, MutationObserver, IME, keyboard, tables (cell edit, align, col/row resize), columns, clipboard allowlist, a11y, 28 recolorable SVG icons.
  - title: Template engine
    details: Typed VariableNode &#123;&#123;path | format ?? "fallback"&#125;&#125;, safe resolver, currency/date formatters, repeat-row alias with limit.
  - title: Deterministic export
    details: PDF xref/trailer, contiguous tables, image align + PNG downscale. ODT/DOCX via the same exportDocument API.
  - title: Assets & Storage
    details: Magic-signature sniff, dimensions, SHA-256 dedupe, S3 SigV4 presigned URLs, PG jsonb + revisions.
  - title: Layout & Theming
    details: Micrometer units, line breaking, pagination widows/orphans, 4 themes with CSS tokens, equation rendering.
---

## Quick start <Badge type="warning" text="1.4.0" />

```bash
pnpm add velo-text
```

Requires Node >= 18. Token and publish steps: [Publish to npm](/guide/publish).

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

From an AI agent: [MCP server](/guide/mcp).

## Architecture in 30s

```
PortableDocument (AST JSON) — source of truth
  ├─ Core (model, ops, history, schema, normalize)
  ├─ Template (parser, resolver, formatter)
  ├─ Editor Web (view reconciler, input pipeline, tables, clipboard, a11y)
  ├─ Assets (sniff, dimensions, hashing, store, S3)
  ├─ Layout (units, text, pagination)
  ├─ Export (pdf, odt, docx)
  ├─ Theme (tokens, 4 presets)
  └─ Adapters (browser, backend, PG, S3)
```

Explore the [Guide](/guide/introduction), [Roadmap](/guide/roadmap), and [API](/api/overview). Try the [Playground](/playground/).
