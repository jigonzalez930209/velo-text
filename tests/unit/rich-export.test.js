/**
 * Rich blocks (lists, task lists, code blocks, callouts, links) in all three
 * formats: DOCX and ODT now carry what the PDF and the editor show.
 */
import { DocxWriter } from "../../dist/export/docx/writer.js";
import { OdtWriter } from "../../dist/export/odt/writer.js";
import { PdfWriter } from "../../dist/export/pdf/writer.js";
import { buildDocumentParts } from "../../dist/export/docx/document-xml.js";
import { buildNumbering } from "../../dist/export/docx/rich-blocks.js";
import { TextStyles, writeSpaced } from "../../dist/export/odt/rich-blocks.js";
import { CALLOUT_STYLES, calloutStyle, isAllowedUri, taskMarker } from "../../dist/export/rich-style.js";
import { XmlWriter } from "../../dist/export/xml/writer.js";
import { validateDocx, validateOdt } from "../../dist/export/validate.js";
import { createDocument, createIdGenerator } from "../../dist/core/model/factories.js";

const clock = { nowIso: () => "2026-01-01T00:00:00.000Z" };

function richDoc() {
  const g = createIdGenerator("r");
  const doc = createDocument({ idGenerator: g, clock });
  const T = (text, marks) => ({ type: "text", id: g.next(), text, ...(marks ? { marks } : {}) });
  const P = (...children) => ({ type: "paragraph", id: g.next(), children });
  const item = (content, extra = {}) => ({ id: g.next(), content, ...extra });
  doc.root.children.push(
    P(T("see "), { type: "link", id: g.next(), href: "https://example.com/a?b=1&c=2", children: [T("site")] },
      T(" and "), { type: "link", id: g.next(), href: "javascript:alert(1)", children: [T("bad")] }),
    { type: "list", id: g.next(), kind: "ordered", items: [
      item([T("one", { bold: true })], { nested: { type: "list", id: g.next(), kind: "ordered", items: [item([T("one.one")])] } }),
      item([T("two")]),
    ] },
    { type: "list", id: g.next(), kind: "ordered", items: [item([T("again")])] },
    { type: "list", id: g.next(), kind: "bullet", items: [item([T("done")], { checked: true }), item([T("todo")], { checked: false })] },
    { type: "code-block", id: g.next(), language: "typescript", code: "const x = 1;\n  return x;" },
    { type: "callout", id: g.next(), variant: "warning", title: "Careful", children: [P(T("inside"))] },
    { type: "callout", id: g.next(), variant: "nope", children: [P(T("fallback"))] },
  );
  return doc;
}

async function bytesOf(Writer, doc) {
  const chunks = [];
  await new Writer({ clock }).write(doc, {}, { write(c) { chunks.push(c); }, close() {} });
  return chunks[0];
}

const text = (bytes) => new TextDecoder("utf-8").decode(bytes);

test("rich-style: shared palette, link allowlist and task markers", () => {
  assert.equal(calloutStyle("nope"), CALLOUT_STYLES.info);
  assert.equal(calloutStyle("danger").accent, "F43F5E");
  assert(isAllowedUri(" https://x.org ") && isAllowedUri("mailto:a@b.c") && isAllowedUri("HTTP://X"));
  assert(!isAllowedUri("javascript:alert(1)") && !isAllowedUri("data:text/html,x") && !isAllowedUri(undefined));
  assert.equal(taskMarker(true), "\u2612");
  assert.equal(taskMarker(false), "\u2610");
});

test("docx: links get external relationships; unsafe links become text", async () => {
  const { xml, ctx } = buildDocumentParts(richDoc());
  assert.equal(ctx.links.size, 1);
  assert.equal([...ctx.links.values()][0], "https://example.com/a?b=1&c=2");
  assert(xml.includes('<w:hyperlink r:id="rIdLink1"'));
  assert(xml.includes('<w:rStyle w:val="Hyperlink"/>'));
  assert(xml.includes(">bad<") && !xml.includes("javascript:"));
  const all = text(await bytesOf(DocxWriter, richDoc()));
  assert(all.includes('Id="rIdLink1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/a?b=1&amp;c=2" TargetMode="External"'));
});

test("docx: each list gets its own numbering instance; nested lists use deeper levels", () => {
  const { xml, ctx } = buildDocumentParts(richDoc());
  // ordered (+ its nested ordered list sharing the instance), ordered again, task list.
  assert.deepEqual(ctx.lists.map((l) => l.abstractId), [1, 1, 3]);
  assert(xml.includes('<w:ilvl w:val="1"/><w:numId w:val="1"/>'), "nested item at level 1 of the same list");
  assert(xml.includes('<w:ilvl w:val="0"/><w:numId w:val="2"/>'), "second list restarts");
  const numbering = buildNumbering(ctx.lists);
  assert(numbering.includes('<w:num w:numId="2"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/>'));
  // Task lists: no glyph and nothing between the (empty) label and the text.
  assert(numbering.includes('<w:numFmt w:val="none"/><w:suff w:val="nothing"/><w:lvlText w:val=""/>'));
  assert(xml.includes("\u2612 ") && xml.includes("\u2610 "));
});

