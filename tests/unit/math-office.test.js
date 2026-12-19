/**
 * Native equations in office formats: OMML (DOCX) and embedded MathML formula
 * objects (ODT), both produced from the shared MathJax engine.
 */
import { latexToOmml, OMML_NS } from "../../dist/export/docx/omml.js";
import { DocxWriter } from "../../dist/export/docx/writer.js";
import { OdtWriter } from "../../dist/export/odt/writer.js";
import { renderLatex, checkLatex, clearMathCache } from "../../dist/core/math/engine.js";
import { createDocument, createIdGenerator, createParagraph, createText } from "../../dist/core/model/factories.js";

const clock = { nowIso: () => "2026-01-01T00:00:00.000Z" };

function docWithEquations(latexInline, latexBlock) {
  const g = createIdGenerator("m");
  const doc = createDocument({ idGenerator: g, clock });
  doc.root.children.push(createParagraph(g, [createText(g, "a "), { type: "equation", id: g.next(), latex: latexInline }, createText(g, " b")]));
  doc.root.children.push({ type: "equation-block", id: g.next(), latex: latexBlock });
  return doc;
}

async function writeText(Writer, doc) {
  const chunks = [];
  await new Writer({ clock }).write(doc, {}, { write(c) { chunks.push(c); }, close() {} });
  // Office zips are written with STORE (no compression): parts are readable as text.
  return new TextDecoder("utf-8").decode(chunks[0]);
}

test("omml: fraction, script, radical and n-ary map to native elements", () => {
  const x = latexToOmml("\\sum_{i=1}^{n} \\frac{\\sqrt{x_i}}{y^2}");
  assert(x.startsWith("<m:oMath>"));
  assert(x.includes('<m:nary><m:naryPr><m:chr m:val="∑"/>'), x);
  assert(x.includes("<m:f>") && x.includes("<m:num>") && x.includes("<m:den>"));
  assert(x.includes("<m:rad>") && x.includes('<m:degHide m:val="1"/>'));
  assert(x.includes("<m:sSub>") && x.includes("<m:sSup>"));
  // The operand of the sum lives inside the n-ary body.
  assert(x.indexOf("<m:f>") > x.indexOf("<m:nary>") && x.indexOf("<m:f>") < x.indexOf("</m:nary>"));
});

test("omml: display wraps in oMathPara; delimiters, matrices, accents, roots", () => {
  assert(latexToOmml("x", true).startsWith("<m:oMathPara><m:oMath>"));
  assert(latexToOmml("\\left( \\frac{a}{b} \\right)").includes('<m:d><m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/>'));
  const m = latexToOmml("\\begin{matrix}1&2\\\\3&4\\end{matrix}");
  assert(m.includes("<m:m>") && (m.match(/<m:mr>/g) ?? []).length === 2 && m.includes('<m:count m:val="2"/>'));
  assert(latexToOmml("\\hat{x}").includes("<m:acc>"));
  assert(latexToOmml("\\sqrt[3]{x}").includes("<m:deg><m:r>"));
  assert(latexToOmml("\\binom{n}{k}").includes('<m:type m:val="noBar"/>'));
  const sin = latexToOmml("\\sin x");
  assert(sin.includes('<m:sty m:val="p"/></m:rPr><m:t xml:space="preserve">sin</m:t>'), sin);
  assert(!sin.includes("\u2061"), "invisible function application is dropped");
});

test("omml: escapes XML and rejects invalid latex", () => {
  const esc = latexToOmml("a < b \\text{\\&}");
  assert(esc.includes("&lt;") && esc.includes("&amp;"), esc);
  assert(latexToOmml("\\frac{a") === null);
  assert(latexToOmml("") === null);
  assert(OMML_NS.endsWith("/math"));
});

test("docx: equations are exported as native OMML", async () => {
  const xml = await writeText(DocxWriter, docWithEquations("E=mc^2", "\\int_0^1 x\\,dx"));
  assert(xml.includes(`xmlns:m="${OMML_NS}"`));
  assert(xml.includes('<m:oMath><m:r><m:rPr><m:sty m:val="i"/></m:rPr><m:t xml:space="preserve">E</m:t>'));
  assert(xml.includes("<m:oMathPara>") && xml.includes('<m:chr m:val="∫"/>'));
  assert(!xml.includes("$E=mc^2$"));
});

test("docx: invalid latex falls back to source text", async () => {
  const xml = await writeText(DocxWriter, docWithEquations("\\frac{a", "\\nosuch"));
  assert(xml.includes("$\\frac{a$") && xml.includes("$\\nosuch$"));
});

