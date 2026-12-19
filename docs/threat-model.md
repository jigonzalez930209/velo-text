# Threat model

Attackers, assets, and mitigations for paste, SVG, ZIP, S3, and variable paths. Verification: `pnpm run test:security`.

## Assets
- PortableDocument JSON (user content)
- Assets (images) in S3-compatible storage
- Revision history in PostgreSQL

## Attackers
- Unauthenticated content injection via paste, variables, SVG, DOCX/ZIP
- Tenant isolation bypass
- Prototype pollution via variable paths

## Mitigations

| Threat | Mitigation | Location |
|---|---|---|
| XSS via pasted HTML | Allowlist sanitization, strip `javascript:` URLs, event handlers | `src/editor-web/clipboard/index.ts:12` |
| XXE via SVG/XML | Internal XML writer with escaping, no entity expansion, forbid `<!ENTITY` | `src/export/xml/writer.ts:1`, `src/assets/svg/index.ts:1` |
| Zip bombs | Size limits 1 MB paste, dimensions anti-bomb, stream limits, no auto-extract | `src/assets/sniff/index.ts:1`, `src/editor-web/clipboard/index.ts:15` |
| SSRF via asset URLs | Only allow S3 presigned URLs with limited lifetime, validate storageKey prefix `tenants/{tenant}` | `src/adapters/s3-compatible/index.ts:1` |
| Prototype pollution | Block `__proto__`, `prototype`, `constructor` in `safeResolve`, own-property checks | `src/template/resolver/resolver.ts:12` |
| Path traversal in ZIP | Sanitize entry names, reject `../`, control chars | `src/editor-web/clipboard/index.ts:85` |
| Tenant isolation | Check `tenant_id` on every PG query, idempotency keys scoped | `migrations/001_init.sql:1`, `src/adapters/postgres-contract/index.ts:1` |
| ReDoS in LaTeX | Length limit 2000; MathJax `maxMacros` 1000 / `maxBuffer` 5 KB bound expansion | `src/core/math/engine.ts` |
| Macro / markup injection in LaTeX | MathJax packages that define macros or emit markup (`newcommand`, `configmacros`, `require`, `autoload`, `html`, `href`) are not loaded; `validateLatex` rejects `\def`, `\input`, `\href`, `\require`… | `src/core/math/engine.ts`, `src/core/equation/index.ts` |

## Verification
- `pnpm run test:security` — corpus in `tests/security/`
- Fuzz harness `scripts/fuzz.js` with reproducible seeds
- `pnpm run lint` ensures zero `window`/`document` in `src/core` TypeScript
