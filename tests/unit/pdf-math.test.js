/**
 * PDF math layout + image decoder tests.
 */
import { parseMath, mathVisualExtents, parseSvgPath, parseTransform, parseColor, helveticaWidthPt, pdfLiteralString } from "../../dist/export/pdf/equation.js";
import { decodePngImage, decodeImageForPdf, getInflate, ensureInflateLoaded } from "../../dist/export/pdf/image.js";
import { PdfWriter } from "../../dist/export/pdf/writer.js";
import { buildPdfPages } from "../../dist/export/pdf/layout-pages.js";
import { pageContentStream } from "../../dist/export/pdf/stream.js";
import { cssColorToPdfRgb, paintTextRun } from "../../dist/export/pdf/paint.js";
import { pdfFaceForMarks } from "../../dist/export/pdf/fonts.js";
import { validatePdf } from "../../dist/export/validate.js";
import { createDocument, createIdGenerator, createTable, createColumns, createParagraph, createText } from "../../dist/core/model/factories.js";
import zlib from "node:zlib";

test("math: fraction is typeset as vector outlines", () => {
  const m = parseMath("\\frac{a}{b}");
  assert(!m.error);
  assert(m.vector && / f\n/.test(m.vector), "filled glyph paths");
  assert(/ re f|h f/.test(m.vector), "fraction bar drawn as a filled rect");
  assert(m.widthPt > 0 && m.ascentPt > 0 && m.descentPt > 0);
  assert(m.runs.length === 0, "no font text runs needed");
});

test("math: metrics scale linearly with font size", () => {
  const a = parseMath("\\sqrt{x}", 10);
  const b = parseMath("\\sqrt{x}", 20);
  assert(Math.abs(b.widthPt - 2 * a.widthPt) < 1e-6);
  assert(Math.abs(b.ascentPt - 2 * a.ascentPt) < 1e-6);
});

test("math: display mode is taller for big operators", () => {
  const inline = parseMath("\\sum_{i=0}^{n} i", 11);
  const display = parseMath("\\sum_{i=0}^{n} i", 11, { display: true });
  assert(display.ascentPt + display.descentPt > inline.ascentPt + inline.descentPt);
});

test("math: color is carried to PDF fill operators", () => {
  const m = parseMath("{\\color{red} x} + y");
  assert(m.vector.includes("1 0 0 rg"), "red fill");
  assert(m.vector.includes("0 0 0 rg"), "default black fill");
});

test("math: cancel draws a stroked line", () => {
  const m = parseMath("\\cancel{x}");
  assert(/ l S\n/.test(m.vector));
});

test("math: SVG path parser normalises relative, H/V, Q/T and S commands", () => {
  const segs = parseSvgPath("m10 10 h5 v5 q1 1 2 2 t2 2 s1 1 2 2 L0 0 z");
  assert(segs[0].op === "M" && segs[0].pts[0][0] === 10);
  assert(segs[1].op === "L" && segs[1].pts[0][0] === 15 && segs[1].pts[0][1] === 10);
  assert(segs[2].op === "L" && segs[2].pts[0][1] === 15);
  assert(segs.filter((x) => x.op === "C").length === 3, "quadratics converted to cubics");
  assert(segs[segs.length - 1].op === "Z");
});

test("math: transforms and colours parse", () => {
  const m = parseTransform("translate(10,5) scale(2)");
  assert(m[0] === 2 && m[3] === 2 && m[4] === 10 && m[5] === 5);
  assert(parseTransform("matrix(1 0 0 1 3 4)")[4] === 3);
  assert(parseTransform(undefined)[0] === 1);
  assert(parseColor("#f00").join() === "1,0,0");
  assert(parseColor("rgb(0, 255, 0)").join() === "0,1,0");
  assert(parseColor("none") === null);
  assert(parseColor("currentColor") === undefined);
});

test("math: plain text widths", () => {
  const w1 = helveticaWidthPt("Hello", 11);
  const w2 = helveticaWidthPt("H", 11);
  assert(w1 > w2);
  assert(helveticaWidthPt("", 11) === 0);
  assert(helveticaWidthPt("\u00FF", 11) > 0, "unknown char falls back");
});

test("math: pdfLiteralString escapes", () => {
  const s = pdfLiteralString("a(b)\\c");
  assert(s === "(a\\(b\\)\\\\c)");
  const sym = pdfLiteralString("\u00F2");
  assert(sym.includes("\\362"), "octal escape for >127");
});

test("math: parseMath handles edge latex", () => {
  const empty = parseMath("");
  assert(empty.error, "empty input is reported");
  const unknownCmd = parseMath("\\unknown{a}");
  assert(unknownCmd.error && /undefined control sequence/i.test(unknownCmd.error));
  assert(unknownCmd.runs[0].text === "\\unknown{a}", "falls back to source text");
  const braces = parseMath("{a + b}");
  assert(!braces.error && braces.vector.length > 0);
  const delim = parseMath("E = mc^{2} \\left[ \\frac{1}{2} \\right]");
  assert(!delim.error && delim.ascentPt > parseMath("E = mc^{2}").ascentPt, "stretched brackets");
});

