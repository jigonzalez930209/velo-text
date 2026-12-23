# Introduction

**velo-text** turns Markdown and data into finished PDF, Word (DOCX) and LibreOffice (ODT) files. It runs on a server, in the browser, from the terminal or from an AI agent, and it includes a visual editor for the same documents.

Current version: **`1.4.0`**. Node `>= 18`.

## First document

```bash
npm install velo-text
```

```ts
import { toPdf } from "velo-text/render";

const pdf = await toPdf("# Hello {{name}}", { name: "Ada" }); // Uint8Array
```

`toDocx` and `toOdt` work the same way. Without writing code:

```bash
npx velo-text init
npx velo-text render invoice.md -d invoice.json -o invoice.pdf
```

## Where to go

| You want to… | Read |
| --- | --- |
| Write a document or a template | [Markdown syntax](/guide/markdown) |
| Generate files from your code | [Short API](/guide/render) |
| Generate files from the terminal | [Command line](/guide/cli) |
| Use it from Claude, Cursor or another agent | [MCP server](/guide/mcp) |
| Let people edit documents in a page | [Editor](/guide/editor) and [framework adapters](/guide/adapters) |
| Try it without installing | [Playground](/playground/) |
| Build documents node by node | [Data model](/guide/model) |
| Look up a function | [API overview](/api/overview) |

## What it does not do

- It does not import Word or LibreOffice files.
- It has no live collaboration, comments or tracked changes.
- Word and ODT files look like the PDF, but Word and LibreOffice lay out the text, so line and page breaks may differ.

See the [roadmap](/guide/roadmap).

## One dependency

Only [MathJax 4](https://www.mathjax.org/), which draws the formulas, pinned to an exact version. PDF, DOCX, ODT, ZIP, fonts, WebP and SVG are handled by the library itself, and CI rejects any other runtime package.
