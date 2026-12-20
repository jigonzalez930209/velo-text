import type { BlockNode, InlineNode, PortableDocument, TextNode } from "../../core/model/types.js";

export interface TextHit {
  nodeId: string;
  blockId: string;
  start: number;
  end: number;
}

function visitInlines(inlines: InlineNode[], blockId: string, hits: TextHit[], q: string): void {
  const needle = q.toLowerCase();
  if (!needle) return;
  for (const n of inlines) {
    if (n.type === "text") {
      const hay = n.text.toLowerCase();
      let from = 0;
      while (from < hay.length) {
        const i = hay.indexOf(needle, from);
        if (i < 0) break;
        hits.push({ nodeId: n.id, blockId, start: i, end: i + needle.length });
        from = i + needle.length;
      }
    } else if (n.type === "link") visitInlines(n.children as InlineNode[], blockId, hits, q);
  }
}

function visitCodeBlock(b: Extract<BlockNode, { type: "code-block" }>, hits: TextHit[], q: string): void {
  const needle = q.toLowerCase();
  if (!needle) return;
  const hay = (b.code ?? "").toLowerCase();
  let from = 0;
  while (from < hay.length) {
    const i = hay.indexOf(needle, from);
    if (i < 0) break;
    hits.push({ nodeId: b.id, blockId: b.id, start: i, end: i + needle.length });
    from = i + needle.length;
  }
}

function visitBlocks(blocks: BlockNode[], hits: TextHit[], q: string): void {
  for (const b of blocks) {
    if (b.type === "paragraph" || b.type === "heading" || b.type === "quote") visitInlines(b.children, b.id, hits, q);
    else if (b.type === "code-block") visitCodeBlock(b, hits, q);
    else if (b.type === "list") {
      for (const item of b.items) {
        visitInlines(item.content, b.id, hits, q);
        if (item.nested) visitBlocks([item.nested], hits, q);
      }
    } else if (b.type === "table") {
      for (const row of b.rows) for (const cell of row.cells) visitBlocks(cell.blocks, hits, q);
    } else if (b.type === "columns") {
      for (const col of b.columns) visitBlocks(col.blocks, hits, q);
    } else if (b.type === "callout") {
      visitBlocks(b.children ?? [], hits, q);
    } else if (b.type === "conditional") {
      visitBlocks(b.children ?? [], hits, q);
      if (b.elseChildren) visitBlocks(b.elseChildren, hits, q);
    } else if (b.type === "loop") {
      visitBlocks(b.children ?? [], hits, q);
      if (b.emptyChildren) visitBlocks(b.emptyChildren, hits, q);
    }
  }
}

export function findTextHits(doc: PortableDocument, query: string): TextHit[] {
  const hits: TextHit[] = [];
  visitBlocks(doc.root.children, hits, query);
  if (doc.footnotes) {
    for (const fn of Object.values(doc.footnotes)) {
      if (Array.isArray(fn.blocks)) visitBlocks(fn.blocks, hits, query);
    }
  }
  return hits;
}

interface ReplaceState {
  skip: number;
  left: number;
  replaced: number;
}

function replaceInString(hay: string, q: string, repl: string, st: ReplaceState): string {
  if (st.left <= 0 || !q) return hay;
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  return hay.replace(re, (m) => {
    if (st.skip > 0) {
      st.skip--;
      return m;
    }
    if (st.left <= 0) return m;
    st.left--;
    st.replaced++;
    return repl;
  });
}

function walkReplace(blocks: BlockNode[], q: string, repl: string, st: ReplaceState): void {
  const inlines = (nodes: InlineNode[]): void => {
    for (const n of nodes) {
      if (st.left <= 0) return;
      if (n.type === "text") (n as TextNode).text = replaceInString((n as TextNode).text, q, repl, st);
      else if (n.type === "link") inlines(n.children as InlineNode[]);
    }
  };
  for (const b of blocks) {
    if (st.left <= 0) break;
    if (b.type === "paragraph" || b.type === "heading" || b.type === "quote") inlines(b.children);
    else if (b.type === "code-block") b.code = replaceInString(b.code ?? "", q, repl, st);
    else if (b.type === "list") {
      for (const item of b.items) {
        inlines(item.content);
        if (item.nested) walkReplace([item.nested], q, repl, st);
      }
    } else if (b.type === "table") {
      for (const row of b.rows) for (const cell of row.cells) walkReplace(cell.blocks, q, repl, st);
    } else if (b.type === "columns") {
      for (const col of b.columns) walkReplace(col.blocks, q, repl, st);
    } else if (b.type === "callout") {
      walkReplace(b.children ?? [], q, repl, st);
    } else if (b.type === "conditional") {
      walkReplace(b.children ?? [], q, repl, st);
      if (b.elseChildren) walkReplace(b.elseChildren, q, repl, st);
    } else if (b.type === "loop") {
      walkReplace(b.children ?? [], q, repl, st);
      if (b.emptyChildren) walkReplace(b.emptyChildren, q, repl, st);
    }
  }
}

export function replaceTextInDocument(
  doc: PortableDocument,
  query: string,
  replacement: string,
  limit = Infinity,
  occurrenceIndex = 0,
): number {
  const st: ReplaceState = {
    skip: Math.max(0, occurrenceIndex),
    left: Number.isFinite(limit) ? limit : 1_000_000,
    replaced: 0,
  };
  walkReplace(doc.root.children, query, replacement, st);
  if (doc.footnotes && st.left > 0) {
    for (const fn of Object.values(doc.footnotes)) {
      if (st.left <= 0) break;
      if (Array.isArray(fn.blocks)) walkReplace(fn.blocks, query, replacement, st);
    }
  }
  return st.replaced;
}
