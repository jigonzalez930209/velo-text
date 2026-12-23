# Architecture

The **document is JSON** (`PortableDocument`). Markdown is a way to write it, HTML a view of it, and PDF, DOCX and ODT are made from it.

```
Markdown ──┐
Editor  ───┼─► PortableDocument ─► template + data ─► PDF · DOCX · ODT
Your code ─┘
```

## Layers

1. **Core** — no `window`, `document`, or `fs`. Capabilities arrive as ports.
2. **Editor web** — `contenteditable` host, toolbar, overlays, sanitized paste, shortcuts, themes.
3. **Template engine** — variables, formats, conditions, loops, repeated rows.
4. **Exporters** — one writer per format, sharing presentation and numbering.
5. **Markdown and short API** — `markdownToDocument`, then `render`, `toPdf`, `toDocx`, `toOdt`. The command line and the MCP server are thin layers on top.
6. **Adapters** — ports only. Hosts inject `pg`, S3, or blobs.

```ts
export interface BinarySink {
  write(chunk: Uint8Array): Promise<void> | void;
  close(): Promise<void> | void;
}
export interface AssetResolver {
  resolve(assetId: string, variant?: string): Promise<ResolvedAsset>;
}
export interface Clock {
  nowIso(): string;
}
export interface IdGenerator {
  next(): string;
}
```

Same export logic with a `Blob` in the browser, a buffer in tests, or a stream on Node.

## Canonical and immutable

Transactions in `src/core/operations` start from a valid snapshot. Editor undo uses `History`: each entry stores a **document snapshot** plus ops/inverses, with typing coalesced.

## DOM vs AST

The DOM is the typing surface. Shortcuts and paste are intercepted; other input syncs via `domToAst` → `normalizeDocument`. There is no intent→operation for every key (that needs a full caret map first).

## Invariants

| Rule | Check |
| --- | --- |
| No DOM/fs in core | `pnpm run lint` |
| Runtime deps limited to pinned MathJax | `pnpm run check:deps` |
| No circular imports | `pnpm run check:circular` |
| At least 90% of the lines tested, in every part | `pnpm run coverage:check` |
| Security defaults | paste allowlist, no `javascript:`, magic-byte images, escaped XML/PDF |

## Where code lives

| Path | Role |
| --- | --- |
| `src/core/` | model, operations, selection, history, normalize, schema, events, equation, plugin |
| `src/markdown/` | Markdown → document |
| `src/render/` | short API: `render`, `toPdf`, `inspectTemplate` |
| `src/cli/` | `npx velo-text` |
| `src/mcp/` | MCP server and its tools |
| `src/template/` | parser, resolver, conditions, formats |
| `src/editor-web/` | controller, view, input, clipboard, toolbar, tables, images, accessibility, ux |
| `src/export/` | layout, pdf, odt, docx, xml, zip, images (WebP decoder, SVG renderer) |
| `src/fonts/` | document fonts and their metrics |
| `src/assets/` | sniff, dimensions, svg, hashing, icons, store |
| `src/adapters/` | browser, backend, postgres-contract, s3-compatible |
| `src/theme/` | presets |
| `src/public-api/` | npm barrel (editor + export — prefer subpaths in apps) |
| `src/api-report/` | optional slot map for backend fill (`velo-text/api-report`) |
| `skill/` | agent skill; `skill/markdown.md` is also the syntax page and the guide the MCP server returns |

Continue with the [data model](/guide/model) or [editor](/guide/editor).
