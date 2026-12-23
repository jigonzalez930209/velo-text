# Threat model

Attackers, assets, and mitigations for paste, images, templates, ZIP, S3 and the MCP server. Verification: `pnpm run test:security`.

## Assets
- PortableDocument JSON (user content)
- Assets (images) in S3-compatible storage
- Revision history in PostgreSQL

## Attackers
- Unauthenticated content injection via paste, variables, SVG, DOCX/ZIP
- Tenant isolation bypass
- Prototype pollution via variable paths
- Hostile images: decompression bombs, endless references, external loads
- An AI agent, misled by a document it reads, that asks the MCP server for files outside its folder

## Mitigations

| Threat | Mitigation | Location |
|---|---|---|
| XSS via pasted HTML | Allowlist sanitization, strip `javascript:` URLs, event handlers | `src/editor-web/clipboard/index.ts` |
| XXE via SVG/XML | Internal XML writer with escaping, no entity expansion, forbid `<!ENTITY` | `src/export/xml/writer.ts`, `src/assets/svg/index.ts` |
| Zip bombs | Size limits 1 MB paste, dimensions anti-bomb, stream limits, no auto-extract | `src/assets/sniff/index.ts`, `src/editor-web/clipboard/index.ts` |
| SSRF via asset URLs | Only allow S3 presigned URLs with limited lifetime, validate storageKey prefix `tenants/{tenant}` | `src/adapters/s3-compatible/index.ts` |
| Prototype pollution | Block `__proto__`, `prototype`, `constructor` in `safeResolve`, own-property checks | `src/template/resolver/resolver.ts` |
| Path traversal in ZIP | Sanitize entry names, reject `../`, control chars | `src/editor-web/clipboard/index.ts` |
| Tenant isolation | Check `tenant_id` on every PG query, idempotency keys scoped | `migrations/001_init.sql`, `src/adapters/postgres-contract/index.ts` |
| ReDoS in LaTeX | Length limit 2000; MathJax `maxMacros` 1000 / `maxBuffer` 5 KB bound expansion | `src/core/math/engine.ts` |
| Macro / markup injection in LaTeX | MathJax packages that define macros or emit markup (`newcommand`, `configmacros`, `require`, `autoload`, `html`, `href`) are not loaded; `validateLatex` rejects `\def`, `\input`, `\href`, `\require`… | `src/core/math/engine.ts`, `src/core/equation/index.ts` |
| Image bombs (WebP) | 80 million pixels at most; damaged data throws a plain error | `src/export/images/webp/index.ts` |
| Hostile SVG on export | Limits on elements, shapes and depth, `<use>` copies included; loops stop; entities and external references are not followed | `src/export/images/svg/` |
| Injection through data | Values are always text, never Markdown or HTML; link targets are checked after filling them | `src/template/resolver/`, `src/core/safe-url.ts` |
| MCP server leaving its folder | Every path, symbolic links included, must resolve inside `--root`; files are not replaced without `overwrite` | `src/mcp/tools.ts`, `src/cli/files.ts` |

## Verification
- `pnpm run test:security` — corpus in `tests/security/`
- Fuzz harness `scripts/fuzz.js` with reproducible seeds
- `pnpm run lint` ensures zero `window`/`document` in `src/core` TypeScript
