import type { BlockNode, CalloutVariant, ColumnSlot, HeadingNode, InlineNode, ListItemNode, ListNode } from "../core/model/types.js";
import { codeLanguage, type Line, type ParseContext } from "./context.js";
import { MarkdownError } from "./error.js";
import { promoteImages } from "./images.js";
import { checkExpression, checkInlineConditions, parseInline, resolveThis } from "./inline.js";
import { isDelimiterRow, parseEach, parseTable } from "./table.js";

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`{]*)[^`]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/;
const RULE = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)(.*)$/;
const PAGE_BREAK = /^\s*(?:\\pagebreak|\\newpage|<!--\s*(?:pagebreak|page-break)\s*-->)\s*$/i;
const TOC = /^\s*\[{1,2}toc\]{1,2}\s*$/i;
const CONTAINER = /^\s*:::+\s*([A-Za-z]+)\s*(.*?)\s*$/;
const CONTAINER_END = /^\s*:::+\s*$/;
const BLOCK_TAG = /^\s*\{\{\s*(#each|#if|else|\/each|\/if)\b\s*((?:(?!\}\}).)*?)\s*\}\}\s*$/;
const FOOTNOTE = /^ {0,3}\[\^([^\]\s]+)\]:\s*(.*)$/;

const VARIANTS: Record<string, CalloutVariant> = {
  info: "info", important: "info", tip: "tip", warning: "warning", danger: "danger", caution: "danger", note: "note",
};
const SPANISH_TITLES: Record<CalloutVariant, string> = {
  info: "Información", tip: "Consejo", warning: "Advertencia", danger: "Peligro", note: "Nota",
};

export function parseBlocks(lines: Line[], ctx: ParseContext): BlockNode[] {
  const out: BlockNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const { text, n } = lines[i]!;
    if (!text.trim()) {
      i++;
      continue;
    }

    const fence = text.match(FENCE);
    if (fence) {
      const end = fenceEnd(lines, i);
      const indent = text.match(/^ */)![0].length;
      const code = lines.slice(i + 1, end).map((l) => l.text.replace(new RegExp(`^ {0,${indent}}`), "")).join("\n");
      if (/^(math|latex|tex)$/i.test(fence[2]!)) out.push({ type: "equation-block", id: ctx.ids.next(), latex: code.trim() });
      else out.push({ type: "code-block", id: ctx.ids.next(), code, language: codeLanguage(fence[2]!), showLineNumbers: false });
      i = end + 1;
      continue;
    }

    if (/^\s*\$\$/.test(text)) {
      let end = i;
      let body = text.trim().slice(2);
      while (!/\$\$\s*$/.test(body)) {
        end++;
        if (end >= lines.length) throw new MarkdownError(n, "the equation opened with $$ is not closed; add $$ after it");
        body += `\n${lines[end]!.text}`;
      }
      out.push({ type: "equation-block", id: ctx.ids.next(), latex: body.replace(/\$\$\s*$/, "").trim() });
      i = end + 1;
      continue;
    }

    const tag = text.match(BLOCK_TAG);
    if (tag) {
      const { node, next } = parseTemplateBlock(lines, i, tag[1]!, tag[2]!, ctx);
      out.push(node);
      i = next;
      continue;
    }

    if (PAGE_BREAK.test(text)) {
      out.push({ type: "page-break", id: ctx.ids.next() });
      i++;
      continue;
    }
    if (TOC.test(text)) {
      out.push({ type: "table-of-contents", id: ctx.ids.next(), maxDepth: 3, leaderStyle: "dots" });
      i++;
      continue;
    }
    if (/^\s*<!--/.test(text)) {
      while (i < lines.length && !lines[i]!.text.includes("-->")) i++;
      i++;
      continue;
    }

    const container = text.match(CONTAINER);
    if (container) {
      const { nodes, next } = parseContainer(lines, i, container[1]!.toLowerCase(), container[2]!, ctx);
      out.push(...nodes);
      i = next;
      continue;
    }
    if (CONTAINER_END.test(text)) throw new MarkdownError(n, "::: closes a block that was never opened");

    const heading = text.match(HEADING);
    if (heading) {
      out.push(makeHeading(heading[1]!.length as HeadingNode["level"], heading[2] ?? "", n, ctx));
      i++;
      continue;
    }
    if (RULE.test(text)) {
      out.push({ type: "horizontal-rule", id: ctx.ids.next() });
      i++;
      continue;
    }

    if (/^\s*>/.test(text)) {
      const inner: Line[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!.text)) {
        inner.push({ text: lines[i]!.text.replace(/^\s*> ?/, ""), n: lines[i]!.n });
        i++;
      }
      const alert = inner[0]!.text.match(/^\s*\[!(\w+)\]\s*(.*)$/);
      const variant = alert ? VARIANTS[alert[1]!.toLowerCase()] : undefined;
      if (variant) out.push(makeCallout(variant, alert![2]!, inner.slice(1), ctx));
      else for (const b of parseBlocks(inner, ctx)) out.push(b.type === "paragraph" ? { type: "quote", id: b.id, children: b.children } : b);
      continue;
    }

    if (ITEM.test(text)) {
      const { node, next } = parseList(lines, i, ctx);
      out.push(node);
      i = next;
      continue;
    }

    if (isTableStart(lines, i)) {
      const { node, next } = parseTable(lines, i, ctx);
      out.push(node);
      i = next;
      continue;
    }

    const from = i;
    i++;
    let level: 1 | 2 | 0 = 0;
    while (i < lines.length && lines[i]!.text.trim()) {
      const setext = lines[i]!.text.match(/^ {0,3}(=+|-+)\s*$/);
      if (setext) {
        level = setext[1]![0] === "=" ? 1 : 2;
        i++;
        break;
      }
      if (startsBlock(lines, i)) break;
      i++;
    }
    const body = lines.slice(from, level ? i - 1 : i).map((l) => l.text.replace(/^\s+/, "")).join("\n").trimEnd();
    if (level) out.push(makeHeading(level, body, n, ctx));
    else out.push(...makeParagraph(body, n, ctx));
  }
  return out;
}

