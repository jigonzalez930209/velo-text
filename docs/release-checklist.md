# Release checklist

v1 product export is **PDF, ODT, and DOCX** via `exportDocument`. CI converts ODT and DOCX with LibreOffice; Word is checked by hand.

- [ ] `pnpm run check:types` passes (strict)
- [ ] `pnpm run check:deps` passes (runtime deps = pinned MathJax only)
- [ ] `pnpm run lint` passes (core isolation)
- [ ] `pnpm run build` produces deterministic `dist/` (hash stable with fixed clock)
- [ ] `pnpm run test` unit + conformance + integration + `test:security`
- [ ] `pnpm run test:visual` and `tests/visual/snapshots` committed
- [ ] `scripts/validate-fixtures.js` passes for all schema versions
- [ ] `scripts/smoke-export.js` produces valid **PDF/ODT/DOCX** (magic bytes, deterministic with fixed clock)
- [ ] Open the playground PDF in a viewer: tables are contiguous; images align; PNG downscale when resized down
- [ ] Playground ODT/DOCX download; HTTP `?format=odt|docx`
- [ ] Visual snapshots for toolbar, document, tables, variables, images, equations (see `tests/visual`)
- [ ] Security corpus and fuzzing (`scripts/fuzz.js --seed=42 --iterations=10000`) passes without crash
- [ ] Performance budgets checked (`docs/perf-budgets.md`)
- [ ] `skill/` and `.cursor/skills/velo-text/` are equal (`node bin/velo-text.js skill --no-claude --no-agents`)
- [ ] MCP server tried from a packed install (`npm pack`)
- [ ] CI is green on `main` **before** pushing the tag
- [ ] `docs/api-report.md` regenerated (`node scripts/generate-api-report.js`) and reviewed for semver
- [ ] `migrations/` applied on staging PG and downgrade tested if needed
- [ ] `CHANGELOG.md` updated, version bumped per semver (`1.4.0`)
- [ ] GitHub secret **`NPM_TOKEN`** set (never in git)
- [ ] Push git tag `vX.Y.Z` (must match `package.json` version) → workflow **Publish npm**
- [ ] Confirm npm `velo-text@latest` (or `@beta` for a prerelease) and the GitHub Release

## Remaining Office checks
- [ ] Open and re-save in LibreOffice and Microsoft Word
- [ ] No "Word found unreadable content"

## Sign-off
- [ ] Two screen readers tested (VoiceOver, NVDA) for toolbar and atomic nodes
- [ ] Contrast checked for all 4 themes (see `src/theme/index.ts`)
- [ ] Backup and restore tested on staging
