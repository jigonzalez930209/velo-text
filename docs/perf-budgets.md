# Performance budgets

Local Node numbers live in `tests/perf/baselines.json`. Rows marked **target** are not CI gates yet.

| Operation | Budget | Baseline in repo | Notes |
|---|---|---|---|
| `insertInline` | — | ~0.01 ms/op | `scripts/benchmark.js` |
| `canonicalStringify` (50-page fixture scale) | — | ~0.05 ms/op | `scripts/benchmark.js` |
| Visible typing (50 pages) | <16 ms per op | not measured in CI | target |
| Paste 1 MB | <1 s | not measured in CI | target |
| Export 100 pages PDF | <5 s | ~0.15 s for 150 pages of text, by hand | target |

## Regression thresholds
- Fail CI if recorded `tests/perf/baselines.json` ops regress >20% (when `pnpm run benchmark` is wired to compare).
- `dist/` size is not gzip-gated yet.

## How to run
```bash
pnpm run build
node scripts/benchmark.js
```
