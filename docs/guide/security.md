# Security

Threats and where each one is handled: [threat model](/threat-model).

- **Data:** values become plain text, never HTML or Markdown. Only own properties are read; `__proto__`, `prototype` and `constructor` are blocked.
- **Expressions:** a small parser, with no `eval` or `Function`.
- **Paste:** allowlist through `DOMParser`; `script`, `javascript:` and handlers are removed. 1 MB at most.
- **Links:** `http:`, `https:` and `mailto:` in exports; any other is written as plain text.
- **Images:** checked by their first bytes. WebP and SVG have limits on pixels, elements and depth, and an SVG never loads anything from outside.
- **Formulas:** 2000 characters; commands that define macros or load content are rejected.
- **Files:** XML and PDF text is escaped, and ZIP entry names are cleaned.
- **MCP server:** reads and writes only inside `--root`, symbolic links included. It makes no network requests and does not replace files unless asked to.

## Your part

- Put user data in `data`, never inside the Markdown string.
- Set a size limit on the requests that create documents.
- Use `sanitizeSvg` before showing someone else's SVG in a page.
- Check permissions before you load a document: the library does not know your users.

## Checks

`pnpm run test:security` runs the hostile input corpus and `pnpm run fuzz` random operations with a repeatable seed. CI also checks that MathJax is the only runtime dependency (`check:deps`) and that the core does not touch the DOM (`lint`).