test("odt: equations are embedded MathML formula objects", async () => {
  const xml = await writeText(OdtWriter, docWithEquations("x^2", "\\frac{a}{b}"));
  assert(xml.includes('manifest:full-path="Object 1/" manifest:media-type="application/vnd.oasis.opendocument.formula"'));
  assert(xml.includes('manifest:full-path="Object 2/content.xml"'));
  assert(xml.includes('xlink:href="./Object 1"') && xml.includes('text:anchor-type="as-char"'));
  assert(xml.includes('<math xmlns="http://www.w3.org/1998/Math/MathML">'));
  assert(xml.includes('<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">'));
  assert(xml.includes('xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"'));
});

test("odt: invalid latex falls back to source text without formula object", async () => {
  const xml = await writeText(OdtWriter, docWithEquations("\\frac{a", "\\frac{b"));
  assert(!xml.includes("Object 1/"));
  assert(xml.includes("$\\frac{a$"));
});

test("engine: render is cached, never throws, and is deterministic", () => {
  clearMathCache();
  const a = renderLatex("\\alpha+\\beta");
  const b = renderLatex("\\alpha+\\beta");
  assert(a === b, "cache hit returns the same object");
  assert(renderLatex("\\alpha+\\beta", { display: true }) !== a, "display is a separate entry");
  for (let i = 0; i < 300; i++) renderLatex(`x_${i}`);
  assert(renderLatex("\\alpha+\\beta") !== a, "LRU evicted the old entry");
  assert(renderLatex("\\alpha+\\beta").svg === a.svg, "same output after re-render");
  assert(checkLatex("\\frac{").ok === false && checkLatex("x").ok);
  assert(renderLatex(null).ok === false);
});

test("engine: untrusted input cannot define macros or inject markup", () => {
  for (const src of ["\\def\\x{1}\\x", "\\newcommand{\\x}{1}", "\\require{html}", "\\href{javascript:alert(1)}{x}", "\\class{a}{b}", "\\style{color:red}{x}"]) {
    assert(!renderLatex(src).ok, src);
  }
  const r = renderLatex("\\text{<script>alert(1)</script>}");
  assert(r.ok && !r.svg.includes("<script>"));
});

test("engine: macro recursion is bounded", () => {
  const r = renderLatex("\\let\\a\\a \\a");
  assert(r.ok === false || r.ok === true, "returns instead of hanging");
});

test("engine: glyph ranges stay loaded across renders (mhchem then \\mathbb)", () => {
  clearMathCache();
  // Regression: after an mhchem render, a stale "not loaded" placeholder used to
  // make MathJax's sync font loader recurse until the stack overflowed.
  assert(renderLatex("\\mathbb{N}").ok);
  assert(renderLatex("\\ce{A -> B}").ok);
  const r = renderLatex("\\ce{A -> B}\\mathbb{N}");
  assert(r.ok, r.error);
  assert(r.svg.includes('data-c="2115"'), "real double-struck N glyph");
  const parts = ["\\mathbb{Z}", "\\ce{H2O <=> H+ + OH-}", "\\mathcal{L}", "\\mathfrak{g}", "\\xrightarrow{k}", "\\text{ñ}"];
  for (let i = 0; i < parts.length; i++) {
    for (const display of [false, true]) {
      const s = parts.slice(i).concat(parts.slice(0, i)).join(" ");
      assert(renderLatex(s, { display }).ok, s);
    }
  }
});

// ── Rules verified against LibreOffice 26.2 Math import (see export/odt/mathml-odf.ts) ──
import { toOdfMathml } from "../../dist/export/odt/mathml-odf.js";
import { portableText, combiningAccent } from "../../dist/core/math/portable.js";

const odf = (latex, display = false) => toOdfMathml(renderLatex(latex, { display }).mathml, latex);

test("odf mathml: single mrow in semantics with TeX annotation", () => {
  const x = odf("a \\neq 0");
  assert(x.startsWith('<math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mrow>'), x);
  assert(x.includes('<annotation encoding="application/x-tex">a \\neq 0</annotation>'));
  assert(odf("x", true).includes('display="block"'));
});

test("odf mathml: cases and matrix delimiters become fences", () => {
  const c = odf("\\begin{cases}a&b\\\\c&d\\end{cases}");
  assert(c.includes('<mo fence="true" stretchy="true">{</mo>'), c);
  assert(/<mo[^>]*fence="true"[^>]*stretchy="true"[^>]*><\/mo>|<mo[^>]*stretchy="true"[^>]*fence="true"[^>]*><\/mo>/.test(c), "empty closing fence kept");
  assert(odf("\\begin{pmatrix}1\\end{pmatrix}").includes('<mo fence="true" stretchy="true">(</mo>'));
});

