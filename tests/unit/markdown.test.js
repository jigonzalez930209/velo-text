import { markdownToDocument, MarkdownError } from "../../dist/markdown/index.js";
import { validateDocument } from "../../dist/core/schema/validator.js";

const blocks = (md, opts) => {
  const doc = markdownToDocument(md, opts);
  const { errors } = validateDocument(doc, { strict: false });
  assert.deepEqual(errors, [], JSON.stringify(errors));
  return doc.root.children;
};
const inlines = (md) => blocks(md)[0].children;
const plain = (nodes) => nodes.map((n) => n.text ?? n.source ?? (n.latex ? `$${n.latex}$` : n.children ? plain(n.children) : "|")).join("");
const failsAt = (md, line, re) => {
  try {
    markdownToDocument(md);
  } catch (e) {
    assert(e instanceof MarkdownError, String(e));
    assert.equal(e.line, line, `${e.message} (line ${e.line}, expected ${line})`);
    assert.match(e.message, re);
    return;
  }
  throw new Error(`expected an error for ${JSON.stringify(md)}`);
};

test("markdown: emphasis, code, escapes, links and hard breaks", () => {
  const n = inlines("a **b *c* d** _e_ ~~f~~ `g*h*` \\*i\\* snake_case_name [j **k**](https://x.org \"t\")  \nl\\\nm\nn");
  const marked = (t) => n.find((x) => x.text === t)?.marks;
  assert.deepEqual(marked("b "), { bold: true });
  assert.deepEqual(marked("c"), { bold: true, italic: true });
  assert.deepEqual(marked("e"), { italic: true });
  assert.deepEqual(marked("f"), { strike: true });
  assert.deepEqual(marked("g*h*"), { code: true });
  assert(plain(n).includes("*i* snake_case_name "), plain(n));
  const link = n.find((x) => x.type === "link");
  assert.equal(link.href, "https://x.org");
  assert.equal(link.title, "t");
  assert.equal(plain(link.children), "j k");
  assert.equal(n.filter((x) => x.type === "hard-break").length, 2);
  assert(plain(n).endsWith("m n"));
  assert.deepEqual(inlines("***x***")[0].marks, { bold: true, italic: true });
  assert.equal(plain(inlines("2 * 3 * 4 and a**b")), "2 * 3 * 4 and a**b");
});

test("markdown: autolinks", () => {
  const n = inlines("See https://example.com/a?b=1. Or <mailto:a@b.co>");
  assert.deepEqual(n.filter((x) => x.type === "link").map((x) => x.href), ["https://example.com/a?b=1", "mailto:a@b.co"]);
});

test("markdown: math is told apart from money", () => {
  assert.equal(inlines("Costs $5 and $10.").length, 1);
  assert.equal(inlines("From $100-$200").length, 1);
  assert.equal(inlines("So $E = mc^2$.")[1].latex, "E = mc^2");
  assert.equal(blocks("$$\n\\frac{a}{b}\n$$")[0].latex, "\\frac{a}{b}");
  assert.equal(blocks("$$x^2$$")[0].latex, "x^2");
  assert.equal(blocks("```math\nx\n```")[0].type, "equation-block");
});

test("markdown: blocks", () => {
  const md = "# T\n\nSub\n---\n\n***\n\n> q\n\n```js\nlet a;\n\n# no\n```\n\n[toc]\n\n\\pagebreak\n\n<!-- hidden\nstill -->\nend";
  assert.deepEqual(blocks(md).map((b) => b.type), ["heading", "heading", "horizontal-rule", "quote", "code-block", "table-of-contents", "page-break", "paragraph"]);
  assert.equal(blocks(md)[4].code, "let a;\n\n# no");
  assert.equal(blocks(md)[4].language, "javascript");
  assert.equal(blocks("```constructor\nx\n```")[0].language, "plain");
});

test("markdown: nested, ordered and task lists", () => {
  const [list] = blocks("1. a\n   - b\n     - c\n   - d\n2. e\n   more\n\n3. f");
  assert.equal(list.kind, "ordered");
  assert.deepEqual(list.items.map((i) => plain(i.content)), ["a", "e more", "f"]);
  assert.deepEqual(list.items[0].nested.items.map((i) => plain(i.content)), ["b", "d"]);
  assert.equal(plain(list.items[0].nested.items[0].nested.items[0].content), "c");
  assert.deepEqual(blocks("- [x] a\n- [ ] b")[0].items.map((i) => i.checked), [true, false]);
  assert.deepEqual(blocks("- a\n1. b").map((b) => b.kind), ["unordered", "ordered"]);
  assert.equal(blocks("- a\n  ```\n  x\n  y\n  ```")[0].items[0].content.filter((n) => n.marks?.code).length, 2);
});

