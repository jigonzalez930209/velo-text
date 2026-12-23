# Public surface

What the package exports is the contract: the names in the [API report](/api-report), imported from the entry points of `package.json`. Files under `src/` that are not exported may change in any version.

| Import | Contents |
| --- | --- |
| `velo-text` | Almost everything, the editor included |
| `velo-text/render` | `toPdf`, `toDocx`, `toOdt`, `render`, `inspectTemplate`, `MissingDataError` |
| `velo-text/markdown` | `markdownToDocument`, `MarkdownError`, `PAGE_SIZES` |
| `velo-text/mcp` | `serveStdio`, `createMcpHandler` (Node) |
| `velo-text/core` | Types, factories, table and cell style helpers |
| `velo-text/template` | `renderTemplate`, `inspectVariables`, `parseVariableSource`, `evaluateExpression` |
| `velo-text/export` | `exportDocument`, `exportPdf`, `previewPdf`, writers, units |
| `velo-text/editor-web` | `createEditor`, rendering to HTML, clipboard, accessibility |
| `velo-text/vanilla` | `mountVanillaEditor` |
| `velo-text/backend` | `createBufferSink`, `createFileSink`, PDF handlers for Express, Vercel and Vite (Node) |
| `velo-text/api-report` | `reportSlots`, `dataFromSlotValues`, `assetsFromSlotValues` |
| `velo-text/themes/*` | `base.css`, `components.css` |

The package follows [SemVer](https://semver.org/): new features raise the minor version, and incompatible changes the major.

On Node, `velo-text` loads MathJax and the fonts at once, so every helper is synchronous. In a browser it loads them in the background; exports wait for what they need.
