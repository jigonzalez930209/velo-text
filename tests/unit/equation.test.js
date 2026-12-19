import { validateLatex, latexToHtml, latexToMathml } from "../../dist/core/equation/index.js";
import { getIconSvg } from "../../dist/assets/icons/index.js";

test("equation: valid latex passes", () => {
  const r = validateLatex("a^2 + b^2 = c^2");
  assert(r.valid);
});

test("equation: forbidden command fails", () => {
  const r = validateLatex("\\input{/etc/passwd}");
  assert(!r.valid);
  assert(r.errors.some((e) => e.code === "forbidden-command"));
});

/** Characters drawn by the SVG (MathJax tags each glyph path with data-c="<hex>"). */
function glyphs(html) {
  return [...html.matchAll(/data-c="([0-9A-F]+)"/g)].map((m) => String.fromCodePoint(parseInt(m[1], 16))).join("");
}

test("equation: latexToHtml renders frac as MathJax SVG", () => {
  const html = latexToHtml("\\frac{a}{b}");
  assert(html.startsWith("<svg"), html.slice(0, 40));
  assert(html.includes('data-mml-node="mfrac"'));
  assert(glyphs(html) === "\u{1D44E}\u{1D44F}", "math italic a, b");
});

test("equation: latexToHtml nested frac sqrt superscript", () => {
  const html = latexToHtml("x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}");
  for (const node of ["mfrac", "msqrt", "msup"]) assert(html.includes(`data-mml-node="${node}"`), node);
  assert(glyphs(html).includes("±"));
  assert(!html.includes("\\frac") && !html.includes("\\sqrt"));
});

test("equation: latexToHtml maps sum int pi", () => {
  const g = glyphs(latexToHtml("\\sum_{n=1}^{\\infty} \\int \\pi"));
  for (const ch of ["∑", "∫", "∞", "\u{1D70B}"]) assert(g.includes(ch), ch);
});

test("equation: latexToHtml stretches left/right delimiters", () => {
  const html = latexToHtml("E = mc^2 \\left[ \\frac{1}{2} \\right]");
  assert(!html.includes("\\left") && !html.includes("\\right"));
  assert(glyphs(html).includes("[") && glyphs(html).includes("]"));
});

test("equation: latexToHtml maps extra greek and operators", () => {
  const g = glyphs(latexToHtml("\\Omega \\otimes \\notin \\lfloor x \\rfloor"));
  for (const ch of ["Ω", "⊗", "∉", "⌊", "⌋"]) assert(g.includes(ch), ch);
});

test("equation: latexToHtml supports environments and extensions", () => {
  assert(latexToHtml("\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}").includes('data-mml-node="mtable"'));
  assert(latexToHtml("\\mathbb{R}").startsWith("<svg"));
  assert(latexToHtml("\\ce{H2O -> H2 + O2}").startsWith("<svg"));
  assert(latexToHtml("\\begin{cases}a&b\\\\c&d\\end{cases}").startsWith("<svg"));
});

test("equation: invalid latex renders escaped source with error title", () => {
  const html = latexToHtml("\\frac{<b>");
  assert(html.includes("pde-equation-error"));
  assert(html.includes("&lt;b&gt;") && !html.includes("<b>"));
  assert(/title="[^"]+"/.test(html));
});

test("equation: validateLatex uses the real TeX parser", () => {
  assert(validateLatex("\\begin{aligned}a&=b\\\\c&=d\\end{aligned}").valid);
  assert(validateLatex("\\frac{a").errors[0].code === "unbalanced-braces");
  assert(validateLatex("\\nosuchmacro x").errors[0].code === "unknown-command");
  assert(validateLatex("\\begin{pmatrix}a").errors[0].code === "parse-error");
  assert(validateLatex("\\newcommand{\\x}{1}").errors[0].code === "forbidden-command");
  assert(validateLatex("\\href{javascript:alert(1)}{x}").errors[0].code === "forbidden-command");
  assert(validateLatex("\\definecolor{a}{rgb}{1,0,0}").valid, "\\def prefix must not match \\definecolor");
  assert(validateLatex("x".repeat(3000)).errors[0].code === "too-long");
});

test("equation: latexToMathml returns presentation MathML", () => {
  const mml = latexToMathml("x^2", { display: true });
  assert(mml.startsWith('<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"'));
  assert(mml.includes("<msup>") && !mml.includes("data-latex"));
  assert(latexToMathml("\\frac{") === null);
});

test("icons: getIconSvg uses currentColor by default", () => {
  const svg = getIconSvg("bold");
  assert(svg.includes("currentColor"));
  assert(svg.includes('width="16"'));
});

test("icons: color override works", () => {
  const svg = getIconSvg("equation", { color: "var(--pde-color-primary)", size: 20 });
  assert(svg.includes("var(--pde-color-primary)"));
  assert(svg.includes('width="20"'));
});

test("equation: latexSafetyErrors matches whole commands and escaped braces", async () => {
  const { latexSafetyErrors } = await import("../../dist/core/equation/index.js");
  assert(latexSafetyErrors("\\definecolor{a}{rgb}{1,0,0}").length === 0, "\\definecolor is not \\def");
  assert(latexSafetyErrors("\\left\\{ x \\right.").length === 0, "escaped brace is not a group");
  assert(latexSafetyErrors("\\def\\x{1}")[0].code === "forbidden-command");
  assert(latexSafetyErrors("a } b {")[0].code === "unbalanced-braces");
  const { validateDocument } = await import("../../dist/core/schema/validator.js");
  const { createDocument, createIdGenerator } = await import("../../dist/core/model/factories.js");
  const doc = createDocument({ idGenerator: createIdGenerator("v"), clock: { nowIso: () => "2026-01-01T00:00:00.000Z" } });
  doc.root.children.push({ type: "equation-block", id: "eb", latex: "\\left\\{ x \\right." });
  assert(validateDocument(doc).valid, JSON.stringify(validateDocument(doc).errors));
});
