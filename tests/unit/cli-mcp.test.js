import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { spawnSync } from "node:child_process";
import { runCli } from "../../dist/cli/index.js";
import { createMcpHandler, serveStdio } from "../../dist/mcp/server.js";
import { checkArguments } from "../../dist/mcp/tools.js";
import { placeholderPng } from "../../dist/assets/png/placeholder.js";

const repo = path.resolve(import.meta.dirname, "../..");
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "velo-mcp-")));
const write = (dir, name, content) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), content);
  return path.join(dir, name);
};

/** Runs the CLI in this process, capturing what it prints. */
async function cli(...argv) {
  const out = [], err = [];
  const { write: w1 } = process.stdout, { write: w2 } = process.stderr;
  process.stdout.write = (s) => (out.push(s), true);
  process.stderr.write = (s) => (err.push(s), true);
  try {
    const code = await runCli(argv);
    return { code, out: out.join(""), err: err.join("") };
  } finally {
    process.stdout.write = w1;
    process.stderr.write = w2;
  }
}

test("cli: init, inspect and render", async () => {
  const dir = path.join(tmp(), "new");
  assert.equal((await cli("init", dir)).code, 0);
  assert.match((await cli("init", dir)).err, /already exists/);
  const md = path.join(dir, "invoice.md"), json = path.join(dir, "invoice.json");
  assert.match((await cli("inspect", md)).out, /items\[\]\.price {2}\(currency:ARS\)/);
  const r = await cli("render", md, "-d", json, "-o", path.join(dir, "sub/a.pdf"), `--out=${path.join(dir, "a.docx")}`);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /a\.pdf \(1 page\)/);
  assert(fs.existsSync(path.join(dir, "a.docx")));
  const missing = await cli("render", md);
  assert.equal(missing.code, 1);
  assert.match(missing.err, /Missing data: number, company\.name/);
  assert(!fs.existsSync(path.join(dir, "invoice.pdf")), "nothing is written on error");
});

test("cli: images next to the template, warnings on stderr, .json documents", async () => {
  const dir = tmp();
  write(dir, "img/l.png", placeholderPng());
  const md = write(dir, "t.md", "![l](img/l.png) $\\frac{a$");
  const r = await cli("render", md);
  assert.equal(r.code, 0, r.err);
  assert.match(r.err, /warning: Invalid formula/);
  assert(fs.existsSync(path.join(dir, "t.pdf")));
  assert.match((await cli("render", write(dir, "r.md", "![l](https://x.org/a.png)"))).err, /not a local file/);
  assert.match((await cli("render", write(dir, "d.json", "{}"))).err, /not a velo-text document/);
});

test("cli: helpful errors", async () => {
  const dir = tmp();
  const md = write(dir, "t.md", "{{x}}");
  for (const [argv, re] of [
    [["render"], /takes one template/], [["render", md, "-o", "x.exe"], /must end in/], [["render", md, "--wat"], /available: -d/],
    [["render", md, "-d"], /needs a value/], [["render", md, "-d", write(dir, "b.json", "{")], /not valid JSON/], [["render", md, "-d", write(dir, "l.json", "[]")], /JSON object/],
    [["render", path.join(dir, "no.md")], /File not found/], [["render", md, "--missing", "x"], /must be error/], [["foo"], /unknown command/],
    [["mcp", "x"], /use --root/], [["mcp", "--root", path.join(dir, "no")], /not found/], [["init", "a", "b"], /one folder/],
  ]) {
    const r = await cli(...argv);
    assert.equal(r.code, 1, argv.join(" "));
    assert.match(r.err, re);
  }
  assert.match((await cli()).out, /Usage:/);
  assert.match((await cli("inspect", write(dir, "p.md", "x ![a](a.png)"))).out, /needs no data[\s\S]*a\.png/);
});

