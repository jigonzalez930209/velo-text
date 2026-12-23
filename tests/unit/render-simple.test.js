import fs from "node:fs";
import { render, toPdf, toDocx, toOdt, inspectTemplate, MissingDataError, markdownToDocument } from "../../dist/public-api/node.js";
import { renderTemplate, inspectVariables } from "../../dist/template/resolver/resolver.js";
import { formatValue } from "../../dist/template/resolver/format.js";
import { buildPdfPages } from "../../dist/export/pdf/layout-pages.js";
import { pageContentStream } from "../../dist/export/pdf/stream.js";
import { buildDocument } from "../../dist/export/docx/document-xml.js";
import { validateDocx, validateOdt, validatePdf } from "../../dist/export/validate.js";
import { placeholderPng } from "../../dist/assets/png/placeholder.js";

const root = new URL("../../", import.meta.url);
const invoice = fs.readFileSync(new URL("templates/invoice.md", root), "utf8");
const invoiceData = JSON.parse(fs.readFileSync(new URL("templates/invoice.json", root), "utf8"));
const clock = { nowIso: () => "2026-01-01T00:00:00.000Z" };
const text = (doc) => JSON.stringify(doc).match(/"text":"[^"]*"/g)?.map((s) => s.slice(8, -1)).join("") ?? "";
const fill = (md, data) => text(renderTemplate(markdownToDocument(md), data).document.root.children);
const lines = (md) => buildPdfPages(markdownToDocument(md)).flatMap((p) => p.lines.map((l) => l.line));
const lineText = (l) => l.segments.map((s) => s.text ?? "").join("");

test("render: the bundled invoice works in every format, without warnings", async () => {
  for (const [format, check] of [["pdf", validatePdf], ["docx", validateDocx], ["odt", validateOdt]]) {
    const r = await render(invoice, format, invoiceData, { clock });
    assert.deepEqual(r.warnings, [], format);
    assert.deepEqual(check(r.bytes).filter((i) => i.severity === "error"), [], format);
    assert.equal(r.pages, format === "pdf" ? 1 : undefined);
  }
});

test("render: same input and clock, same bytes", async () => {
  for (const f of [toPdf, toDocx, toOdt]) {
    const [a, b] = await Promise.all([f(invoice, invoiceData, { clock }), f(invoice, invoiceData, { clock })]);
    assert(Buffer.from(a).equals(Buffer.from(b)));
  }
});

test("render: missing data is reported in full; a missing list hides its fields", async () => {
  const md = "{{a}} {{b.c}} {{d ?? \"x\"}} [l]({{url}}) ![i](i.png)\n\n| n |\n|---|\n{{#each items as item}}\n| {{item.x}} {{itemIndex}} |\n{{/each}}";
  const err = await toPdf(md).then(() => null, (e) => e);
  assert(err instanceof MissingDataError, String(err));
  assert.deepEqual([...err.missing].sort(), ["a", "b.c", "i.png", "items", "url"]);
  const inRow = await toPdf(md, { a: 1, b: { c: 1 }, url: "https://x.org", items: [{}] }, { images: { "i.png": placeholderPng() } }).then(() => null, (e) => e);
  assert.deepEqual(inRow.missing, ["item.x"]);
});

test("render: missing empty / keep", async () => {
  const empty = await render("A{{x}}B ![Alt](no.png)", "docx", {}, { missing: "empty" });
  assert.equal(empty.warnings.length, 2);
  const xml = (r) => new TextDecoder().decode(r.bytes);
  assert(!xml(empty).includes("{{x}}") && xml(empty).includes(">Alt<"));
  assert(xml(await render("A{{x}}B", "docx", {}, { missing: "keep" })).includes("{{x}}"));
});

test("render: images by source, sized to the page; bad files rejected", async () => {
  const r = await render("![a](./x/logo.png){width=20mm}", "pdf", {}, { images: { "x/logo.png": placeholderPng() } });
  assert.deepEqual(r.warnings, []);
  const bad = await toPdf("![a](a.png)", {}, { images: { "a.png": new Uint8Array(20) } }).then(() => null, (e) => e);
  assert.match(bad.message, /not a PNG/);
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 20"></svg>');
  assert.deepEqual((await render("![a](a.svg)", "pdf", {}, { images: { "a.svg": svg } })).warnings, []);
});