// ── PNG decoder ──
const RED_1x1_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("png: decode 1x1 with zlib inflate", async () => {
  const inflate = (data) => new Uint8Array(zlib.inflateSync(data));
  const img = await decodePngImage(new Uint8Array(RED_1x1_PNG), inflate);
  assert(img && img.widthPx === 1 && img.heightPx === 1);
  assert(img.rgb && img.rgb.length === 3);
});

test("png: rejects bad input", async () => {
  const inflate = (data) => new Uint8Array(zlib.inflateSync(data));
  assert(await decodePngImage(new Uint8Array([1, 2, 3]), inflate) === null);
  // valid header but corrupt data
  const corrupt = Buffer.from(RED_1x1_PNG);
  corrupt[30] = 0xff;
  const res = await decodePngImage(new Uint8Array(corrupt), inflate);
  // either null or fails gracefully
  assert(res === null || (res.widthPx >= 1));
});

test("png: getInflate resolves in node", async () => {
  const infl = await getInflate();
  assert(infl !== null, "node zlib inflate available");
});

test("png: ensureInflateLoaded resolves", async () => {
  await ensureInflateLoaded();
});

test("png: decodeImageForPdf jpeg passthrough and png decode", async () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 10, 74, 70, 73, 70]);
  const j = await decodeImageForPdf(jpeg, "image/jpeg");
  assert(j && j.jpeg && j.jpeg.length === jpeg.length);
  const p = await decodeImageForPdf(new Uint8Array(RED_1x1_PNG), "image/png");
  assert(p && p.rgb);
  const nope = await decodeImageForPdf(new Uint8Array([1]), "image/gif");
  assert(nope === null);
});

// ── PdfWriter end-to-end with equations + image ──
test("pdf: writer renders equations and embeds png", async () => {
  const g = createIdGenerator("pdf");
  const doc = createDocument({ idGenerator: g, clock: { nowIso: () => "2026-08-27T12:00:00.000Z" } });
  doc.root.children.push(
    { type: "heading", id: g.next(), level: 1, children: [{ type: "text", id: g.next(), text: "T" }] },
    { type: "paragraph", id: g.next(), children: [{ type: "text", id: g.next(), text: "Quadratic: " }, { type: "equation", id: g.next(), latex: "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}" }] },
    { type: "equation-block", id: g.next(), latex: "\\sum_{i=1}^{n} i" },
    { type: "horizontal-rule", id: g.next() },
  );
  doc.assets["img1"] = { id: "img1", kind: "image", mediaType: "image/png", storageKey: "k", sha256: "a".repeat(64), byteLength: RED_1x1_PNG.length, alt: "x" };
  doc.root.children.push({ type: "image", id: g.next(), assetId: "img1", widthUm: 20000, heightUm: 20000 });

  const chunks = [];
  const sink = { write: (c) => chunks.push(c), close: () => {} };
  const w = new PdfWriter({ clock: { nowIso: () => "2026-08-27T12:00:00.000Z" } });
  await w.write(doc, sink, { img1: { id: "img1", mediaType: "image/png", data: new Uint8Array(RED_1x1_PNG) } });
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { bytes.set(c, off); off += c.length; }
  const issues = validatePdf(bytes).filter((i) => i.severity === "error");
  assert(issues.length === 0, `pdf errors: ${issues.map((i) => i.message).join("; ")}`);
  const text = new TextDecoder().decode(bytes);
  assert(text.includes("/F2"), "Symbol font registered");
  assert(text.includes("/XObject"), "image XObject");
  assert(text.includes("/F3"), "Helvetica-Oblique for math");
  assert(!text.includes(" re B\n"), "no box around formulas");
  assert(total > 500);
});

test("pdf: image XObject stream is raw DeviceRGB bytes", async () => {
  const { encodePngRgb } = await import("../../dist/export/images/png-encode.js");
  const rgb = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30]);
  const png = encodePngRgb(rgb, 2, 2);
  const g = createIdGenerator("px");
  const doc = createDocument({ idGenerator: g, clock: { nowIso: () => "2026-08-27T12:00:00.000Z" } });
  doc.root.children.push({ type: "image", id: g.next(), assetId: "px", widthUm: 20000, heightUm: 20000 });
  const chunks = [];
  await new PdfWriter({ clock: { nowIso: () => "2026-08-27T12:00:00.000Z" } }).write(doc, { write: (c) => chunks.push(c), close: () => {} }, {
    px: { id: "px", mediaType: "image/png", data: png },
  });
  const bytes = concatChunks(chunks);
  const got = extractImageStream(bytes);
  assert(got && got.length === 12);
  assert(got[0] === 255 && got[4] === 255 && got[8] === 255);
  assert(got[9] === 10 && got[10] === 20 && got[11] === 30);
});