const CAPS = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
const rpc = (method, params = {}, id = 1) => ({ jsonrpc: "2.0", id, method, params });
const server = (root) => {
  const handle = createMcpHandler({ root, version: "9.9.9" });
  return { handle, call: async (name, args) => (await handle(rpc("tools/call", { name, arguments: args }))).result };
};

test("mcp: handshake of earlier protocol versions", async () => {
  const { handle } = server(tmp());
  const init = async (v) => (await handle(rpc("initialize", { protocolVersion: v }))).result;
  assert.equal((await init("2025-06-18")).protocolVersion, "2025-06-18");
  assert.equal((await init("1999-01-01")).protocolVersion, "2025-11-25");
  assert.equal(await handle({ jsonrpc: "2.0", method: "notifications/initialized" }), undefined);
  assert.deepEqual((await handle(rpc("ping"))).result, {});
  const { tools, ttlMs } = (await handle(rpc("tools/list"))).result;
  assert.deepEqual(tools.map((t) => t.name), ["save_template", "list_templates", "fill_template", "create_document", "inspect_template", "get_syntax_guide"]);
  assert(ttlMs === undefined && tools.every((t) => t.inputSchema.type === "object" && !("run" in t)));
});

test("mcp: stateless protocol 2026-07-28", async () => {
  const { handle } = server(tmp());
  const d = (await handle(rpc("server/discover", { _meta: CAPS }))).result;
  assert.deepEqual([d.resultType, d.supportedVersions, d.cacheScope], ["complete", ["2026-07-28"], "public"]);
  assert.equal(d._meta["io.modelcontextprotocol/serverInfo"].version, "9.9.9");
  const list = (await handle(rpc("tools/list", { _meta: CAPS }))).result;
  assert(list.resultType === "complete" && list.ttlMs > 0);
  const old = (await handle(rpc("tools/list", { _meta: { ...CAPS, "io.modelcontextprotocol/protocolVersion": "1900-01-01" } }))).error;
  assert.equal(old.code, -32022);
  assert.deepEqual(old.data, { supported: ["2026-07-28"], requested: "1900-01-01" });
  assert.equal((await handle(rpc("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } }))).error.code, -32602);
});

test("mcp: protocol errors", async () => {
  const { handle } = server(tmp());
  assert.equal((await handle(rpc("nope"))).error.code, -32601);
  assert.equal((await handle(rpc("tools/call", { name: "nope" }))).error.code, -32602);
  assert.equal((await handle({ id: 1 })).error.code, -32600);
  assert.equal((await handle({ jsonrpc: "2.0", id: 1 })).error.code, -32600);
  assert.equal(await handle({ jsonrpc: "2.0", id: 1, result: {} }), undefined);
});

test("mcp: create_document writes files and never replaces one by accident", async () => {
  const dir = tmp();
  const { call } = server(dir);
  const args = { markdown: "# Hi {{n}}", data: { n: "Ada" }, output_paths: ["o/a.pdf", "a.odt"] };
  const ok = await call("create_document", args);
  assert.equal(ok.isError, false, ok.content[0].text);
  assert.deepEqual(ok.structuredContent.files.map((f) => f.path), [path.join(dir, "o/a.pdf"), path.join(dir, "a.odt")]);
  assert.match((await call("create_document", args)).content[0].text, /overwrite: true/);
  assert.equal((await call("create_document", { ...args, overwrite: true })).isError, false);
  const gap = await call("create_document", { markdown: "{{x}} {{y}}", output_paths: ["g.pdf"] });
  assert(gap.isError && /Missing data: x, y/.test(gap.content[0].text) && !fs.existsSync(path.join(dir, "g.pdf")));
  write(dir, "t/t.md", "{{v}} ![l](l.png)");
  write(dir, "t/l.png", placeholderPng());
  write(dir, "d.json", '{"v":1}');
  assert.equal((await call("fill_template", { template: "t/t.md", data_path: "d.json", output_paths: ["t.pdf"] })).isError, false);
});

test("mcp: a template is written once and then only filled in", async () => {
  const dir = tmp();
  const { call } = server(dir);
  assert.match((await call("list_templates")).content[0].text, /save_template/);
  assert.match((await call("fill_template", { template: "contract", output_paths: ["a.pdf"] })).content[0].text, /no template "contract".*None is saved/);
  const markdown = "---\ndescription: Service contract\n---\n# Contract\n\n![Logo](logo.png)\n\nFor **{{client.name}}**: {{price | currency:USD}}\n\n{{#if trial}}\nFirst month free.\n{{/if}}";
  const saved = await call("save_template", { name: "legal/contract", markdown });
  assert.equal(saved.isError, false, saved.content[0].text);
  assert.match(saved.content[0].text, /Put these images in templates\/legal\/.*logo\.png/);
  assert.deepEqual(saved.structuredContent.sampleData, { client: { name: "name" }, price: 1234.5, trial: true });
  write(dir, "templates/legal/logo.png", placeholderPng());
  write(dir, "templates/broken.md", "{{#if x}}");

  const { templates } = (await call("list_templates")).structuredContent;
  assert.deepEqual(templates[1], { name: "legal/contract", title: "Contract", description: "Service contract", required: ["client.name", "price"], optional: ["trial"] });
  assert(templates[0].name === "broken" && templates[0].error);
  assert.equal((await call("inspect_template", { template: "legal/contract" })).structuredContent.markdown, `${markdown}\n`);

  const made = await call("fill_template", { template: "legal/contract", data: { client: { name: "Ada" }, price: 500 }, output_paths: ["ada.pdf", "ada.docx"] });
  assert.deepEqual([made.isError, made.structuredContent?.warnings], [false, []], made.content[0].text);
  const gap = await call("fill_template", { template: "legal/contract", data: {}, output_paths: ["b.pdf"] });
  assert(/Missing data: client\.name, price/.test(gap.content[0].text) && !fs.existsSync(path.join(dir, "b.pdf")));
  assert.match((await call("fill_template", { template: "nope", output_paths: ["b.pdf"] })).content[0].text, /Available: broken, legal\/contract/);

  assert.match((await call("save_template", { name: "legal/contract", markdown: "x" })).content[0].text, /already exists/);
  assert.match((await call("save_template", { name: "legal/contract", markdown: "Fixed text", overwrite: true })).content[0].text, /^Replaced[\s\S]*no \{\{variables/);
  assert.match((await call("save_template", { name: "bad", markdown: "x\n{{a-b}}" })).content[0].text, /^Line 1:/);
  assert(!fs.existsSync(path.join(dir, "templates/bad.md")), "a template with mistakes is not saved");
  for (const name of ["../x", "/x", "a//b", ".git", "a.md", "", "a\\b"]) assert.match((await call("save_template", { name, markdown: "x" })).content[0].text, /not a valid template name/, name);
});

test("mcp: stays inside its folder, symbolic links included", async () => {
  const dir = tmp(), outside = tmp();
  write(outside, "s.md", "secret");
  write(outside, "s.png", placeholderPng());
  fs.symlinkSync(outside, path.join(dir, "link"));
  const { call } = server(dir);
  for (const [tool, args] of [
    ["create_document", { markdown: "x", output_paths: [path.join(outside, "a.pdf")] }],
    ["create_document", { markdown: "x", output_paths: ["../a.pdf"] }],
    ["create_document", { markdown: "x", output_paths: ["link/new/a.pdf"] }],
    ["create_document", { markdown: `![s](${path.join(outside, "s.png")})`, output_paths: ["b.pdf"] }],
    ["inspect_template", { template: path.join(outside, "s.md") }],
    ["fill_template", { template: "link/s.md", output_paths: ["c.pdf"] }],
  ]) {
    const r = await call(tool, args);
    assert(r.isError && /outside the allowed folder/.test(r.content[0].text), `${JSON.stringify(args)} ${r.content[0].text}`);
  }
  assert.deepEqual(fs.readdirSync(outside).sort(), ["s.md", "s.png"]);
});

test("mcp: inspect, guide and argument checks", async () => {
  const { call } = server(tmp());
  assert.match((await call("inspect_template", {})).content[0].text, /Missing argument "template"/);
  assert.match((await call("get_syntax_guide")).content[0].text, /\{\{#each/);
  assert.match((await call("create_document", { markdown: "x" })).content[0].text, /Missing argument "output_paths"/);
  const schema = { properties: { a: { type: "string", enum: ["x"] }, l: { type: "array", minItems: 1 } } };
  assert.match(checkArguments(schema, { b: 1 }), /Unknown argument/);
  assert.match(checkArguments(schema, { a: 1 }), /must be a string, not number/);
  assert.match(checkArguments(schema, { a: "y" }), /one of: x/);
  assert.match(checkArguments(schema, { l: [] }), /at least 1/);
});

test("mcp: stdio framing, parse errors, batches and cancellation", async () => {
  const input = new PassThrough(), output = new PassThrough();
  const got = [];
  output.on("data", (b) => got.push(...String(b).trim().split("\n").map((l) => JSON.parse(l))));
  const done = serveStdio({ root: tmp(), version: "1" }, input, output);
  input.write("not json\n\n");
  input.write(`${JSON.stringify(rpc("ping", {}, "p"))}\n`);
  input.write(`${JSON.stringify([rpc("ping", {}, 7), { jsonrpc: "2.0", method: "notifications/x" }])}\n`);
  input.write(`${JSON.stringify(rpc("tools/call", { name: "create_document", arguments: { markdown: "x", output_paths: ["x.pdf"] } }, "slow"))}\n`);
  input.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: "slow" } })}\n`);
  input.end();
  await done;
  assert.equal(got[0].error.code, -32700);
  assert(got.some((m) => m.id === "p") && got.some((m) => Array.isArray(m) && m.length === 1 && m[0].id === 7));
  assert(!got.some((m) => m.id === "slow"));
});

test("mcp: the real binary answers and exits when its input closes", () => {
  const r = spawnSync(process.execPath, [path.join(repo, "bin/velo-text.js"), "mcp", "--root", tmp()], { input: `${JSON.stringify(rpc("tools/list"))}\n`, encoding: "utf8", timeout: 20_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).result.tools.length, 6);
}, { timeout: 25_000 });

test("skill: installs for Claude Code, and the repo copy is current", () => {
  const names = fs.readdirSync(path.join(repo, "skill"));
  for (const n of names) assert.equal(fs.readFileSync(path.join(repo, ".cursor/skills/velo-text", n), "utf8"), fs.readFileSync(path.join(repo, "skill", n), "utf8"), `run: node bin/velo-text.js skill --no-claude --no-agents (${n})`);
  const head = fs.readFileSync(path.join(repo, "skill/SKILL.md"), "utf8").match(/^---\n([\s\S]*?)\n---/)[1];
  assert(head.replace(/\s+/g, " ").length < 1024 + 40);
  for (const m of fs.readFileSync(path.join(repo, "skill/SKILL.md"), "utf8").matchAll(/\]\((\w+\.md)\)/g)) assert(names.includes(m[1]), m[1]);
  const dir = tmp();
  const r = spawnSync(process.execPath, [path.join(repo, "bin/velo-text.js"), "skill", "--dir", dir], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert(fs.existsSync(path.join(dir, ".claude/skills/velo-text/markdown.md")));
});

test("syntax guide: every example in it parses", async () => {
  const { markdownToDocument } = await import("../../dist/markdown/index.js");
  const guide = fs.readFileSync(path.join(repo, "skill/markdown.md"), "utf8");
  const examples = [...guide.matchAll(/^```\n([\s\S]*?)^```$/gm)].map((m) => m[1]).filter((e) => !e.includes("…"));
  assert(examples.length >= 8);
  for (const e of examples) markdownToDocument(e);
});
