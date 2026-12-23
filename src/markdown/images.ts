import type { BlockNode, ImageBlockNode, InlineNode } from "../core/model/types.js";
import type { ParseContext } from "./context.js";

/**
 * Images become blocks of their own: every format draws block images, while PDF
 * skips the ones inside a line. Text around them stays in separate paragraphs.
 */
export function promoteImages(nodes: InlineNode[], ctx: ParseContext, makeParagraph: (children: InlineNode[]) => BlockNode): BlockNode[] {
  const out: BlockNode[] = [];
  let run: InlineNode[] = [];
  const flush = (): void => {
    if (run.some((n) => n.type !== "hard-break" && !(n.type === "text" && !n.text.trim()))) out.push(makeParagraph(run));
    run = [];
  };
  for (const n of nodes) {
    if (n.type !== "inline-image") {
      run.push(n);
      continue;
    }
    flush();
    const image: ImageBlockNode = { type: "image", id: n.id, assetId: n.assetId, ...ctx.imageAttrs.get(n.id) };
    out.push(image);
  }
  flush();
  return out;
}
