import { getIconSvg, type IconName } from "../../assets/icons/index.js";
import type { bindCommands } from "../controller/commands.js";
import { captureTextSelection, restoreTextSelection } from "../controller/format-commands.js";
import type { EditorState } from "../controller/types.js";
import { clampToWrapper } from "../controller/table-resize.js";

export function attachSelectionBubble(s: EditorState, cmds: ReturnType<typeof bindCommands>): { destroy: () => void } {
  let bubble: HTMLElement | null = null;

  function hide(): void { bubble?.remove(); bubble = null; }

  function isActive(cmd: string): boolean {
    try { return !!s.ownerDoc.queryCommandState?.(cmd); } catch { return false; }
  }

  function show(): void {
    const sel = s.selection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { hide(); return; }
    const range = sel.getRangeAt(0);
    if (!s.container.contains(range.commonAncestorContainer)) { hide(); return; }
    hide();
    const r = typeof range.getBoundingClientRect === "function"
      ? range.getBoundingClientRect()
      : { left: 8, top: 24, bottom: 24 };
    const w = s.wrapper.getBoundingClientRect();
    bubble = s.ownerDoc.createElement("div");
    bubble.className = "pde-sel-bubble";
    bubble.setAttribute("role", "toolbar");
    bubble.setAttribute("aria-label", "Selection formatting");
    const saved = captureTextSelection(s);
    const inTableOrCols = !!(range.commonAncestorContainer.nodeType === 1
      ? (range.commonAncestorContainer as Element)
      : range.commonAncestorContainer.parentElement)?.closest?.("table.pde-table, .pde-columns");
    const actions: Array<[IconName, string, () => void, boolean?]> = [
      ["bold", "Bold", () => cmds.toggleMark("bold"), isActive("bold")],
      ["italic", "Italic", () => cmds.toggleMark("italic"), isActive("italic")],
      ["underline", "Underline", () => cmds.toggleMark("underline"), isActive("underline")],
      ["strikethrough", "Strikethrough", () => cmds.toggleMark("strike"), isActive("strikeThrough")],
      ["code", "Code", () => cmds.toggleMark("code"), false],
      ...(!inTableOrCols ? [
        ["alignLeft", "Align left", () => cmds.setAlign("left"), false] as [IconName, string, () => void, boolean],
        ["alignCenter", "Align center", () => cmds.setAlign("center"), false] as [IconName, string, () => void, boolean],
        ["alignRight", "Align right", () => cmds.setAlign("right"), false] as [IconName, string, () => void, boolean],
        ["alignJustify", "Justify", () => cmds.setAlign("justify"), false] as [IconName, string, () => void, boolean],
      ] : []),
      ["link", "Link", () => {
        if (!bubble) return;
        const row = s.ownerDoc.createElement("div");
        row.className = "pde-bubble-link";
        row.innerHTML = `<input data-href type="url" placeholder="https://…" aria-label="Link URL" /><button type="button" data-go>Add</button>`;
        const inp = row.querySelector("[data-href]") as HTMLInputElement;
        const commit = (): void => {
          const href = inp.value.trim();
          if (href) {
            if (saved) restoreTextSelection(s, saved);
            cmds.insertLink(href);
          }
          hide();
        };
        row.querySelector("[data-go]")!.addEventListener("click", commit);
        inp.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") { ev.preventDefault(); commit(); }
          else if (ev.key === "Escape") { ev.preventDefault(); hide(); }
        });
        bubble.replaceChildren(row);
        inp.focus();
      }, false],
      ["eraser", "Clear formatting", () => cmds.clearFormat(), false],
    ];
    for (const [icon, label, run, pressed] of actions) {
      const b = s.ownerDoc.createElement("button");
      b.type = "button";
      b.innerHTML = getIconSvg(icon, { size: 16 });
      b.setAttribute("aria-label", label);
      b.title = label;
      if (pressed) b.setAttribute("aria-pressed", "true");
      b.onmousedown = (ev) => ev.preventDefault();
      b.onclick = () => {
        if (label === "Link") { run(); return; }
        run();
        hide();
      };
      bubble.appendChild(b);
    }
    bubble.style.left = `${Math.max(8, r.left - w.left)}px`;
    bubble.style.top = `${Math.max(0, r.top - w.top - 40)}px`;
    s.wrapper.appendChild(bubble);
    clampToWrapper(s, bubble);
  }

  const onSel = (): void => {
    if (s.destroyed) return;
    if (bubble?.querySelector(".pde-bubble-link")) return;
    show();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") hide();
  };
  s.ownerDoc.addEventListener("selectionchange", onSel);
  s.container.addEventListener("keyup", onSel);
  s.container.addEventListener("mouseup", onSel);
  s.container.addEventListener("keydown", onKey);

  return {
    destroy() {
      hide();
      s.ownerDoc.removeEventListener("selectionchange", onSel);
      s.container.removeEventListener("keyup", onSel);
      s.container.removeEventListener("mouseup", onSel);
      s.container.removeEventListener("keydown", onKey);
    },
  };
}
