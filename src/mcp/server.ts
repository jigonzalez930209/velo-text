/**
 * Model Context Protocol server over stdio, with no dependencies.
 *
 * Speaks both eras of the protocol: 2026-07-28 (stateless, version in every
 * request's `_meta`, `server/discover`) and the earlier ones that open with
 * an `initialize` handshake. https://modelcontextprotocol.io/specification
 */
import readline from "node:readline";
import type { Readable, Writable } from "node:stream";
import { checkArguments, createTools, type Tool } from "./tools.js";

const MODERN = ["2026-07-28"];
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const CACHE = { ttlMs: 3_600_000, cacheScope: "public" };
const META = "io.modelcontextprotocol/";

const INSTRUCTIONS =
  "velo-text turns Markdown plus data into PDF, Word (DOCX) and LibreOffice (ODT) files. "
  + "For documents that repeat (invoices, contracts, certificates): look in list_templates; if there is none, write the whole text once with save_template, leaving {{variables}} where the values change. After that, fill_template only takes the values. "
  + "For a one-off document use create_document. Call get_syntax_guide once before writing Markdown.";

type Json = Record<string, unknown>;

class RpcError extends Error {
  constructor(readonly code: number, message: string, readonly data?: unknown) {
    super(message);
  }
}

export interface McpServerOptions {
  /** Folder the server may read and write in. */
  root: string;
  version: string;
}

/** Answers one JSON-RPC message; undefined when it needs no answer. Exposed so other transports can reuse it. */
export function createMcpHandler(opts: McpServerOptions): (message: unknown) => Promise<Json | undefined> {
  const tools = createTools(opts.root);
  const serverInfo = { name: "velo-text", title: "velo-text", version: opts.version };
  const capabilities = { tools: {} };
  const cancelled = new Set<unknown>();
  const active = new Set<unknown>();

  async function dispatch(method: string, params: Json, modern: boolean): Promise<Json> {
    switch (method) {
      case "initialize": {
        const asked = params.protocolVersion as string;
        return { protocolVersion: LEGACY.includes(asked) ? asked : LEGACY[0], capabilities, serverInfo, instructions: INSTRUCTIONS };
      }
      case "server/discover":
        return { supportedVersions: MODERN, capabilities, instructions: INSTRUCTIONS, ...CACHE };
      case "ping":
        return {};
      case "tools/list":
        return { tools: tools.map(({ run: _run, ...tool }) => tool), ...(modern ? CACHE : {}) };
      case "tools/call":
        return callTool(tools, params);
      default:
        throw new RpcError(-32601, `Method not found: ${method}`);
    }
  }

  return async (message) => {
    const msg = message as Json;
    if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0") return failure(null, new RpcError(-32600, "Invalid request"));
    const { id, method } = msg;
    if (typeof method !== "string") return "result" in msg || "error" in msg ? undefined : failure(id ?? null, new RpcError(-32600, "Invalid request"));
    const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Json;
    if (id === undefined || id === null) {
      if (method === "notifications/cancelled" && active.has(params.requestId)) cancelled.add(params.requestId);
      return undefined;
    }
    active.add(id);
    let answer: Json;
    try {
      const meta = (params._meta ?? {}) as Json;
      const version = meta[`${META}protocolVersion`];
      const modern = version !== undefined || method === "server/discover";
      if (version !== undefined && !MODERN.includes(version as string)) {
        throw new RpcError(-32022, "Unsupported protocol version", { supported: MODERN, requested: version });
      }
      if (version !== undefined && (!meta[`${META}clientCapabilities`] || typeof meta[`${META}clientCapabilities`] !== "object")) {
        throw new RpcError(-32602, `_meta must include ${META}clientCapabilities`);
      }
      const result = await dispatch(method, params, modern);
      answer = { jsonrpc: "2.0", id, result: modern ? { resultType: "complete", ...result, _meta: { [`${META}serverInfo`]: serverInfo } } : result };
    } catch (e) {
      answer = failure(id, e);
    }
    active.delete(id);
    return cancelled.delete(id) ? undefined : answer;
  };
}

function failure(id: unknown, e: unknown): Json {
  const error = e instanceof RpcError ? { code: e.code, message: e.message, ...(e.data ? { data: e.data } : {}) } : { code: -32603, message: e instanceof Error ? e.message : String(e) };
  return { jsonrpc: "2.0", id, error };
}

/** Mistakes in the call come back as a tool result, so the model can read them and try again. */
async function callTool(tools: Tool[], params: Json): Promise<Json> {
  const tool = tools.find((t) => t.name === params.name);
  if (!tool) throw new RpcError(-32602, `Unknown tool: ${String(params.name)}`);
  const args = (params.arguments ?? {}) as Json;
  const fail = (text: string): Json => ({ content: [{ type: "text", text }], isError: true });
  const problem = checkArguments(tool.inputSchema, args);
  if (problem) return fail(problem);
  try {
    const out = await tool.run(args);
    return { content: [{ type: "text", text: out.text }], ...(out.structured ? { structuredContent: out.structured } : {}), isError: false };
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

/** Serves until the input closes. One JSON message per line, in both directions. */
export async function serveStdio(opts: McpServerOptions, input: Readable = process.stdin, output: Writable = process.stdout): Promise<void> {
  const handle = createMcpHandler(opts);
  const send = (answer: unknown): void => void output.write(`${JSON.stringify(answer)}\n`);
  const pending = new Set<Promise<void>>();
  for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      send(failure(null, new RpcError(-32700, "Parse error")));
      continue;
    }
    const work = (async (): Promise<void> => {
      // Batches only exist in 2025-03-26.
      if (Array.isArray(message) && message.length) {
        const answers = (await Promise.all(message.map(handle))).filter(Boolean);
        if (answers.length) send(answers);
        return;
      }
      const answer = await handle(message);
      if (answer) send(answer);
    })();
    pending.add(work);
    void work.finally(() => pending.delete(work));
  }
  await Promise.all(pending);
}