test("docx: code block lines are coloured monospace paragraphs, callouts are shaded tables", () => {
  const { xml } = buildDocumentParts(richDoc());
  assert.equal(xml.split('<w:pStyle w:val="CodeBlock"/>').length - 1, 2, "one paragraph per line");
  assert(xml.includes('<w:color w:val="9333EA"/></w:rPr><w:t xml:space="preserve">const</w:t>'), "keyword colour");
  assert(xml.includes('<w:t xml:space="preserve">1  </w:t>'), "line numbers on by default");
  assert(xml.includes(`<w:left w:val="single" w:sz="24" w:space="0" w:color="${CALLOUT_STYLES.warning.accent}"/>`));
  assert(xml.includes(`<w:shd w:val="clear" w:color="auto" w:fill="${CALLOUT_STYLES.warning.tint}"/>`));
  assert(xml.includes(">Careful<") && xml.includes(">Info<"), "title, or the variant label when missing");
});

test("docx: package declares numbering and validates", async () => {
  const bytes = await bytesOf(DocxWriter, richDoc());
  const all = text(bytes);
  assert(all.includes('PartName="/word/numbering.xml"'));
  assert(all.includes('Target="numbering.xml"'));
  assert(all.includes('w:styleId="CodeBlock"') && all.includes('w:styleId="Hyperlink"'));
  assert.deepEqual(validateDocx(bytes).filter((i) => i.severity === "error"), []);
});

test("odt: marks become automatic text styles named after what they do", () => {
  const s = new TextStyles();
  assert.equal(s.nameFor({}), undefined);
  assert.equal(s.nameFor({ bold: true, italic: true }), "T_b_i");
  assert.equal(s.nameFor({ color: "2563EB", sizePt: 10.5 }), "T_c2563eb_size_10_5");
  const w = new XmlWriter();
  s.write(w);
  const xml = w.toString();
  assert(xml.includes('fo:font-weight="bold"') && xml.includes('fo:font-style="italic"'));
  assert(xml.includes('fo:color="#2563EB"') && xml.includes('fo:font-size="10.5pt"'));
});

test("odt: spaces survive (leading, runs, trailing) and tabs", () => {
  const w = new XmlWriter();
  writeSpaced(w, " a  b\tc ");
  assert.equal(w.toString(), '<text:s/>a<text:s text:c="2"/>b<text:tab/>c<text:s/>');
});

test("odt: lists, tasks, code, callouts and links", async () => {
  const bytes = await bytesOf(OdtWriter, richDoc());
  const xml = text(bytes);
  assert(xml.includes('<text:list text:style-name="Numbered">'));
  assert(xml.includes('<text:list text:style-name="Task">') && xml.includes("\u2612 done"));
  // Nested list inside its parent's list item.
  assert(/<text:list-item><text:p[^>]*><text:span text:style-name="T_b">one<\/text:span><\/text:p><text:list /.test(xml));
  assert(xml.includes('<text:p text:style-name="Code_Block_First">'));
  assert(xml.includes('<text:span text:style-name="T_c9333ea">const</text:span>'));
  assert(xml.includes('table:style-name="Callout_warning"') && xml.includes("Careful"));
  assert(xml.includes('style:name="Callout_info"') && xml.includes(`fo:border-left="0.06cm solid #${CALLOUT_STYLES.info.accent}"`));
  assert(xml.includes('xlink:href="https://example.com/a?b=1&amp;c=2"'));
  assert(xml.includes(">bad<") && !xml.includes("javascript:"));
  // Named styles referenced by content exist in styles.xml.
  for (const name of ["Numbered", "Bulleted", "Task", "Heading_1", "Quotations", "Code_Block", "Internet_20_link"]) {
    assert(xml.includes(`style:name="${name}"`), name);
  }
  assert.deepEqual(validateOdt(bytes).filter((i) => i.severity === "error"), []);
});

test("pdf: ordered lists count, nested lists are laid out, unsafe links are text", async () => {
  const chunks = [];
  await new PdfWriter({ clock }).write(richDoc(), { write(c) { chunks.push(c); }, close() {} });
  const pdf = Buffer.concat(chunks).toString("latin1");
  assert(!pdf.includes("javascript:"));
  assert.equal((pdf.match(/\/URI \(https:\/\/example\.com/g) ?? []).length, 1, "one link annotation");
  // Callout and code backgrounds use the shared palette.
  assert(pdf.includes("1.000 0.984 0.922 rg"), "warning tint");
  assert(pdf.includes("0.973 0.980 0.988 rg"), "code background");
});

test("pdf layout: numbering counts, nested items are indented, one checkbox per task", async () => {
  const { buildPdfPages } = await import("../../dist/export/pdf/layout-pages.js");
  const lines = buildPdfPages(richDoc()).flatMap((p) => p.lines.map((e) => e.line));
  const texts = lines.map((l) => l.segments.map((s) => (s.kind === "text" ? s.text : "")).join(""));
  assert(texts.includes("1. one") && texts.includes("2. two"), texts.join(" | "));
  assert(texts.some((t) => /^\s{4}1\. one\.one$/.test(t)), "nested list indented and numbered from 1");
  assert(texts.includes("1. again"), "a new list restarts");
  assert.equal(lines.filter((l) => l.style.startsWith("list-task")).length, 2);
  const code = lines.filter((l) => l.style.startsWith("code-line"));
  assert(code[0].style.includes(" start") && code.at(-1).style.endsWith(" end"));
  assert(code.every((l) => l.bandPt && l.bandPt.above > 0), "code lines carry their band");
});