function concatChunks(chunks) {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { bytes.set(c, off); off += c.length; }
  return bytes;
}

function extractImageStream(pdf) {
  const ascii = (s) => new TextEncoder().encode(s);
  const imgAt = indexOfBytes(pdf, ascii("/Subtype /Image"));
  if (imgAt < 0) return null;
  const streamAt = indexOfBytes(pdf, ascii("stream\n"), imgAt);
  if (streamAt < 0) return null;
  const start = streamAt + 7;
  const lenMatch = new TextDecoder().decode(pdf.subarray(imgAt, streamAt)).match(/\/Length (\d+)/);
  if (!lenMatch) return null;
  return pdf.subarray(start, start + Number(lenMatch[1]));
}

function indexOfBytes(hay, needle, from = 0) {
  outer: for (let i = from; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

test("pdf: table rows share a contiguous grid", () => {
  const g = createIdGenerator("tbl");
  const doc = createDocument({ idGenerator: g, clock: { nowIso: () => "2026-08-27T12:00:00.000Z" } });
  const table = createTable(g, 2, 2);
  table.rows[0].cells[0].blocks[0].children[0].text = "Item";
  table.rows[0].cells[1].blocks[0].children[0].text = "Qty";
  table.rows[1].cells[0].blocks[0].children[0].text = "Widget";
  table.rows[1].cells[1].blocks[0].children[0].text = "233";
  doc.root.children.push(table);
  const pages = buildPdfPages(doc);
  const { stream } = pageContentStream(pages[0], doc, new Map());
  const rects = [...stream.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re S/g)].map((m) => ({
    x: Number(m[1]), y: Number(m[2]), w: Number(m[3]), h: Number(m[4]),
  }));
  assert(rects.length === 4, `expected 4 cell rects, got ${rects.length}`);
  const h = rects[0].h;
  assert(rects.every((r) => r.h === h), "all cells use the same row height");
  const row0Left = rects[0];
  const row1Left = rects[2];
  assert(row0Left.x === row1Left.x, "columns stay aligned");
  assert(Math.abs(row0Left.y - (row1Left.y + row1Left.h)) < 0.01, "no gap between consecutive rows");
  assert(Math.abs(rects[0].w + rects[1].w - 481) < 1, "table uses the full content width");
});

test("pdf: header cells center their text", () => {
  const g = createIdGenerator("th");
  const doc = createDocument({ idGenerator: g, clock: { nowIso: () => "2026-08-27T12:00:00.000Z" } });
  const table = createTable(g, 2, 2);
  table.rows[0].header = true;
  table.rows[0].cells[0].blocks[0].children[0].text = "Item";
  table.rows[0].cells[1].blocks[0].children[0].text = "Qty";
  table.rows[1].cells[0].blocks[0].children[0].text = "Widget";
  doc.root.children.push(table);
  const pages = buildPdfPages(doc);
  const { stream } = pageContentStream(pages[0], doc, new Map());
  const tms = [...stream.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/g)].map((m) => Number(m[1]));
  assert(tms[0] > 61, `header text should be inset from cell padding, got ${tms[0]}`);
});

test("pdf: inline math line uses chip extents so neighbors do not overlap", () => {
  const g = createIdGenerator("eqh");
  const doc = createDocument({ idGenerator: g, clock: { nowIso: () => "2026-08-27T12:00:00.000Z" } });
  const frac = { type: "equation", id: g.next(), latex: "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}" };
  doc.root.children.push({ type: "paragraph", id: g.next(), children: [{ type: "text", id: g.next(), text: "Above" }] });
  doc.root.children.push({ type: "paragraph", id: g.next(), children: [{ type: "text", id: g.next(), text: "Q " }, frac, { type: "text", id: g.next(), text: " end" }] });
  doc.root.children.push({ type: "paragraph", id: g.next(), children: [{ type: "text", id: g.next(), text: "Below" }] });
  const pages = buildPdfPages(doc);
  const ys = pages[0].lines.filter((l) => l.line.style.startsWith("paragraph")).map((l) => l.yPt);
  assert(ys.length >= 3);
  // Baseline gaps must fit the math chip plus a full text line on each side.
  const ext = mathVisualExtents(parseMath(frac.latex, 11));
  assert(ys[0] - ys[1] >= ext.abovePt + 11 * 0.2, `gap above math too small: ${ys[0] - ys[1]}`);
  assert(ys[1] - ys[2] >= ext.belowPt + 11 * 0.8, `gap below math too small: ${ys[1] - ys[2]}`);
});

