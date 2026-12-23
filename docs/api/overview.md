# API overview

Start with the [short API](/api/render). The rest is for building or changing documents in code.

| You need | Import | Guide | Reference |
| --- | --- | --- | --- |
| Files from Markdown and data | `velo-text/render` | [Short API](/guide/render) | [Short API](/api/render) |
| A document from Markdown | `velo-text/markdown` | [Syntax](/guide/markdown) | [Short API](/api/render) |
| An MCP server | `velo-text/mcp` | [MCP server](/guide/mcp) | [Short API](/api/render) |
| To mount the editor | `velo-text/vanilla`, `velo-text/editor-web` | [Editor](/guide/editor) | [Editor web](/api/editor) |
| Sinks, strictness, diagnostics | `velo-text/export` | [Export](/guide/export) | [Export](/api/export), [layout](/api/layout) |
| To fill a JSON document | `velo-text/template` | [Template engine](/guide/template) | [Template](/api/template) |
| HTTP handlers and file sinks | `velo-text/backend` | [Backend example](/examples/backend) | [Adapters](/api/adapters) |
| A map of the fields of a document | `velo-text/api-report` | [Backend slots](/guide/api-report) | |
| To build nodes | `velo-text/core` | [Data model](/guide/model) | [Model](/api/core-model) |
| To validate, compare, undo | `velo-text` | [Data model](/guide/model) | [Schema](/api/core-schema), [operations](/api/core-operations) |
| Images | `velo-text` | [Images](/guide/assets) | [Assets](/api/assets) |
| Formulas | `velo-text` | | [Equation](/api/equation) |
| Themes | `velo-text`, `velo-text/themes/*` | [Themes](/guide/themes) | [Theme](/api/theme) |

`velo-text` exports nearly all of it, the editor included. On a server prefer the subpaths, which load less.

Every exported name: [API report](/api-report).