test("render: invalid formula is a warning, bad format an error, documents accepted", async () => {
  assert.match((await render("$\\frac{a$", "odt")).warnings[0], /Invalid formula/);
  assert.match((await render("x", "exe").then(() => null, (e) => e)).message, /pdf, docx or odt/);
  assert((await toPdf(markdownToDocument("Hi {{n}}"), { n: 1 })).length > 500);
  assert.match((await toPdf({ ...markdownToDocument("x"), id: "" }).then(() => null, (e) => e)).message, /Invalid document/);
});

test("inspectTemplate: fields, optional ones, images and usable sample data", async () => {
  const info = inspectTemplate("---\nfooter: \"{{page}} {{org}}\"\n---\n{{#if vip}}\n{{a.b | currency:USD}}\n{{/if}}\n{{c ?? \"-\"}} ![x](x.png)\n\n{{#each a.list as p}}\n{{p.name}} {{pIndex}}\n\n{{#each p.tags as t}}\n{{t}}\n{{/each}}\n{{/each}}");
  const by = Object.fromEntries(info.fields.map((f) => [f.path, f.required]));
  assert.deepEqual(by, { vip: false, "a.b": true, c: false, "a.list[]": true, "a.list[].name": true, "a.list[].tags[]": true, org: true });
  assert.deepEqual(info.images, ["x.png"]);
  assert.deepEqual(info.sampleData, { vip: true, a: { b: 1234.5, list: [{ name: "name", tags: ["text"] }] }, c: true, org: "org" });
  await toPdf(invoice, inspectTemplate(invoice).sampleData);
});

test("template: inline conditions may wrap variables and marks", () => {
  const md = "Hi {{#if a}}**{{name}}**{{#if b}}!{{/if}}{{else}}you{{/if}}.";
  assert.equal(fill(md, { a: true, b: true, name: "Ada" }), "Hi Ada!.");
  assert.equal(fill(md, { a: true, b: false, name: "Ada" }), "Hi Ada.");
  assert.equal(fill(md, { a: false }), "Hi you.", "a hidden variable is not required");
  assert.equal(fill("`{{#if a}}x{{/if}}`", {}), "{{#if a}}x{{/if}}");
});

test("template: rows see the item everywhere, are numbered and keep ids unique", () => {
  const md = "| a |\n|---|\n{{#each xs as x}}\n| {{xIndex}}{{#if x.on}}+{{/if}} [l]({{x.u}}) |\n{{/each}}";
  const { document, unusedVariables } = renderTemplate(markdownToDocument(md), { xs: [{ on: true, u: "https://a.b/1" }, { on: false, u: "https://a.b/2" }] });
  assert.equal(text(document.root.children), "a1+ l2 l");
  assert.deepEqual(JSON.stringify(document).match(/https:\/\/a\.b\/\d/g), ["https://a.b/1", "https://a.b/2"]);
  assert.deepEqual(unusedVariables, []);
  const ids = JSON.stringify(document).match(/"id":"[^"]+"/g);
  assert.equal(new Set(ids).size, ids.length);
});

test("template: a list repeated per item is one list; headers take data", () => {
  const doc = markdownToDocument("---\nheader: \"{{org}} | {{page}}\"\n---\n{{#each xs as x}}\n1. {{x}}\n{{/each}}");
  const { document } = renderTemplate(doc, { xs: ["a", "b"], org: "Acme" });
  assert.equal(document.root.children.length, 1);
  assert.equal(document.root.children[0].items.length, 2);
  assert.equal(document.page.headerFooter.header.left[0].text, "Acme");
  assert.equal(document.page.headerFooter.header.right[0].path, "pageNumber");
});

test("template: a date without time never changes day", () => {
  for (const tz of ["America/Argentina/Buenos_Aires", "Asia/Tokyo"]) {
    assert.equal(formatValue("2026-12-23", "date:dd/MM/yyyy", "es-AR", tz), "23/12/2026");
    assert.equal(formatValue("2026-12-23", "date:yyyy-MM-dd", "es-AR", tz), "2026-12-23");
    assert.equal(formatValue("2026-12-23", "date", "es-AR", tz), "23/12/2026");
  }
});