test("pdf: inline math stays with preceding words when they fit", () => {
  const g = createIdGenerator("eq");
  const doc = createDocument({ idGenerator: g, clock: { nowIso: () => "2026-08-27T12:00:00.000Z" } });
  doc.root.children.push({
    type: "paragraph",
    id: g.next(),
    children: [
      { type: "text", id: g.next(), text: "See " },
      { type: "equation", id: g.next(), latex: "E = mc^2" },
      { type: "text", id: g.next(), text: " here." },
    ],
  });
  const pages = buildPdfPages(doc);
  const para = pages[0].lines.filter((l) => l.line.style.startsWith("paragraph"));
  assert(para.length === 1, `expected one line, got ${para.length}`);
  const kinds = para[0].line.segments.map((s) => s.kind);
  assert(kinds.includes("text") && kinds.includes("math"));
});

test("pdf: missing image placeholder does not crash", async () => {
  const g = createIdGenerator("pdf");
  const doc = createDocument({ idGenerator: g, clock: { nowIso: () => "2026-08-27T12:00:00.000Z" } });
  doc.root.children.push({ type: "image", id: g.next(), assetId: "nope", widthUm: 20000, heightUm: 20000 });
  const chunks = [];
  const sink = { write: (c) => chunks.push(c), close: () => {} };
  const w = new PdfWriter();
  await w.write(doc, sink, {});
  const total = chunks.reduce((n, c) => n + c.length, 0);
  assert(total > 200);
});

test("pdf: custom columns omit slot borders in PDF", () => {
  const g = createIdGenerator("cols");
  const doc = createDocument({ idGenerator: g, clock: { nowIso: () => "2026-08-27T12:00:00.000Z" } });
  const cols = createColumns(g, 2);
  cols.columns[0].blocks = [createParagraph(g, [createText(g, "Left")])];
  cols.columns[1].blocks = [createParagraph(g, [createText(g, "Right")])];
  doc.root.children.push(cols);
  const pages = buildPdfPages(doc);
  const { stream } = pageContentStream(pages[0], doc, new Map());
  assert(!/\[2\.5 2\] 0 d/.test(stream), "no dashed slot outline in PDF");
  assert(stream.includes("Left") && stream.includes("Right"));
});

test("pdf: image stays on one page instead of being split", () => {
  const g = createIdGenerator("keep");
  const doc = createDocument({ idGenerator: g, clock: { nowIso: () => "2026-08-27T12:00:00.000Z" } });
  for (let i = 0; i < 48; i++) {
    doc.root.children.push({
      type: "paragraph",
      id: g.next(),
      children: [{ type: "text", id: g.next(), text: "Filler paragraph used to push content to the page edge." }],
    });
  }
  doc.root.children.push({ type: "image", id: g.next(), assetId: "png", widthUm: 140000, heightUm: 110000 });
  const pages = buildPdfPages(doc);
  const hits = pages.flatMap((p, i) => p.lines.filter((l) => l.line.style.startsWith("image ")).map((l) => ({ i, y: l.yPt })));
  assert.equal(hits.length, 1, "image must appear on exactly one page");
  const page = pages[hits[0].i];
  const img = page.lines.find((l) => l.line.style.startsWith("image "));
  assert(img.yPt > page.marginPt, "image top stays inside the page");
  assert(hits[0].i === pages.length - 1 || pages[hits[0].i + 1].lines.every((l) => !l.line.style.startsWith("image ")));
});

test("pdf: cssColorToPdfRgb parses rgb() marks from the editor", () => {
  assert.equal(cssColorToPdfRgb("rgb(30, 102, 210)"), "0.118 0.400 0.824");
  assert.equal(cssColorToPdfRgb("rgb(169, 160, 81)"), "0.663 0.627 0.318");
  assert.equal(cssColorToPdfRgb("#1e66d2"), "0.118 0.400 0.824");
  assert.equal(cssColorToPdfRgb("rgb(102, 112, 133)"), "0.400 0.439 0.522");
});

test("pdf: paintTextRun paints rgb foreground and background", () => {
  const painted = paintTextRun("Kitchen sink", 72, 700, {
    sizePt: 12,
    color: "rgb(30, 102, 210)",
    background: "rgb(169, 160, 81)",
  });
  assert(painted.ops.includes("0.118 0.400 0.824 rg"), "blue foreground");
  assert(painted.ops.includes("0.663 0.627 0.318 rg"), "olive background");
});

test("pdf: italic uses document faces for all families", () => {
  assert.equal(pdfFaceForMarks(false, true), "Fi");
  assert.equal(pdfFaceForMarks(true, true, "Velo Serif"), "Fl");
  assert.equal(pdfFaceForMarks(false, true, "Velo Mono"), "Fm");
  assert.equal(pdfFaceForMarks(true, true, "Velo Display"), "Fp");
});