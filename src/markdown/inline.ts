import type { InlineNode, LinkNode, TextMarks, TextNode, VariableNode } from "../core/model/types.js";
import { parseVariableSource } from "../template/parser/parser.js";
import { imageId, parseSizeUm, type ImageAttrs, type ParseContext } from "./context.js";
import { MarkdownError } from "./error.js";

const PUNCTUATION = /[!-/:-@[-`{-~]/;
const WORD = /[\p{L}\p{N}_]/u;

/** `this` and `this.x` mean the item of the innermost loop, as in Handlebars. */
export function resolveThis(expr: string, ctx: ParseContext): string {
  if (!ctx.alias) return expr;
  const alias = ctx.alias;
  return expr.split(/("[^"]*"|'[^']*')/).map((part, i) => (i % 2 ? part : part.replace(/\bthis(?![\w])/g, alias))).join("");
}

export function checkExpression(expr: string, line: number): void {
  if (!expr.trim()) throw new MarkdownError(line, "{{#if}} needs a condition, e.g. {{#if customer.vip}}");
  const bare = expr.replace(/"[^"]*"|'[^']*'/g, "");
  if (/(^|[^=!<>])=($|[^=])/.test(bare)) throw new MarkdownError(line, `use == to compare in {{#if ${expr}}}`);
  if (/[-+*/%?|&](?![|&])(?<!\|\||&&)/.test(bare)) throw new MarkdownError(line, `{{#if ${expr}}} may only use paths, literals, ! == != < <= > >= && || and ( )`);
}

/** Splits on `separator`, ignoring the ones inside `{{…}}`, code spans or after a backslash. */
export function splitOutsideTags(text: string, separator: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < text.length;) {
    const skip = skipAtom(text, i);
    if (skip > i) {
      cur += text.slice(i, skip);
      i = skip;
    } else if (text[i] === separator) {
      out.push(cur);
      cur = "";
      i++;
    } else cur += text[i++];
  }
  out.push(cur);
  return out;
}

/** End of the escape, code span or `{{tag}}` starting at `i`; `i` itself when there is none. */
function skipAtom(s: string, i: number): number {
  if (s[i] === "\\") return Math.min(s.length, i + 2);
  if (s[i] === "`") {
    const ticks = s.slice(i).match(/^`+/)![0];
    const end = closingTicks(s, i + ticks.length, ticks.length);
    return end < 0 ? i + ticks.length : end + ticks.length;
  }
  if (s.startsWith("{{", i)) {
    const end = s.indexOf("}}", i + 2);
    return end < 0 ? i : end + 2;
  }
  return i;
}

function closingTicks(s: string, from: number, count: number): number {
  for (const m of s.slice(from).matchAll(/`+/g)) if (m[0].length === count) return from + m.index;
  return -1;
}

/** Index of the delimiter that closes the emphasis opened just before `from`, or -1. */
function closingDelimiter(s: string, from: number, delim: string): number {
  const ch = delim[0]!;
  for (let i = from; i < s.length;) {
    const skip = skipAtom(s, i);
    if (skip > i) {
      i = skip;
      continue;
    }
    if (s[i] !== ch) {
      i++;
      continue;
    }
    let run = 1;
    while (s[i + run] === ch) run++;
    const closes = !/\s/.test(s[i - 1] ?? " ") && (ch !== "_" || !WORD.test(s[i + run] ?? ""));
    if (closes && (run === delim.length || run >= 3)) return i + (run >= 3 ? run - delim.length : 0);
    if (run !== delim.length && !/\s/.test(s[i + run] ?? " ")) {
      const inner = closingDelimiter(s, i + run, ch.repeat(Math.min(run, 2)));
      if (inner > 0) {
        i = inner + Math.min(run, 2);
        continue;
      }
    }
    i += run;
  }
  return -1;
}

/** Index of the `]` matching the `[` at `open`. */
function closingBracket(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length;) {
    const skip = skipAtom(s, i);
    if (skip > i) i = skip;
    else {
      if (s[i] === "[") depth++;
      else if (s[i] === "]" && --depth === 0) return i;
      i++;
    }
  }
  return -1;
}

/** `(target "title")` right after a `]`. */
function readTarget(s: string, at: number): { target: string; title?: string; end: number } | null {
  const m = s.slice(at).match(/^\(\s*(<[^>]*>|(?:\{\{[^}]*\}\}|\([^()\s]*\)|[^\s()])*)(?:\s+(?:"([^"]*)"|'([^']*)'))?\s*\)/);
  if (!m) return null;
  const title = m[2] ?? m[3];
  return { target: m[1]!.replace(/^<|>$/g, ""), ...(title ? { title } : {}), end: at + m[0].length };
}

/** `{width=40mm align=center}` after an image. */
function readImageAttrs(s: string, at: number, ctx: ParseContext, line: number): { attrs: ImageAttrs; end: number } {
  const m = s[at] === "{" && s[at + 1] !== "{" ? s.slice(at).match(/^\{([^{}]*)\}/) : null;
  if (!m) return { attrs: {}, end: at };
  const attrs: ImageAttrs = {};
  for (const pair of m[1]!.trim().split(/\s+/).filter(Boolean)) {
    const [key, raw = ""] = pair.split("=");
    const value = raw.replace(/^["']|["']$/g, "");
    if (key === "align" && (value === "left" || value === "center" || value === "right")) attrs.align = value;
    else if (key === "width" || key === "height") {
      const um = parseSizeUm(value, ctx.contentWidthUm);
      if (um === null) throw new MarkdownError(line, `"${pair}" is not a size; use e.g. ${key}=40mm, ${key}=200px or ${key}=50%`);
      attrs[key === "width" ? "widthUm" : "heightUm"] = um;
    } else throw new MarkdownError(line, `unknown image option "${pair}"; use width=, height= or align=left|center|right`);
  }
  return { attrs, end: at + m[0].length };
}

/** Parses inline Markdown and template tags. `line` is only used in error messages. */
export function parseInline(src: string, ctx: ParseContext, line: number, marks: TextMarks = {}): InlineNode[] {
  const out: InlineNode[] = [];
  let buf = "";
  const withMarks = (): { marks?: TextMarks } => (Object.keys(marks).length ? { marks: { ...marks } } : {});
  const flush = (): void => {
    if (buf) out.push({ type: "text", id: ctx.ids.next(), text: buf, ...withMarks() });
    buf = "";
  };

  for (let i = 0; i < src.length;) {
    const ch = src[i]!;
    const rest = src.slice(i);

    if (ch === "\\" && src[i + 1] === "\n") {
      flush();
      out.push({ type: "hard-break", id: ctx.ids.next() });
      i += 2;
      continue;
    }
    if (ch === "\\" && PUNCTUATION.test(src[i + 1] ?? "")) {
      buf += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === "\n") {
      const hard = / {2,}$/.test(buf);
      buf = buf.replace(/ +$/, "");
      if (hard) {
        flush();
        out.push({ type: "hard-break", id: ctx.ids.next() });
      } else buf += " ";
      i++;
      continue;
    }
    const br = rest.match(/^<br\s*\/?>\n?/i);
    if (br) {
      flush();
      out.push({ type: "hard-break", id: ctx.ids.next() });
      i += br[0].length;
      continue;
    }
    if (ch === "`") {
      const ticks = rest.match(/^`+/)![0].length;
      const end = closingTicks(src, i + ticks, ticks);
      if (end > 0) {
        flush();
        const code = src.slice(i + ticks, end).replace(/\n/g, " ");
        const text = /^ .*[^ ].* $/.test(code) ? code.slice(1, -1) : code;
        out.push({ type: "text", id: ctx.ids.next(), text, marks: { ...marks, code: true } });
        i = end + ticks;
      } else {
        buf += "`".repeat(ticks);
        i += ticks;
      }
      continue;
    }
    if (rest.startsWith("{{")) {
      const end = src.indexOf("}}", i);
      if (end < 0) throw new MarkdownError(line, `"${rest.slice(0, 30)}" opens {{ but never closes it with }}`);
      const tag = src.slice(i, end + 2);
      flush();
      out.push(templateTag(tag, ctx, line, withMarks()));
      i = end + 2;
      continue;
    }
    if (ch === "$") {
      // Same rule as Pandoc, so "$5 and $10" stays text.
      const m = rest.match(/^\$(?=[^\s$])((?:\\[\s\S]|[^\\$])*?[^\s\\$]|(?:\\[\s\S]))\$(?!\d)/);
      if (m) {
        flush();
        out.push({ type: "equation", id: ctx.ids.next(), latex: m[1]!.replace(/\n/g, " ") });
        i += m[0].length;
        continue;
      }
    }
    if (rest.startsWith("![")) {
      const close = closingBracket(src, i + 1);
      const target = close > 0 ? readTarget(src, close + 1) : null;
      if (target?.target) {
        const { attrs, end } = readImageAttrs(src, target.end, ctx, line);
        flush();
        const id = ctx.ids.next();
        const alt = src.slice(i + 2, close);
        ctx.imageAttrs.set(id, { ...(alt ? { alt } : {}), ...(target.title ? { title: target.title } : {}), ...attrs });
        out.push({
          type: "inline-image", id, assetId: imageId(ctx, target.target),
          ...(attrs.widthUm ? { widthUm: attrs.widthUm } : {}), ...(attrs.heightUm ? { heightUm: attrs.heightUm } : {}),
        });
        i = end;
        continue;
      }
    }
    const note = rest.match(/^\[\^([^\]\s]+)\]/);
    if (note) {
      flush();
      if (!ctx.footnoteRefs.has(note[1]!)) ctx.footnoteRefs.set(note[1]!, line);
      out.push({ type: "footnote-ref", id: ctx.ids.next(), footnoteId: `fn_${note[1]}` });
      i += note[0].length;
      continue;
    }
    if (ch === "[") {
      const close = closingBracket(src, i);
      const target = close > 0 ? readTarget(src, close + 1) : null;
      if (target) {
        flush();
        out.push(link(src.slice(i + 1, close), target.target, target.title, ctx, line, marks));
        i = target.end;
        continue;
      }
    }
    const auto = rest.match(/^<((?:https?:\/\/|mailto:)[^>\s]+)>/i) ?? (WORD.test(src[i - 1] ?? "") ? null : rest.match(/^(https?:\/\/[^\s<>{}|]*[^\s<>{}|.,;:!?'")\]*_~])/i));
    if (auto) {
      flush();
      const text: TextNode = { type: "text", id: ctx.ids.next(), text: auto[1]!.replace(/^mailto:/i, ""), ...withMarks() };
      out.push({ type: "link", id: ctx.ids.next(), href: auto[1]!, children: [text] });
      i += auto[0].length;
      continue;
    }
    const delim = rest.match(/^(\*\*\*|___|\*\*|__|~~|\*|_)(?=[^\s])/)?.[1];
    if (delim && (delim[0] !== "_" || !WORD.test(src[i - 1] ?? ""))) {
      const end = closingDelimiter(src, i + delim.length, delim);
      if (end > i + delim.length) {
        flush();
        const added: TextMarks = delim === "~~" ? { strike: true } : { ...(delim.length >= 2 ? { bold: true } : {}), ...(delim.length !== 2 ? { italic: true } : {}) };
        out.push(...parseInline(src.slice(i + delim.length, end), ctx, line, { ...marks, ...added }));
        i = end + delim.length;
        continue;
      }
      buf += delim;
      i += delim.length;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

function link(label: string, target: string, title: string | undefined, ctx: ParseContext, line: number, marks: TextMarks): LinkNode {
  const children = parseInline(label, ctx, line, marks).filter((n): n is TextNode | VariableNode => n.type === "text" || n.type === "variable");
  const plain: TextNode = { type: "text", id: ctx.ids.next(), text: label.trim() || target };
  return {
    type: "link", id: ctx.ids.next(), href: resolveThis(target, ctx),
    children: children.length ? children : [plain], ...(title ? { title } : {}),
  };
}

/** A `{{…}}` tag inside a line: a variable, or the pieces of an inline condition (kept as text). */
function templateTag(tag: string, ctx: ParseContext, line: number, marks: { marks?: TextMarks }): TextNode | VariableNode {
  const inner = tag.slice(2, -2).trim();
  const cond = inner.match(/^#if\b([\s\S]*)$/);
  if (cond) {
    checkExpression(cond[1]!, line);
    return { type: "text", id: ctx.ids.next(), text: `{{#if ${resolveThis(cond[1]!.trim(), ctx)}}}`, ...marks };
  }
  if (inner === "else" || inner === "/if") return { type: "text", id: ctx.ids.next(), text: `{{${inner}}}`, ...marks };
  if (/^[#/]each\b/.test(inner)) throw new MarkdownError(line, `${tag} must be on a line of its own`);
  if (/^[#/^]/.test(inner)) throw new MarkdownError(line, `unknown tag ${tag}; available: {{#if}}, {{else}}, {{/if}}, {{#each}}, {{/each}}`);
  if (inner.startsWith("@")) throw new MarkdownError(line, `${tag} is not supported; inside {{#each items as item}} use {{itemIndex}} (starts at 1)`);
  const source = `{{${resolveThis(inner, ctx)}}}`;
  const parsed = parseVariableSource(source);
  if (!parsed.ok) throw new MarkdownError(line, `${tag} is not a valid variable (${parsed.errors[0]!.message}); expected {{path}}, {{path | format}} or {{path ?? "default"}}`);
  return {
    type: "variable", id: ctx.ids.next(), path: parsed.path, source, valueType: "unknown",
    ...(parsed.format !== undefined ? { format: parsed.format } : {}),
    ...(parsed.fallback !== undefined ? { fallback: parsed.fallback } : {}),
    ...marks,
  };
}

/** Throws unless every inline `{{#if}}` in this run of text is closed. */
export function checkInlineConditions(nodes: InlineNode[], line: number): void {
  let depth = 0;
  for (const n of nodes) {
    if (n.type !== "text" || n.marks?.code) continue;
    if (n.text.startsWith("{{#if ")) depth++;
    else if (n.text === "{{/if}}") depth--;
    else if (n.text === "{{else}}" && depth === 0) depth = -1;
    if (depth < 0) throw new MarkdownError(line, `${n.text} without a matching {{#if}}`);
  }
  if (depth > 0) throw new MarkdownError(line, "{{#if}} is not closed; add {{/if}} in the same paragraph, or put both tags on lines of their own");
}
