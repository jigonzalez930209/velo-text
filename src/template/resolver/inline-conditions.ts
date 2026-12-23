import { evaluateExpression } from "../evaluator/index.js";

type Inline = Record<string, unknown>;

const TAG = /(\{\{#if\s+[^{}]+?\}\}|\{\{else\}\}|\{\{\/if\}\})/;

/**
 * Applies `{{#if x}}…{{else}}…{{/if}}` written inside a line. The tags live in
 * text nodes, but what they wrap may be any inline (variables, bold text,
 * links…). Unbalanced tags are left as they are. Code is never touched.
 */
export function applyInlineConditions(nodes: Inline[], scope: Record<string, unknown>): Inline[] {
  const isText = (n: Inline): boolean => n.type === "text" && typeof n.text === "string" && !(n.marks as { code?: boolean } | undefined)?.code;
  if (!nodes.some((n) => isText(n) && (n.text as string).includes("{{#if "))) return nodes;

  const out: Inline[] = [];
  const stack: Array<{ value: boolean; inElse: boolean }> = [];
  const visible = (): boolean => stack.every((s) => s.value !== s.inElse);
  for (const node of nodes) {
    if (!isText(node)) {
      if (visible()) out.push(node);
      continue;
    }
    let text = "";
    let shown = false;
    for (const part of (node.text as string).split(TAG)) {
      const cond = part.match(/^\{\{#if\s+([^{}]+?)\}\}$/);
      if (cond) stack.push({ value: evaluateExpression(cond[1]!.trim(), scope), inElse: false });
      else if (part === "{{else}}" && stack.length) {
        const top = stack[stack.length - 1]!;
        if (top.inElse) return nodes;
        top.inElse = true;
      } else if (part === "{{/if}}" && stack.length) stack.pop();
      else if (visible()) {
        text += part;
        shown = shown || part !== "";
      }
    }
    if (shown || nodes.length === 1) out.push({ ...node, text });
  }
  return stack.length ? nodes : out;
}
