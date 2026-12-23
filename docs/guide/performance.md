# Performance

As a reference, a 150-page PDF of headings and paragraphs takes about 0.15 s on a desktop computer with Node 24; DOCX and ODT take less. Images weigh more than text: decoding large WebP files and drawing SVGs for Word take most of the time in documents that have them.

## Make it faster

- **Reuse the process.** The first document also loads the fonts and MathJax. In a server that happens once.
- **Import a subpath.** `velo-text/render` leaves the editor out. See [Short API](/guide/render).
- **Send images at the size you need.** A 4000 px photo printed at 5 cm still has to be decoded.
- **Prefer JPEG for photos.** It goes into the PDF as it is.

## In the browser

MathJax and the fonts load in the background, in separate files when your bundler splits code. Sizes are in the [README](https://github.com/jigonzalez930209/velo-text#latex-equations).

## Same input, same bytes

Pass a fixed `clock` to get identical files on every run, which helps with tests and caches:

```ts
await toPdf(markdown, data, { clock: { nowIso: () => "2026-01-01T00:00:00.000Z" } });
```

Targets and how to measure: [performance budgets](/perf-budgets).
