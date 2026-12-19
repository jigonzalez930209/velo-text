/**
 * Page structure in all three formats: page geometry, sections, headers and
 * footers with page fields, footnotes and the table of contents.
 */
import { DocxWriter } from "../../dist/export/docx/writer.js";
import { OdtWriter } from "../../dist/export/odt/writer.js";
import { PdfWriter } from "../../dist/export/pdf/writer.js";
import { buildDocumentParts } from "../../dist/export/docx/document-xml.js";
import { buildPdfPages, headingPageNumbers } from "../../dist/export/pdf/layout-pages.js";
import {
  footnoteMarks,
  headerFooterSet,
  sectionGeometry,
  withFootnoteMarks,
  zonePieces,
} from "../../dist/export/layout/document-outline.js";
import { validateDocx, validateOdt } from "../../dist/export/validate.js";
import { createDocument, createIdGenerator } from "../../dist/core/model/factories.js";

const clock = { nowIso: () => "2026-01-01T00:00:00.000Z" };

function structuredDoc() {
  const g = createIdGenerator("s");
  const doc = createDocument({ idGenerator: g, clock });
  doc.metadata = { ...(doc.metadata ?? {}), title: "Report" };
  const T = (text) => ({ type: "text", id: g.next(), text });
  const P = (...children) => ({ type: "paragraph", id: g.next(), children });
  const F = (footnoteId, customMark) => ({ type: "footnote-ref", id: g.next(), footnoteId, ...(customMark ? { customMark } : {}) });
  doc.page.headerFooter = {
    header: { left: [T("{{documentTitle}}")], right: [T("Page {{pageNumber}} of {{totalPages}}")] },
    footer: { center: [{ type: "variable", id: g.next(), path: "date", source: "{{date}}" }] },
    firstPageDifferent: true,
    firstPageHeader: {},
  };
  doc.footnotes = {
    a: { id: "a", blocks: [P(T("Note A "), { type: "link", id: g.next(), href: "https://example.org", children: [T("link")] })] },
    b: { id: "b", blocks: [P(T("Note B"))] },
    c: { id: "c", blocks: [P(T("Note C"))] },
  };
  doc.root.children.push(
    { type: "heading", id: "h_intro", level: 1, children: [T("Intro")] },
    { type: "table-of-contents", id: g.next(), maxDepth: 2, leaderStyle: "dots" },
    { type: "page-break", id: g.next() },
    { type: "heading", id: "h_body", level: 2, children: [T("Body")] },
    P(T("x"), F("b"), T(" y"), F("c", "*"), T(" z"), F("a"), T(" again"), F("b")),
    { type: "section-break", id: g.next(), settings: { orientation: "landscape", restartPageNumbering: true, startPageNumber: 5 } },
    { type: "heading", id: "h_annex", level: 1, children: [T("Annex")] },
  );
  return doc;
}

async function bytesOf(Writer, doc) {
  const chunks = [];
  await new Writer({ clock }).write(doc, {}, { write(c) { chunks.push(c); }, close() {} });
  return chunks[0];
}
const text = (b) => new TextDecoder("utf-8").decode(b);

test("outline: footnotes are numbered by first reference; custom marks kept", () => {
  const doc = structuredDoc();
  assert.deepEqual([...footnoteMarks(doc)], [["b", "1"], ["c", "*"], ["a", "2"]]);
  const marked = withFootnoteMarks(doc);
  const refs = marked.root.children[4].children.filter((c) => c.type === "footnote-ref").map((c) => c.customMark);
  assert.deepEqual(refs, ["1", "*", "2", "1"]);
  assert.equal(doc.root.children[4].children[1].customMark, undefined, "source document untouched");
});

test("outline: section geometry swaps to the asked orientation and restarts numbering", () => {
  const doc = structuredDoc();
  const g = sectionGeometry(doc, { orientation: "landscape", startPageNumber: 3 });
  assert(g.landscape && g.widthUm === doc.page.heightUm && g.heightUm === doc.page.widthUm);
  assert.equal(g.startPageNumber, 3);
  assert.equal(sectionGeometry(doc, {}).startPageNumber, undefined);
  assert.equal(sectionGeometry(doc, { restartPageNumbering: true }).startPageNumber, 1);
});

test("outline: header/footer sets and page fields", () => {
  const set = headerFooterSet(structuredDoc().page.headerFooter);
  assert(set.titlePage && !set.evenAndOdd);
  assert.deepEqual(Object.keys(set.header).sort(), ["default", "first"]);
  assert.equal(headerFooterSet(undefined), null);
  const pieces = zonePieces([{ type: "text", id: "t", text: "P {{pageNumber}}/{{totalPages}} – {{documentTitle}}" }], { title: "R", date: "d" });
  assert.deepEqual(pieces, [{ text: "P ", marks: undefined }, { field: "pageNumber" }, { text: "/", marks: undefined }, { field: "totalPages" }, { text: " – ", marks: undefined }, { text: "R", marks: undefined }]);
});