test("inspectVariables: finds variables at any depth", () => {
  const doc = markdownToDocument(":::tip\n{{a}}\n:::\n\n:::columns\n{{b}}\n+++\n[{{c}}](https://x.org)\n:::\n\n{{#if z}}\n{{d}}\n{{/if}}\n\nx[^1]\n\n[^1]: {{e}}");
  assert.deepEqual(inspectVariables(doc).map((v) => v.path), ["a", "b", "c", "d", "e"]);
});

test("pdf: a table after columns starts at the margin", () => {
  const doc = markdownToDocument(":::columns\na\n+++\nb\n:::\n\n| h1 | h2 |\n|---|---|\n| c | d |");
  const [page] = buildPdfPages(doc);
  const { stream } = pageContentStream(page, doc, new Map());
  const xs = [...stream.matchAll(/([\d.]+) [\d.]+ [\d.]+ [\d.]+ re S/g)].map((m) => Number(m[1]));
  assert.equal(xs.length, 4);
  assert.equal(xs[0], xs[2]);
  assert(Math.max(...xs) < page.widthPt - page.marginPt);
});

test("pdf: hard breaks, hanging indents, quotes and list items in callouts", () => {
  assert.deepEqual(lines("a\\\nb").map(lineText), ["a", "b"]);
  const long = "word ".repeat(40);
  const list = lines(`- ${long}`);
  assert(list.length > 1 && !list[0].indentPt && list[1].indentPt > 5);
  assert(!/^\s/.test(lineText(list[1])));
  assert(lines(`> ${long}`).every((l) => l.indentPt === 12));
  assert.deepEqual(lines(":::tip T\n1. a\n2. b\n   - c\n\n```\nd\n```\n:::").map((l) => lineText(l).trim()), ["T", "1. a", "2. b", "•  c", "d"]);
  const cols = lines(":::columns\n1. a\n2. b\n+++\nc\n:::")[0];
  assert(lineText(cols).includes("2. b"));
});

test("pdf: long tables repeat their header; titles never end a page alone", () => {
  const rows = Array.from({ length: 60 }, (_, i) => `| row${i} |`).join("\n");
  const pages = buildPdfPages(markdownToDocument(`| Head |\n|---|\n${rows}`)).map((p) => p.lines);
  assert(pages.length >= 2);
  for (const p of pages) {
    const cells = p.filter((l) => l.line.style.startsWith("table-cell"));
    assert.equal(lineText(cells[0].line), "Head");
    assert.equal(new Set(cells.map((c) => c.yPt)).size, cells.length, "rows do not overlap");
  }
  assert.equal(pages.flat().filter((l) => /^row/.test(lineText(l.line))).length, 60);
  for (let n = 25; n < 50; n++) {
    const p = buildPdfPages(markdownToDocument(`${"x\n\n".repeat(n)}:::tip Title\nbody\n:::`));
    assert(!p.some((page) => page.lines.at(-1)?.line.style.startsWith("callout-title")), `n=${n}`);
  }
});

test("docx: tables carry borders, fills and widths, and stay apart", () => {
  const xml = buildDocument(markdownToDocument("| a | b |\n|---|--:|\n| c | d |\n\n:::columns\nx\n+++\ny\n:::\n\n:::right\n# r\n:::"));
  assert(xml.includes('w:insideH w:val="single"') && xml.includes('w:fill="15803d"') && xml.includes("<w:tblHeader/>"));
  assert(xml.includes('</w:tbl><w:p/><w:tbl>') || xml.includes("</w:tbl><w:p></w:p><w:tbl>"));
  assert(!/<\/w:tbl><\/w:tc>/.test(xml));
  assert.match(xml, /w:val="Heading1"(\/>|><\/w:pStyle>)<w:jc w:val="right"\/>/);
});

test("odt: alignment, column widths and cell fills", async () => {
  const xml = new TextDecoder().decode(await toOdt("| a | longer header |\n|---|--:|\n| c | d |\n\n:::center\nx\n:::\n\n---"));
  assert(xml.includes('style:name="PA_center_Standard"') && xml.includes('fo:text-align="center"'));
  assert(xml.includes('fo:background-color="#15803d"') && xml.includes("Table1_C2") && xml.includes("<table:table-header-rows>"));
  assert(!xml.includes(">---<"));
});