/** True when this line cannot be the continuation of a paragraph. */
function startsBlock(lines: Line[], i: number): boolean {
  const t = lines[i]!.text;
  const item = t.match(ITEM);
  return FENCE.test(t) || HEADING.test(t) || RULE.test(t) || BLOCK_TAG.test(t) || CONTAINER.test(t) || CONTAINER_END.test(t) || PAGE_BREAK.test(t)
    || /^\s*(>|\$\$|<!--)/.test(t) || (!!item && !!item[4] && (/^[-*+]$/.test(item[2]!) || /^1[.)]$/.test(item[2]!))) || isTableStart(lines, i);
}

function isTableStart(lines: Line[], i: number): boolean {
  return lines[i]!.text.includes("|") && isDelimiterRow(lines[i + 1]?.text) && lines[i + 1]!.text.includes("|");
}

function fenceEnd(lines: Line[], start: number): number {
  const open = lines[start]!.text.match(FENCE)![1]!;
  for (let j = start + 1; j < lines.length; j++) {
    const t = lines[j]!.text.trim();
    if (t[0] === open[0] && t.length >= open.length && [...t].every((c) => c === open[0])) return j;
  }
  throw new MarkdownError(lines[start]!.n, `the code block is not closed; add ${open} after it`);
}

function inlines(text: string, n: number, ctx: ParseContext): InlineNode[] {
  const nodes = parseInline(text, ctx, n);
  checkInlineConditions(nodes, n);
  return nodes;
}

function makeHeading(level: HeadingNode["level"], text: string, n: number, ctx: ParseContext): HeadingNode {
  return { type: "heading", id: ctx.ids.next(), level, children: inlines(text, n, ctx) };
}

function makeParagraph(text: string, n: number, ctx: ParseContext): BlockNode[] {
  return promoteImages(inlines(text, n, ctx), ctx, (children) => ({ type: "paragraph", id: ctx.ids.next(), children }));
}

