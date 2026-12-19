/**
 * Release 1.1 math features: lazy engine registry, extended glyph ranges,
 * PDF unmapped-char diagnostic for formulas, optional TeX parse in the schema
 * validator, ODT formula size following the text, OFL metrics table.
 */
import "../../dist/core/math/engine.js";
import {
  mathEngine, loadMathEngine, onMathEngineReady, onMathEngineChange, requireMathEngine,
} from "../../dist/core/math/registry.js";
import { latexToHtml } from "../../dist/core/equation/html.js";
import { validateDocument } from "../../dist/core/schema/validator.js";
import { collectPdfDiagnostics } from "../../dist/export/pdf/diagnostics.js";
import { OdtWriter } from "../../dist/export/odt/writer.js";
import { withMathSize, ODT_DEFAULT_SIZE_PT } from "../../dist/export/odt/formula.js";
import { OFL_METRICS } from "../../dist/fonts/ofl-metrics.js";
import { OFL_FONT_BYTES } from "../../dist/fonts/ofl-bytes.js";
import { parseTtfMetrics, ttfTextWidth, metricsTextWidth } from "../../dist/fonts/ttf-metrics.js";
import { createDocument, createIdGenerator, createParagraph, createText } from "../../dist/core/model/factories.js";

const clock = { nowIso: () => "2026-01-01T00:00:00.000Z" };

function doc(children) {
  const g = createIdGenerator("z");
  const d = createDocument({ idGenerator: g, clock });
  d.root.children.push(...children(g));
  return d;
}

test("registry: engine registers itself on import; helpers resolve immediately", async () => {
  assert(mathEngine() !== null, "engine registered by static import");
  assert.equal(await loadMathEngine(), mathEngine());
  assert.equal(requireMathEngine(), mathEngine());
  let called = 0;
  onMathEngineReady(() => called++);
  assert.equal(called, 1, "ready listener runs at once when loaded");
  let changed = 0;
  const off = onMathEngineChange(() => changed++);
  assert.equal(changed, 0, "change listener does not fire for the current state");
  off();
  assert(latexToHtml("x^2").startsWith("<svg"));
});

test("engine: repeated renders reuse one engine (no rebuild per formula)", () => {
  const e = mathEngine();
  const a = e.renderLatex("\\alpha_{1}+\\beta");
  const b = e.renderLatex("\\gamma^{2}-\\delta");
  assert(a.ok && b.ok);
  // refreshFonts drops the cache; the next render still works.
  e.refreshFonts();
  assert(e.renderLatex("\\mathbb{R}\\ce{A -> B}").ok);
});

test("pdf diagnostics: formula text the PDF cannot encode is reported once per formula", () => {
  const d = doc((g) => [
    createParagraph(g, [{ type: "equation", id: g.next(), latex: "\\text{漢字} + x" }]),
    createParagraph(g, [{ type: "equation", id: g.next(), latex: "\\text{ñandú é} + \\alpha" }]),
  ]);
  const diags = collectPdfDiagnostics(d).filter((x) => x.code === "pdf-latex-unmapped-char");
  assert.equal(diags.length, 1, "only the CJK formula is flagged");
  assert.match(diags[0].message, /U\+6F22, U\+5B57/);
  assert(diags[0].path, "diagnostic points at the node");
});

test("validator: latexParse adds MathJax parse errors; default stays structural", () => {
  const d = doc((g) => [
    { type: "equation-block", id: g.next(), latex: "\\fooo + 1" },
    { type: "equation-block", id: g.next(), latex: "a & b" },
    { type: "equation-block", id: g.next(), latex: "\\frac{1}{2}" },
  ]);
  assert.equal(validateDocument(d).valid, true, "structural checks accept them");
  const r = validateDocument(d, { latexParse: true });
  assert.equal(r.valid, false);
  assert.deepEqual(r.errors.map((e) => e.code), ["unknown-command", "parse-error"]);
  assert.match(r.errors[0].path, /\/latex$/);
});

test("odt: formula follows the size of the text before it", async () => {
  const d = doc((g) => [
    createParagraph(g, [{ ...createText(g, "Big "), marks: { fontSizePt: 24 } }, { type: "equation", id: g.next(), latex: "x^2" }]),
    createParagraph(g, [createText(g, "Normal "), { type: "equation", id: g.next(), latex: "y^2" }]),
  ]);
  const chunks = [];
  await new OdtWriter({ clock }).write(d, {}, { write(c) { chunks.push(c); }, close() {} });
  const xml = new TextDecoder().decode(chunks[0]);
  assert(xml.includes('style:name="T_size_24"') && xml.includes('fo:font-size="24pt"'), "text size kept");
  // Trailing space kept as <text:s/> (ODF drops plain leading/trailing spaces).
  assert(xml.includes('<text:span text:style-name="T_size_24">Big<text:s/></text:span>'));
  assert(xml.includes('<mstyle mathsize="24pt">'), "24pt formula");
  assert.equal(xml.split("<mstyle mathsize=").length, 2, "default-size formula has no mstyle");
  assert(!/draw:frame[^>]*svg:width/.test(xml), "LibreOffice sizes formula frames itself");
  assert(xml.includes('"MathBaselineAlignment" config:type="boolean">true'));
});

test("odt: withMathSize wraps inside the single top-level mrow", () => {
  const m = '<math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">x</annotation></semantics></math>';
  assert.equal(withMathSize(m, ODT_DEFAULT_SIZE_PT), m);
  assert.equal(withMathSize(m, 18), '<math><semantics><mrow><mstyle mathsize="18pt"><mi>x</mi></mstyle></mrow><annotation encoding="application/x-tex">x</annotation></semantics></math>');
  assert.equal(withMathSize("<math/>", 18), "<math/>", "unexpected shape is left alone");
});

test("fonts: precomputed OFL metrics match the font files", () => {
  for (const [key, bytes] of Object.entries(OFL_FONT_BYTES)) {
    const m = parseTtfMetrics(bytes);
    assert.equal(OFL_METRICS[key].unitsPerEm, m.unitsPerEm, `unitsPerEm for ${key}`);
    assert.deepEqual(OFL_METRICS[key].widths, m.widths, `widths for ${key}`);
  }
  const t = "Hello, Wörld — 123";
  assert.equal(metricsTextWidth(OFL_METRICS["serif-regular"], t, 11), ttfTextWidth(OFL_FONT_BYTES["serif-regular"], t, 11));
});

test("package root (node condition): engine, extended glyphs and fonts are loaded eagerly", async () => {
  const api = await import("../../dist/public-api/node.js");
  const { extendedMathFontsLoaded } = await import("../../dist/core/math/registry.js");
  assert(api.documentFontsLoaded(), "document fonts registered");
  assert(extendedMathFontsLoaded(), "extended glyph ranges marked loaded");
  assert(api.latexToHtml("\\text{Ж}").includes('data-c="416"'), "Cyrillic glyph available synchronously");
  assert.equal(typeof api.latexToOmml, "function", "same API as the browser entry");
  const pkg = JSON.parse((await import("node:fs")).readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.exports["."].browser, "./dist/public-api/index.js");
  assert.equal(pkg.exports["."].node, "./dist/public-api/node.js");
});
