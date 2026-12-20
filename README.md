# velo-text

**1.3.0** — published as npm `latest`. APIs and export layout can still change between minor versions.

[Documentation](https://jigonzalez930209.github.io/velo-text/) · [Playground](https://jigonzalez930209.github.io/velo-text/playground/) · [GitHub](https://github.com/jigonzalez930209/velo-text) · [Changelog](https://github.com/jigonzalez930209/velo-text/blob/main/CHANGELOG.md) · [Issues](https://github.com/jigonzalez930209/velo-text/issues)

Portable document editor with variables `{{name}}`, tables, images, LaTeX equations and deterministic export to **PDF, ODT, and DOCX** — isomorphic (same code on the **server** in Node and on the **client** in the browser), one runtime dependency (**MathJax**, for LaTeX), TypeScript strict. LibreOffice/Word CI and full visual parity across Office formats are still open.

> Roadmap: `roadmap_editor_documental_portable.md` — implementation follows Phase 0–12 depth 3.

## Install (Node.js)

Requires **Node >= 18**. Use **pnpm**.

```bash
pnpm add velo-text
# exact version
pnpm add velo-text@1.3.0
```

### Agent skill (any project)

Copies Cursor / Claude Code skill files into the current repo so an agent can mount `mountVanillaEditor` and export PDF/ODT/DOCX:

```bash
npx velo-text skill
pnpx velo-text skill
```

Writes `.cursor/skills/velo-text/` and `.agents/skills/velo-text/`. Then add the library (`pnpm add velo-text`) in the host app.

CSS for the web editor:

```ts
import "velo-text/themes/base.css";
import "velo-text/themes/components.css";
```

## Publish / GitHub Actions

Do **not** put an npm token in the repo. Create GitHub secret **`NPM_TOKEN`**, then push tag `v1.3.0`. CI publishes to npm (`latest`; versions with a `-` suffix go to `beta`) and opens a GitHub Release. Details: [docs/guide/publish.md](https://github.com/jigonzalez930209/velo-text/blob/main/docs/guide/publish.md).

## Quick start

```ts
import { createDocument, createIdGenerator, exportDocument } from "velo-text";
import { createBufferSink } from "velo-text/backend";

const doc = createDocument({ idGenerator: createIdGenerator("doc"), clock: { nowIso: () => new Date().toISOString() } });
doc.root.children.push(
  { type: "paragraph", id: "p1", children: [{ type: "text", id: "t1", text: "Hello " }, { type: "variable", id: "v1", path: "name", source: "{{name}}", valueType: "string" }] },
  { type: "equation-block", id: "eq1", latex: "\\frac{a}{b}" },
);

const { sink, getBuffer } = createBufferSink();
await exportDocument({
  document: doc,
  data: { name: "World" },
  format: "pdf",
  sink,
  options: { deterministic: true, strict: false },
});
const pdfBytes = getBuffer(); // Uint8Array
```

## Browser (vanilla)

```html
<link rel="stylesheet" href="node_modules/velo-text/themes/base.css">
<link rel="stylesheet" href="node_modules/velo-text/themes/components.css">
<div id="editor" class="pde-root" data-pde-theme="light-neutral" contenteditable="true"></div>
<script type="module">
  import { createEditor } from "velo-text";
  const editor = createEditor(document.getElementById("editor"), { document: doc, theme: "light-neutral" });
</script>
```

See `examples/` (vanilla, React, Vue, Svelte, Angular, Astro), backend PDF samples, `examples/postgres.mjs`, `examples/s3.mjs`. Interactive playground: `pnpm docs:dev` → `/playground/`.

## Features

| Area | Status |
|---|---|
| Core model, validator, canonical hash, normalize, operations, history | ✅ `src/core` |
| Variables `{{path}}`, `\| format`, `?? fallback`, repeat rows | ✅ `src/template` |
| LaTeX equations inline/block, typeset by **MathJax 4** (AMS, matrices, `cases`, `\mathbb`, `\ce{}` chemistry, colour, `\cancel`…) — same rendering in editor and PDF; native OMML in DOCX and MathML objects in ODT | ✅ `src/core/math`, `src/core/equation` |
| SVG icons with `currentColor` → recolorable via CSS | ✅ `src/assets/icons` |
| Web editor: `createEditor`, cell typing/align, image align L/C/R, col/row resize, columns, IME, clipboard allowlist, a11y | ✅ `src/editor-web` |
| Assets: sniff (PNG/JPEG/WebP/SVG), dimensions, SHA-256, store dedupe & GC | ✅ `src/assets` |
| S3 presigned URLs SigV4, PG jsonb + revisions + optimistic concurrency | ✅ `src/adapters` |
| Layout: units (µm/pt/twip/EMU), text line break, pagination widows/orphans | ✅ `src/export/layout` |
| Export: PDF / ODT / DOCX (`exportDocument`); PDF keep-together for images/rows (PDF: Standard-14 fonts only, no custom TTF yet) | ✅ `src/export` |
| Themes: `light-neutral`, `light-warm`, `dark-slate`, `dark-contrast` + CSS tokens | ✅ `themes/` |

## Scripts

```bash
pnpm run check:types      # tsc strict
pnpm run check:deps       # runtime deps limited to the pinned MathJax allowlist
pnpm run check:circular   # no circular imports, core isolation
pnpm run check:fixtures   # 33 fixtures validate
pnpm run check:smoke      # PDF/ODT/DOCX magic + deterministic clock
pnpm run soak             # repeated export (SOAK_ITERS)
pnpm run test             # unit + conformance + integration + security
pnpm run test:security    # XSS / prototype / SVG / LaTeX corpus
pnpm run test:visual      # HTML snapshots in tests/visual/snapshots
pnpm run fuzz -- --iterations=5000
pnpm run build            # tsc → dist/
pnpm docs:dev             # VitePress docs + playground at /playground/
pnpm version:set 1.3.0   # bump version (then tag v1.3.0 and push)
```

Publish is **GitHub Actions only** (push tag `v1.3.0` after setting secret `NPM_TOKEN`).

## Runtime dependencies

```json
"dependencies": {
  "@mathjax/src": "4.1.3",
  "@mathjax/mathjax-newcm-font": "4.1.3",
  "@mathjax/mathjax-mhchem-font-extension": "4.1.3"
}
```

**MathJax is the only runtime dependency**, and it is mandatory: it parses and typesets every LaTeX equation. Everything else is still dependency-free. `scripts/check-deps.js` (CI: `pnpm run check:deps`) fails if any other package is added or if the MathJax packages are not pinned to one exact version. TypeScript, VitePress and test tools are `devDependencies` only.

## LaTeX equations

One engine, every surface: the LaTeX source is parsed **once** by MathJax 4 and that result feeds the editor, validation and every export, so a formula that renders in the editor renders identically everywhere.

| Surface | Output |
|---|---|
| Editor / `renderDocumentToHtml` | Inline SVG (scales with font size, inherits `color`) |
| Validation (`validateLatex`, schema validator, equation dialog) | Real TeX parser errors (`unbalanced-braces`, `unknown-command`, `parse-error`, …) |
| PDF | Vector glyph outlines (New Computer Modern), no font embedding needed |
| DOCX | Native Word equations (OMML `m:oMath`), editable in Word |
| ODT | Embedded formula objects (MathML), editable in LibreOffice Math |

```ts
import { validateLatex, latexToHtml, latexToMathml, latexToOmml, renderLatex } from "velo-text";

validateLatex("\\frac{a}{b}");             // { valid: true, errors: [] }
latexToHtml("x^2", { display: true });      // "<svg …>…</svg>"
latexToMathml("x^2");                       // "<math xmlns=…><msup>…</msup></math>"
latexToOmml("x^2");                         // "<m:oMath>…</m:oMath>"
renderLatex("\\sum_i x_i").widthEm;        // metrics, SVG, MathML in one call (cached)
```

**Server and client.** The engine uses MathJax's DOM-less `liteAdaptor`, so it runs unchanged in Node (exports, backend fill) and in the browser (editor). No `window`, no CDN, no network beyond your own bundle chunks.

- **Server (`velo-text` on Node, `velo-text/backend`):** MathJax, every glyph range and the document fonts are imported eagerly, so all helpers are **synchronous** from the first call. The package root resolves to `dist/public-api/node.js` through the `node` export condition.
- **Browser (`velo-text` through a bundler, `velo-text/editor-web`, `velo-text/export`, vanilla adapter):** bundlers resolve the root's `browser` condition to the lazy entry. heavy parts are loaded with `import()` so your bundler splits them out. With code splitting, the editor's initial chunk is ≈ 180 KB minified (≈ 52 KB gzip) instead of ≈ 26 MB:

  | Chunk | Minified | gzip | Loaded |
  |---|---|---|---|
  | MathJax engine + core glyphs (Latin, Greek, math alphabets, operators, arrows) | ≈ 3.5 MB | ≈ 1.25 MB | in the background when the editor starts |
  | Extended glyphs (Cyrillic, Hebrew, extended Greek, Braille, …) | ≈ 7.9 MB | ≈ 2.4 MB | only when a formula needs one |
  | Document fonts (OFL TTF) | ≈ 14 MB | ≈ 3.4 MB | in the background (editor `@font-face`, PDF embedding) |

  Until MathJax arrives, equations show their source (`.pde-equation-pending`) and the editor re-renders by itself. Exports (`exportDocument`, `exportPdf`, the writers) **await** what they need, so callers do nothing. For synchronous helpers in the browser (`renderLatex` via the registry, `latexToOmml`, `validateDocument(…, { latexParse: true })`), `await loadMathEngine()` first; `loadExportAssets()` preloads everything an export uses.
- **Bundlers:** the font-range modules are declared in `"sideEffects"`, so Vite/webpack/esbuild keep them. Do not mark them side-effect free in your own config. Without code splitting everything ends up in one file (it still works).
- **Single MathJax per page:** the engine configures the global `mathjax` loader of `@mathjax/src` as synchronous. If your page also loads MathJax from a `<script>` (the CDN `MathJax` global), that is a separate copy and is not affected.
- **Supported TeX packages:** `base`, `ams`, `boldsymbol`, `textmacros`, `cancel`, `color`, `mathtools`, `braket`, `cases`, `gensymb`, `upgreek`, `mhchem` (exported as `MATH_PACKAGES`).
- **Security:** documents are untrusted input. Packages that can define macros or inject markup (`newcommand`, `configmacros`, `require`, `autoload`, `html`, `href`) are **not** loaded; `\def`, `\input`, `\href`, … are rejected by `validateLatex`; source length is capped at `MAX_LATEX_LENGTH` (2000) and macro expansion is bounded.
- **Invalid LaTeX** never throws during render/export: the editor shows the source with the TeX error, PDF prints the source text (diagnostic `pdf-latex-invalid`), DOCX/ODT write `$source$`. Characters the math font lacks and the PDF cannot encode (e.g. CJK inside `\text{}`) are reported as `pdf-latex-unmapped-char`.
- **Schema validation** checks formulas structurally (fast). `validateDocument(doc, { latexParse: true })` also parses each one with MathJax and reports the same errors as the equation dialog.
- **ODT** formulas follow the size of the text before them (`marks.fontSizePt`, kept in the ODT text as well); LibreOffice sizes the formula frame itself.

## Themes

All colors/sizes via CSS variables (`--pde-*`). Override any token:

```css
.pde-root { --pde-color-primary: #ff0000; --pde-icon-color: currentColor; }
```

## Known Limitations

- **PDF fonts:** Unmarked text uses Standard-14 Helvetica. **Velo Sans / Serif / Mono / Display** are the same generated TTF in the editor and in PDF. Other `fontFamily` values fall back to Helvetica. ODT/DOCX keep the family name.
- **Office interop:** ODT/DOCX validated structurally (XML/ZIP) and via LibreOffice headless in CI. Full visual parity with PDF is not yet guaranteed.
- **PostgreSQL / S3:** Adapters provide typed contracts with in-memory implementations. Real PG driver and S3 SDK are not bundled (only MathJax is a runtime dependency). See `docker-compose.test.yml` for local integration testing.

## License

MIT — `LICENSE`.