function makeCallout(variant: CalloutVariant, title: string, body: Line[], ctx: ParseContext): BlockNode {
  const label = title.replace(/^["']|["']$/g, "") || (/^es\b/i.test(ctx.locale) ? SPANISH_TITLES[variant] : "");
  return { type: "callout", id: ctx.ids.next(), variant, ...(label ? { title: label } : {}), children: parseBlocks(body, ctx) };
}

/** `:::tip Title` … `:::` and `:::columns 60 40` … `+++` … `:::`. */
function parseContainer(lines: Line[], start: number, name: string, args: string, ctx: ParseContext): { nodes: BlockNode[]; next: number } {
  const { n } = lines[start]!;
  const variant = VARIANTS[name];
  if (!variant && name !== "columns" && name !== "center" && name !== "right") {
    throw new MarkdownError(n, `unknown block ":::${name}"; available: ${Object.keys(VARIANTS).join(", ")}, columns, center, right`);
  }
  const parts: Line[][] = [[]];
  let depth = 1;
  let j = start + 1;
  for (; j < lines.length; j++) {
    const t = lines[j]!.text;
    if (FENCE.test(t)) {
      const end = fenceEnd(lines, j);
      parts[parts.length - 1]!.push(...lines.slice(j, end + 1));
      j = end;
      continue;
    }
    if (CONTAINER_END.test(t)) {
      if (--depth === 0) break;
    } else if (CONTAINER.test(t)) depth++;
    else if (name === "columns" && depth === 1 && /^\s*\+\+\++\s*$/.test(t)) {
      parts.push([]);
      continue;
    }
    parts[parts.length - 1]!.push(lines[j]!);
  }
  if (j >= lines.length) throw new MarkdownError(n, `":::${name}" is not closed; add ::: on its own line`);
  const next = j + 1;

  if (variant) return { nodes: [makeCallout(variant, args, parts[0]!, ctx)], next };
  if (name !== "columns") {
    const nodes = parseBlocks(parts[0]!, ctx);
    for (const b of nodes) if (b.type === "paragraph" || b.type === "heading" || b.type === "image") b.align = name as "center" | "right";
    return { nodes, next };
  }
  if (parts.length < 2) throw new MarkdownError(n, ":::columns needs at least two columns; separate them with a line containing +++");
  const pcts = args.split(/[\s,/]+/).filter(Boolean).map((p) => Number(p.replace("%", "")));
  if (pcts.length && (pcts.length !== parts.length || pcts.some((p) => !(p > 0)))) {
    throw new MarkdownError(n, `":::columns ${args}" lists ${pcts.length} width(s) for ${parts.length} columns; write one per column, e.g. :::columns 60 40`);
  }
  const total = pcts.reduce((a, b) => a + b, 0);
  const full = ctx.contentWidthUm;
  const columns = parts.map((part, c): ColumnSlot => {
    const widthPct = pcts.length ? (pcts[c]! / total) * 100 : 100 / parts.length;
    ctx.contentWidthUm = Math.round((full * widthPct) / 100);
    const blocks = parseBlocks(part, ctx);
    return { id: ctx.ids.next(), widthPct, blocks: blocks.length ? blocks : [{ type: "paragraph", id: ctx.ids.next(), children: [] }] };
  });
  ctx.contentWidthUm = full;
  return { nodes: [{ type: "columns", id: ctx.ids.next(), columns }], next };
}

/** `{{#if}}` and `{{#each}}` whose tags are on lines of their own. */
function parseTemplateBlock(lines: Line[], start: number, name: string, args: string, ctx: ParseContext): { node: BlockNode; next: number } {
  const { n } = lines[start]!;
  if (!name.startsWith("#")) throw new MarkdownError(n, `{{${name}}} without a matching ${name === "/each" ? "{{#each}}" : "{{#if}}"}`);
  const kind = name.slice(1);
  const parts: Line[][] = [[]];
  const stack = [{ kind, n }];
  let j = start + 1;
  for (; j < lines.length; j++) {
    const t = lines[j]!.text;
    if (FENCE.test(t)) {
      const end = fenceEnd(lines, j);
      parts[parts.length - 1]!.push(...lines.slice(j, end + 1));
      j = end;
      continue;
    }
    const tag = t.match(BLOCK_TAG)?.[1];
    if (tag?.startsWith("#")) stack.push({ kind: tag.slice(1), n: lines[j]!.n });
    else if (tag?.startsWith("/")) {
      const top = stack.pop()!;
      if (top.kind !== tag.slice(1)) throw new MarkdownError(lines[j]!.n, `{{${tag}}} found, but {{#${top.kind}}} from line ${top.n} is still open`);
      if (!stack.length) break;
    } else if (tag === "else" && stack.length === 1) {
      if (parts.length > 1) throw new MarkdownError(lines[j]!.n, `{{#${kind}}} already has an {{else}}`);
      parts.push([]);
      continue;
    }
    parts[parts.length - 1]!.push(lines[j]!);
  }
  if (j >= lines.length) {
    const top = stack[stack.length - 1]!;
    throw new MarkdownError(top.n, `{{#${top.kind}}} is not closed; add {{/${top.kind}}}`);
  }
  const next = j + 1;
  const [body, otherwise] = parts as [Line[], Line[]?];

  if (kind === "if") {
    checkExpression(args, n);
    return {
      node: {
        type: "conditional", id: ctx.ids.next(), expression: resolveThis(args, ctx), children: parseBlocks(body, ctx),
        ...(otherwise ? { elseChildren: parseBlocks(otherwise, ctx) } : {}),
      },
      next,
    };
  }
  const each = parseEach(args, ctx, n);
  const outer = ctx.alias;
  ctx.alias = each.alias;
  const children = parseBlocks(body, ctx);
  ctx.alias = outer;
  return {
    node: { type: "loop", id: ctx.ids.next(), ...each, children, ...(otherwise ? { emptyChildren: parseBlocks(otherwise, ctx) } : {}) },
    next,
  };
}

const indentOf = (t: string): number => t.replace(/\t/g, "    ").match(/^ */)![0].length;

function parseList(lines: Line[], start: number, ctx: ParseContext): { node: ListNode; next: number } {
  const first = lines[start]!.text.match(ITEM)!;
  const base = indentOf(lines[start]!.text);
  const ordered = /\d/.test(first[2]!);
  const items: ListItemNode[] = [];
  let i = start;
  while (i < lines.length) {
    const m = lines[i]!.text.match(ITEM);
    if (!m || indentOf(lines[i]!.text) > base + 1 || indentOf(lines[i]!.text) < base || /\d/.test(m[2]!) !== ordered || RULE.test(lines[i]!.text)) break;
    const n = lines[i]!.n;
    const task = m[4]!.match(/^\[([ xX])\]\s+(.*)$/);
    const body: Line[] = [{ text: task ? task[2]! : m[4]!, n }];
    i++;
    while (i < lines.length) {
      const t = lines[i]!.text;
      if (!t.trim()) {
        const after = lines.slice(i).find((l) => l.text.trim());
        if (!after || indentOf(after.text) <= base + 1) break;
        body.push({ text: "", n: lines[i]!.n });
      } else if (indentOf(t) > base + 1) {
        const strip = Math.min(indentOf(t), base + m[2]!.length + Math.min(4, Math.max(1, m[3]!.length)));
        body.push({ text: t.replace(/\t/g, "    ").slice(strip), n: lines[i]!.n });
      } else if (ITEM.test(t) || startsBlock(lines, i) || !lines[i - 1]!.text.trim()) break;
      else body.push({ text: t.trimStart(), n: lines[i]!.n });
      i++;
    }
    items.push({ ...makeItem(body, n, ctx), ...(task ? { checked: task[1] !== " " } : {}) });
    // A blank line between two items of the same list does not end it.
    let k = i;
    while (k < lines.length && !lines[k]!.text.trim()) k++;
    const again = k > i ? lines[k]?.text.match(ITEM) : null;
    if (again && indentOf(lines[k]!.text) <= base + 1 && indentOf(lines[k]!.text) >= base && /\d/.test(again[2]!) === ordered) i = k;
  }
  return { node: { type: "list", id: ctx.ids.next(), kind: ordered ? "ordered" : "unordered", items }, next: i };
}

/** List items hold text and one nested list; anything else is folded into that or reported. */
function makeItem(body: Line[], n: number, ctx: ParseContext): ListItemNode {
  const content: InlineNode[] = [];
  let nested: ListNode | undefined;
  const add = (nodes: InlineNode[]): void => {
    if (content.length) content.push({ type: "hard-break", id: ctx.ids.next() });
    content.push(...nodes);
  };
  for (const b of parseBlocks(body, ctx)) {
    if (b.type === "paragraph" || b.type === "quote" || b.type === "heading") add(b.children);
    else if (b.type === "list") {
      if (nested) nested.items.push(...b.items);
      else nested = b;
    } else if (b.type === "code-block") for (const row of b.code.split("\n")) add([{ type: "text", id: ctx.ids.next(), text: row || " ", marks: { code: true } }]);
    else if (b.type === "equation-block") add([{ type: "equation", id: ctx.ids.next(), latex: b.latex, display: true }]);
    else throw new MarkdownError(n, `a list item can only hold text, code and nested lists, not ${b.type === "image" ? "an image" : `a ${b.type}`}; move it out of the list (no indentation)`);
  }
  return { id: ctx.ids.next(), content, ...(nested ? { nested } : {}) };
}

/** Pulls `[^id]: text` definitions out of the source; the rest is returned untouched. */
export function extractFootnotes(lines: Line[]): { lines: Line[]; notes: Map<string, Line[]> } {
  const rest: Line[] = [];
  const notes = new Map<string, Line[]>();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (FENCE.test(line.text)) {
      const end = fenceEnd(lines, i);
      rest.push(...lines.slice(i, end + 1));
      i = end;
      continue;
    }
    const m = line.text.match(FOOTNOTE);
    if (!m) {
      rest.push(line);
      continue;
    }
    if (notes.has(m[1]!)) throw new MarkdownError(line.n, `footnote [^${m[1]}] is defined twice`);
    const body = [{ text: m[2]!, n: line.n }];
    while (/^( {2,}|\t)\S/.test(lines[i + 1]?.text ?? "")) body.push({ text: lines[++i]!.text.trim(), n: lines[i]!.n });
    notes.set(m[1]!, body);
  }
  return { lines: rest, notes };
}
