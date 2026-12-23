# Security

- **Paste:** `DOMParser` allowlist; strip `script`, `javascript:`, handlers; 1 MB / 500k chars.
- **Variables:** own-property only; block `__proto__`/`prototype`/`constructor`; depth/length caps; never HTML.
- **Images:** magic bytes vs declared MIME; dimension bombs; hash dedupe.
- **SVG:** `sanitizeSvg` before showing one in a page: element allowlist; no `foreignObject`/handlers/remote. On export, limits on elements and depth; nothing external is loaded.
- **WebP:** pixel limit; damaged data throws.
- **MCP server:** confined to `--root`, no network.
- **XML/PDF:** escaped output.
- **ZIP:** sanitized entry names; no `../`.
- **Links:** `http:`, `https:`, `mailto:` in exports; the editor also takes `#`.
- **Core:** no DOM/`fs`; `pnpm run lint` / `check:deps` / `test:security`.

Threat matrix: repo `docs/threat-model.md`.