test("pdf: footnote marks are raised and numbered; notes keep their links", () => {
  const pages = buildPdfPages(structuredDoc());
  const lines = pages.flatMap((p) => p.lines.map((e) => e.line));
  const marks = lines.flatMap((l) => l.segments).filter((s) => s.kind === "text" && s.risePt > 0).map((s) => s.text);
  assert.deepEqual(marks, ["1", "*", "2", "1"]);
  const notes = lines.filter((l) => l.style.startsWith("footnote ")).map((l) => l.segments.map((s) => s.text).join(""));
  assert.deepEqual(notes, ["1  Note B", "*  Note C", "2  Note A link"]);
  const page = pages.find((p) => p.lines.some((e) => e.line.style.startsWith("footnote ")));
  assert(page.uriLinks.some((u) => u.uri === "https://example.org"), "link inside a note is clickable");
  const headingPages = headingPageNumbers(structuredDoc());
  assert.deepEqual([...headingPages], [["h_intro", 1], ["h_body", 2], ["h_annex", 5]]);
});

test("docx: page size, sections, headers, footnotes and TOC", async () => {
  const doc = structuredDoc();
  const { xml, ctx } = buildDocumentParts(doc);
  // First section A4 portrait, closed by the break paragraph; last section landscape, restarting at 5.
  assert(xml.includes('<w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rIdHdr1"/>'));
  assert(xml.includes('<w:pgSz w:w="11906" w:h="16838"/>'));
  assert(xml.includes('<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>'));
  assert(xml.includes('<w:pgNumType w:start="5"/><w:titlePg/></w:sectPr></w:body>'));
  // Headings are bookmarks; the TOC links to them with cached page numbers.
  assert(xml.includes('w:name="_Toc_h_body"'));
  assert(xml.includes('<w:instrText xml:space="preserve"> TOC \\o &quot;1-2&quot; \\h \\z \\u </w:instrText>'));
  assert(xml.includes('<w:hyperlink w:anchor="_Toc_h_annex" w:history="1"><w:r><w:t xml:space="preserve">Annex</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>5</w:t></w:r>'));
  assert(xml.includes('w:leader="dot"'));
  // Footnotes: linked once, the repeat is only the mark.
  assert.equal(xml.split("<w:footnoteReference ").length - 1, 3);
  assert(xml.includes('<w:footnoteReference w:customMarkFollows="1" w:id="2"/><w:t>*</w:t>'));
  assert.deepEqual([...ctx.footnotes.ids], [["b", 1], ["c", 2], ["a", 3]]);
  // Header fields.
  const header = ctx.headerFooter.parts.find((p) => p.kind === "header" && p.type === "default").xml;
  assert(header.includes('<w:fldSimple w:instr=" PAGE ">') && header.includes('<w:fldSimple w:instr=" NUMPAGES ">'));
  assert(header.includes(">Report<"));

  const bytes = await bytesOf(DocxWriter, doc);
  const all = text(bytes);
  for (const part of ["/word/header1.xml", "/word/header2.xml", "/word/footer1.xml", "/word/footer2.xml", "/word/footnotes.xml"]) {
    assert(all.includes(`PartName="${part}"`), part);
  }
  assert(all.includes('<w:footnote w:type="separator" w:id="-1">'));
  assert(all.includes("word/_rels/footnotes.xml.rels") && all.includes('Target="https://example.org" TargetMode="External"'));
  assert(all.includes('<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>'));
  assert.deepEqual(validateDocx(bytes).filter((i) => i.severity === "error"), []);
});

test("odt: page layouts, master pages per section, notes, TOC and page breaks", async () => {
  const bytes = await bytesOf(OdtWriter, structuredDoc());
  const all = text(bytes);
  assert(all.includes('<style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21.000cm" fo:page-height="29.700cm" style:print-orientation="portrait"'));
  assert(all.includes('<style:page-layout style:name="pm2"><style:page-layout-properties fo:page-width="29.700cm" fo:page-height="21.000cm" style:print-orientation="landscape"'));
  assert(all.includes('<style:master-page style:name="Standard" style:page-layout-name="pm1">'));
  assert(all.includes('<style:master-page style:name="Section_1" style:page-layout-name="pm2">'));
  assert(all.includes('<text:page-number text:select-page="current">1</text:page-number>') && all.includes("<text:page-count>1</text:page-count>"));
  assert(all.includes("<style:header-first>"), "different first page");
  // The heading after the section break switches master page and restarts at 5.
  assert(all.includes('style:name="MP_Section_1_Heading_1" style:family="paragraph" style:parent-style-name="Heading_1" style:master-page-name="Section_1"><style:paragraph-properties style:page-number="5"/>'));
  // The page break becomes fo:break-before on the next paragraph.
  assert(all.includes('style:name="PB_Heading_2"') && all.includes('fo:break-before="page"'));
  assert(!all.includes("<text:page-break"));
  // Notes: explicit labels, repeat is a raised mark.
  assert(all.includes('<text:note-citation text:label="*">*</text:note-citation>'));
  assert.equal(all.split("<text:note ").length - 1, 3);
  assert(all.includes('<text:span text:style-name="Footnote_20_anchor">1</text:span>'));
  // TOC: source definition plus a filled body linking to heading bookmarks.
  assert(all.includes('<text:table-of-content-source text:outline-level="2">'));
  assert(all.includes('xlink:href="#_Toc_h_annex"') && all.includes('<text:bookmark text:name="_Toc_h_annex"/>'));
  assert(all.includes("Annex<text:tab/>5"));
  assert.deepEqual(validateOdt(bytes).filter((i) => i.severity === "error"), []);
});

test("pdf: whole document still writes", async () => {
  const chunks = [];
  const res = await new PdfWriter({ clock }).write(structuredDoc(), { write(c) { chunks.push(c); }, close() {} });
  assert(res.pages >= 3);
});