test("markdown: tables keep pipes inside tags and code, and align", () => {
  const [t] = blocks("| a | b |\n| :-: | --: |\n| {{x | currency:USD}} | `p|q` \\| r |\n| only |");
  assert.equal(t.rows.length, 3);
  assert.equal(t.rows[1].cells[0].blocks[0].children[0].format, "currency:USD");
  assert.equal(plain(t.rows[1].cells[1].blocks[0].children), "p|q | r");
  assert.deepEqual(t.rows[1].cells.map((c) => c.blocks[0].align), ["center", "right"]);
  assert.equal(t.rows[0].header, true);
  assert.equal(blocks("a | b\n--- | ---\n1 | 2")[0].type, "table");
});

test("markdown: repeated rows, both ways of writing them", () => {
  const head = "| n | t |\n|---|---|\n";
  for (const md of [
    `${head}{{#each order.items as it}}\n| {{it.name}} | x |\n{{/each}}\n| Total | {{total}} |`,
    `${head}| {{#each order.items as it}}{{it.name}} | x {{/each}}|\n| Total | {{total}} |`,
  ]) {
    const [t] = blocks(md);
    assert.equal(t.rows.length, 3);
    assert.deepEqual(t.repeat, { path: "order.items", alias: "it", templateRowId: t.rows[1].id });
    assert.equal(plain(t.rows[1].cells[0].blocks[0].children), "{{it.name}}");
  }
  // A loop after a table is its own block.
  assert.deepEqual(blocks(`${head}| 1 | 2 |\n{{#each xs}}\ntext\n{{/each}}`).map((b) => b.type), ["table", "loop"]);
});

test("markdown: conditions and loops", () => {
  const [c] = blocks("{{#if a > 1}}\nyes\n\n{{#each xs as x}}\n- {{this.n}} {{x.m}}\n{{else}}\nnone\n{{/each}}\n{{else}}\nno\n{{/if}}");
  assert.equal(c.expression, "a > 1");
  assert.equal(plain(c.elseChildren[0].children), "no");
  const loop = c.children[1];
  assert.deepEqual([loop.type, loop.path, loop.alias], ["loop", "xs", "x"]);
  assert.equal(plain(loop.children[0].items[0].content), "{{x.n}} {{x.m}}");
  assert.equal(plain(loop.emptyChildren[0].children), "none");
  assert.equal(blocks("{{#each xs}}\n{{this.a}}\n{{/each}}")[0].children[0].children[0].path, "item.a");
  assert.equal(blocks("{{#each xs}}\n{{#if this.t == \"this one\"}}\nx\n{{/if}}\n{{/each}}")[0].children[0].expression, "item.t == \"this one\"");
});

test("markdown: callouts, columns and alignment", () => {
  const [a, b, cols, h] = blocks(":::tip Read me\nhi\n:::\n\n> [!CAUTION]\n> careful\n\n:::columns 60 40\nl\n+++\nr\n:::\n\n:::center\n# c\n:::");
  assert.deepEqual([a.variant, a.title], ["tip", "Read me"]);
  assert.deepEqual([b.variant, b.title], ["danger", "Peligro"]);
  assert.deepEqual(cols.columns.map((c) => Math.round(c.widthPct)), [60, 40]);
  assert.equal(h.align, "center");
  assert.equal(blocks("> [!NOTE]\n> x", { locale: "en-US" })[0].title, undefined);
  assert.equal(blocks(":::note\n:::info\nx\n:::\n:::")[0].children[0].type, "callout");
});

test("markdown: images become blocks, with size and alignment", () => {
  const doc = markdownToDocument("before ![Alt](a/my logo.png \"x\") ![Logo](./img/logo.png){width=50% align=center} after ![again](./img/logo.png)");
  const imgs = doc.root.children.filter((b) => b.type === "image");
  assert.equal(imgs.length, 2, "a source with spaces is not an image");
  assert.deepEqual([imgs[0].alt, imgs[0].widthUm, imgs[0].align], ["Logo", 85_000, "center"]);
  assert.equal(imgs[0].assetId, imgs[1].assetId);
  assert.deepEqual(doc.extensions.images, { img_logo: "./img/logo.png" });
});

