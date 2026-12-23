import fs from "node:fs";
import path from "node:path";
import { formatOf, readImages, readJsonObject, readTemplate, renderToFiles } from "./files.js";
import { installSkill, packageRootFromCliModule, type SkillInstallTargets } from "./install-skill.js";

const HELP = `velo-text — Markdown + data → PDF, Word and LibreOffice

Usage:
  velo-text init [folder]              Create a sample invoice template and its data
  velo-text render <template> [opts]   Create the document
  velo-text inspect <template>         Show the data and images a template needs
  velo-text mcp [--root <folder>]      Start the MCP server for AI agents (stdio)
  velo-text skill [opts]               Install the agent skill in this project

render:
  -d, --data <file.json>   Values for the {{variables}}
  -o, --out <file>         .pdf, .docx or .odt; repeat it for several (default: <template>.pdf)
  --missing <mode>         Missing data: error (default), empty or keep

skill:
  --dir <path>             Project root (default: current folder)
  --no-claude, --no-cursor, --no-agents   Skip .claude, .cursor or .agents

Try it:
  npx velo-text init
  npx velo-text render invoice.md -d invoice.json -o invoice.pdf

Docs: https://jigonzalez930209.github.io/velo-text/
`;

/** Options of the `skill` command. */
export function parseArgs(argv: string[]): {
  help: boolean;
  command: "skill" | "help";
  dir: string;
  targets: SkillInstallTargets;
} {
  const targets: SkillInstallTargets = { claude: true, cursor: true, agents: true };
  let dir = process.cwd();
  let command: "skill" | "help" = "skill";
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const target = a.match(/^--(no-)?(claude|cursor|agents)$/);
    if (a === "-h" || a === "--help" || a === "help") {
      help = true;
      command = "help";
    } else if (a === "skill") {
      command = "skill";
    } else if (a === "--dir") {
      const next = argv[++i];
      if (!next) throw new Error("--dir requires a path");
      dir = path.resolve(next);
    } else if (target) targets[target[2] as keyof SkillInstallTargets] = !target[1];
    else throw new Error(`unknown argument: ${a}`);
  }
  return { help, command, dir, targets };
}

/** Positional arguments and `--name value` options, with one-letter aliases. */
function readOptions(argv: string[], aliases: Record<string, string>): { args: string[]; options: Record<string, string[]> } {
  const args: string[] = [];
  const options: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith("-")) {
      args.push(a);
      continue;
    }
    const [flag = "", inline] = a.split(/=(.*)/s);
    const name = aliases[flag];
    if (!name) throw new Error(`unknown option ${flag}; available: ${Object.keys(aliases).join(", ")}`);
    const value = inline ?? argv[++i];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    (options[name] ??= []).push(value);
  }
  return { args, options };
}

const print = (text: string): void => void process.stdout.write(`${text}\n`);

function onlyTemplate(args: string[], command: string): string {
  if (args.length !== 1) throw new Error(`${command} takes one template, e.g. velo-text ${command} invoice.md`);
  return args[0]!;
}

async function renderCommand(argv: string[]): Promise<void> {
  const { args, options } = readOptions(argv, { "-d": "data", "--data": "data", "-o": "out", "--out": "out", "--missing": "missing" });
  const file = onlyTemplate(args, "render");
  const missing = options.missing?.at(-1) ?? "error";
  if (!["error", "empty", "keep"].includes(missing)) throw new Error(`--missing must be error, empty or keep, not "${missing}"`);
  const outputs = options.out ?? [`${file.replace(/\.[^./\\]+$/, "")}.pdf`];
  outputs.forEach(formatOf);
  const source = readTemplate(file, file);
  const data = options.data ? readJsonObject(options.data.at(-1)!, options.data.at(-1)!) : {};
  const images = await readImages(source, path.dirname(file), (p) => p);
  const { files, warnings } = await renderToFiles(source, data, outputs, { images, missing: missing as "error" });
  for (const f of files) print(`created ${f.path}${f.pages ? ` (${f.pages} page${f.pages > 1 ? "s" : ""})` : ""}`);
  for (const w of warnings) process.stderr.write(`warning: ${w}\n`);
}

async function inspectCommand(argv: string[]): Promise<void> {
  const file = onlyTemplate(readOptions(argv, {}).args, "inspect");
  const { inspectTemplate } = await import("../render/index.js");
  const info = inspectTemplate(readTemplate(file, file));
  print(info.fields.length ? "Data:" : "This template needs no data.");
  for (const f of info.fields) print(`  ${f.path}${f.format ? `  (${f.format})` : ""}${f.required ? "" : "  optional"}`);
  if (info.images.length) print(`\nImages:\n${info.images.map((i) => `  ${i}`).join("\n")}`);
  if (info.fields.length) print(`\nSample data:\n${JSON.stringify(info.sampleData, null, 2)}`);
}

function initCommand(argv: string[]): void {
  const { args } = readOptions(argv, {});
  if (args.length > 1) throw new Error("init takes one folder at most");
  const dir = args[0] ?? ".";
  const from = path.join(packageRootFromCliModule(import.meta.url), "templates");
  const names = ["invoice.md", "invoice.json"];
  for (const n of names) if (fs.existsSync(path.join(dir, n))) throw new Error(`${path.join(dir, n)} already exists; choose another folder: velo-text init <folder>`);
  fs.mkdirSync(dir, { recursive: true });
  for (const n of names) {
    fs.copyFileSync(path.join(from, n), path.join(dir, n));
    print(`created ${path.join(dir, n)}`);
  }
  print(`\nNow run:\n  npx velo-text render ${path.join(dir, names[0]!)} -d ${path.join(dir, names[1]!)}`);
}

async function mcpCommand(argv: string[]): Promise<void> {
  const { args, options } = readOptions(argv, { "--root": "root" });
  if (args.length) throw new Error(`mcp takes no arguments; use --root ${args[0]!}`);
  const root = options.root?.at(-1) ?? process.cwd();
  if (!fs.existsSync(root)) throw new Error(`--root folder not found: ${root}`);
  // stdout carries the protocol: anything else must go to stderr.
  console.log = console.info = console.error;
  const { serveStdio } = await import("../mcp/server.js");
  const pkg = JSON.parse(fs.readFileSync(path.join(packageRootFromCliModule(import.meta.url), "package.json"), "utf8")) as { version: string };
  await serveStdio({ root, version: pkg.version });
}

function skillCommand(argv: string[]): void {
  const { dir, targets } = parseArgs(argv);
  for (const f of installSkill(dir, targets).written) print(`wrote ${f}`);
  print("skill installed. Add the library with: npm install velo-text");
}

export async function runCli(argv: string[]): Promise<number> {
  try {
    const [command, ...rest] = argv;
    if (!command || argv.some((a) => a === "-h" || a === "--help") || command === "help") print(HELP.trimEnd());
    else if (command === "render") await renderCommand(rest);
    else if (command === "inspect") await inspectCommand(rest);
    else if (command === "init") initCommand(rest);
    else if (command === "mcp") await mcpCommand(rest);
    else if (command === "skill" || command.startsWith("--")) skillCommand(argv);
    else throw new Error(`unknown command "${command}"; run velo-text --help`);
    return 0;
  } catch (e) {
    process.stderr.write(`error: ${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  }
}