test("odf mathml: mhchem arrows, subscripts and named operators", () => {
  const ce = odf("\\ce{CO2 -> C}");
  assert(ce.includes("&#x2192;") && !/&#xE4/i.test(ce), "private-use arrow mapped");
  assert(!ce.includes('stretchy="true">&#x2192;'), "lone arrow not stretchy");
  assert(/<msub><mrow><mi>CO<\/mi><\/mrow>(<mrow>)*<mn>2<\/mn>/.test(ce), ce);
  assert(!ce.includes("mphantom") && !ce.includes("mpadded"));
  assert(odf("\\lim_{n} x").includes("<mi>lim</mi>"));
  assert(!odf("\\sin x").includes("&#x2061;"));
});

test("odf mathml: binom, accents and letter variants", () => {
  const b = odf("\\binom{n}{k}");
  assert(b.includes("<mtable>") && !b.includes("mfrac"), b);
  const h = odf("\\hat{x}");
  assert(h.includes("&#x2C6;") && !h.includes("accent"), h);
  assert(odf("\\mathbb{N}\\mathcal{L}\\mathfrak{g}").includes("&#x2115;&#x2112;") || odf("\\mathbb{N}").includes("&#x2115;"));
  assert(odf("\\mathfrak{g}").includes("&#x1D524;"));
  assert(!odf("\\sum_{n}^{\\infty} x").includes('mathvariant="normal">&#x221E;'), "no nitalic on symbols");
  assert(odf("\\ce{C}").includes('mathvariant="normal">C<'), "upright letters keep normal");
});

test("portable: private-use and accent mapping", () => {
  assert(portableText("\uE429\uE428\uE408") === "→←⇌");
  assert(portableText("\uE4FF") === "→" && portableText("\uF000") === "");
  assert(combiningAccent("^") === "\u0302" && combiningAccent("\u2192") === "\u20D7" && combiningAccent("x") === "x");
});

test("omml: variants, mhchem base and arrows", () => {
  // Letters become Unicode math letters (readers that drop m:scr/m:sty still style them).
  const v = latexToOmml("\\mathbb{N}\\mathcal{L}\\mathbf{v}");
  assert(v.includes(">\u2115<") && v.includes(">\u2112<") && v.includes(">\u{1D42F}<"), v);
  assert(!v.includes("<m:scr"), "no m:scr left for converted letters");
  assert(latexToOmml("\\mathbf{2}").includes('<m:sty m:val="b"/>'), "digits keep m:sty");
  assert(latexToOmml("\\mathsf{A}").includes('<m:scr m:val="sans-serif"/>'), "unmapped variants keep m:scr");
  const ce = latexToOmml("\\ce{CO2 -> C}");
  assert(ce.includes("<m:sSub><m:e><m:r><m:rPr><m:sty m:val=\"p\"/></m:rPr><m:t xml:space=\"preserve\">CO</m:t>"), ce);
  assert(!ce.includes("<m:e></m:e>") && ce.includes(">→<"));
  assert(latexToOmml("\\hat{x}").includes('<m:chr m:val="\u0302"/>'));
});

test("engine: \\label works and does not leak between formulas", () => {
  assert(renderLatex("\\label{eq:a} x = 1").ok, "label in a single formula");
  assert(renderLatex("\\label{eq:a} y = 2").ok, "same label in another formula");
  assert(renderLatex("\\label{eq:a} y = 2", { display: true }).ok);
});

test("omml: n-ary body stops at the next relation", () => {
  const x = latexToOmml("\\sum_i x_i = 5");
  assert(x.indexOf("</m:nary>") < x.lastIndexOf(">=<"), x);
  const y = latexToOmml("\\int_0^1 f\\,dx \\leq 2");
  assert(y.indexOf("</m:nary>") < y.indexOf("≤"), y);
});

test("omml: function names become m:func with their argument", () => {
  const strip = (x) => x.replace(/<m:rPr>.*?<\/m:rPr>/g, "").replace(/ xml:space="preserve"/g, "").replace(/<m:r><m:t>([^<]*)<\/m:t><\/m:r>/g, "$1");
  const lim = strip(latexToOmml("\\lim_{x\\to 0}\\frac{\\sin x}{x}=1"));
  assert(lim.startsWith("<m:oMath><m:func><m:fName><m:limLow><m:e>lim</m:e>"), lim);
  assert(lim.includes("</m:fName><m:e><m:f><m:num><m:func><m:fName>sin</m:fName><m:e>x</m:e></m:func>"), lim);
  assert(lim.endsWith("</m:f></m:e></m:func>=1</m:oMath>"), "relation stays outside");
  assert(strip(latexToOmml("\\max(a,b)+1")).includes("<m:func><m:fName>max</m:fName><m:e>(a,b)</m:e></m:func>+1"));
  assert(strip(latexToOmml("\\log_2 n")).includes("<m:func><m:fName><m:sSub><m:e>log</m:e>"));
  assert(strip(latexToOmml("x=\\min")).includes("<m:func><m:fName>min</m:fName><m:e></m:e></m:func>"), "no argument");
});