test("markdown: footnotes", () => {
  const doc = markdownToDocument("a[^x]\n\n[^x]: note **b**\n  more");
  assert.equal(doc.root.children.length, 1);
  assert.equal(plain(doc.footnotes.fn_x.blocks[0].children), "note b more");
  assert.equal(doc.root.children[0].children[1].footnoteId, "fn_x");
});

test("markdown: front matter and options", () => {
  const md = "---\ntitle: \"My: doc\"\npage: letter\norientation: landscape\nmargin: 10\nheader: \"{{a | upper}} | | {{page}}/{{pages}}\"\nfooter: x\n# comment\n---\n# H";
  const doc = markdownToDocument(md, { footer: "y" });
  assert.equal(doc.metadata.title, "My: doc");
  assert.deepEqual([doc.page.widthUm, doc.page.heightUm, doc.page.marginUm.left], [279_400, 215_900, 10_000]);
  const { header, footer } = doc.page.headerFooter;
  assert.equal(header.left[0].format, "upper");
  assert.deepEqual(header.right.map((n) => n.path ?? n.text), ["pageNumber", "/", "totalPages"]);
  assert.equal(footer.center[0].text, "y");
  assert.equal(markdownToDocument("# Hello *you*").metadata.title, "Hello you");
  assert.equal(markdownToDocument("---\n\ntext").root.children[0].type, "horizontal-rule");
  assert.throws(() => markdownToDocument("x", { page: "B9" }));
  assert.throws(() => markdownToDocument("x", { margin: "wide" }));
  assert.throws(() => markdownToDocument("x", { locale: "no_such_locale!" }));
});

test("markdown: mistakes name the line and the fix", () => {
  failsAt("ok\n\n{{a-b}}", 3, /not a valid variable/);
  failsAt("{{name", 1, /never closes/);
  failsAt("a\n\n{{#if x}}\nb", 3, /not closed/);
  failsAt("{{#each xs}}\n{{#if a}}\n{{/each}}", 3, /line 2 is still open/);
  failsAt("{{/if}}", 1, /without a matching/);
  failsAt("x {{#if a}} y", 1, /not closed/);
  failsAt("x {{#each a}} y {{/each}}", 1, /line of its own/);
  failsAt("{{#if a = 1}}\nx\n{{/if}}", 1, /use ==/);
  failsAt("{{#if a + 1 > 2}}\nx\n{{/if}}", 1, /may only use/);
  failsAt("{{#each a b}}\nx\n{{/each}}", 1, /expected \{\{#each/);
  failsAt("{{#unless a}}", 1, /unknown tag/);
  failsAt("{{@index}}", 1, /itemIndex/);
  failsAt("---\ntittle: x\n---", 2, /available: title/);
  failsAt(":::box\nx\n:::", 1, /unknown block/);
  failsAt(":::tip\nx", 1, /not closed/);
  failsAt(":::", 1, /never opened/);
  failsAt(":::columns\na\n:::", 1, /at least two/);
  failsAt(":::columns 1 2 3\na\n+++\nb\n:::", 1, /one per column/);
  failsAt("```\nx", 1, /not closed/);
  failsAt("$$\nx", 1, /not closed/);
  failsAt("a[^z]", 1, /has no text/);
  failsAt("| a |\n|---|\n| 1 | 2 |", 3, /2 cells but the table has 1/);
  failsAt("| a |\n|---|\n{{#each x}}\n| 1 |\n| 2 |\n{{/each}}", 3, /exactly one row/);
  failsAt("| a |\n|---|\n{{#each x}}\n| 1 |", 3, /not closed/);
  failsAt("![a](b.png){width=big}", 1, /not a size/);
  failsAt("![a](b.png){size=1mm}", 1, /unknown image option/);
  failsAt("- x\n\n  | a |\n  |---|\n  | 1 |", 1, /move it out/);
});

test("markdown: hostile or odd input never hangs", () => {
  const cases = ["*".repeat(3000), "[".repeat(3000), "`".repeat(2000) + "a", "_a".repeat(1500), "**a ".repeat(800), "> ".repeat(300) + "x", "$".repeat(2000), "![".repeat(1000), "", "\n\n", "\u0000", "|\n|-|"];
  const start = performance.now();
  for (const c of cases) {
    try {
      markdownToDocument(c);
    } catch (e) {
      assert(e instanceof MarkdownError, `${c.slice(0, 10)}: ${e}`);
    }
  }
  assert(performance.now() - start < 3000, `took ${performance.now() - start} ms`);
});
