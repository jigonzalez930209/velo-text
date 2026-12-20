import { latexToHtml, validateLatex } from "../../core/equation/index.js";
import { loadMathEngine, mathEngine } from "../../core/math/registry.js";
import { normalizeDocument } from "../../core/normalize/normalize.js";
import { findParentList } from "../controller/nesting.js";
import type { EditorState } from "../controller/types.js";
import type { bindCommands } from "../controller/commands.js";
import { EQ_CATEGORIES } from "./equation-palette.js";

export function attachEquationEditor(
  s: EditorState,
  cmds: ReturnType<typeof bindCommands>,
): { open: (opts?: { latex?: string; display?: boolean; label?: string; node?: HTMLElement }) => void; destroy: () => void } {
  let panel: HTMLElement | null = null;
  let cat = 0;
  let mode: "preview" | "latex" = "preview";
  let editing: HTMLElement | null = null;

  /** Editor caret when the dialog opened: typing in the dialog moves the selection away. */
  let savedRange: Range | null = null;

  function hide(): void { panel?.remove(); panel = null; }

  function restoreCaret(): void {
    if (!savedRange || !s.container.contains(savedRange.startContainer)) return;
    s.container.focus();
    const sel = s.selection();
    sel?.removeAllRanges();
    sel?.addRange(savedRange);
  }

  function ta(): HTMLTextAreaElement | null {
    return panel?.querySelector("[data-src]") as HTMLTextAreaElement | null;
  }

  function insertAt(src: string, snippet: string): string {
    const el = ta();
    if (!el) return src + snippet;
    const start = el.selectionStart ?? src.length;
    const end = el.selectionEnd ?? src.length;
    return src.slice(0, start) + snippet + src.slice(end);
  }

  function paint(): void {
    if (!panel) return;
    const src = ta()?.value ?? "";
    const preview = panel.querySelector("[data-preview]") as HTMLElement;
    const check = src.trim() ? validateLatex(src) : null;
    // The error sits below both panes: visible while typing in LaTeX mode too.
    const error = panel.querySelector("[data-error]") as HTMLElement;
    error.textContent = check && !check.valid ? check.errors[0]!.message : "";
    error.hidden = !error.textContent;
    // MathJax still loading (first use in the browser): repaint once it is ready.
    if (!mathEngine()) void loadMathEngine().then(() => paint(), () => undefined);
    preview.innerHTML = src.trim()
      ? `<span class="pde-equation pde-equation--block">${latexToHtml(src, { display: true })}</span>`
      : `<p class="pde-eq-hint">Click the blocks above to build your formula. Switch to LaTeX mode to edit directly.</p>`;
    panel.querySelector("[data-pane-preview]")?.classList.toggle("is-on", mode === "preview");
    panel.querySelector("[data-pane-latex]")?.classList.toggle("is-on", mode === "latex");
    panel.querySelector("[data-tab-preview]")?.setAttribute("aria-selected", String(mode === "preview"));
    panel.querySelector("[data-tab-latex]")?.setAttribute("aria-selected", String(mode === "latex"));
    const displayOn = !!(panel.querySelector("[data-display]") as HTMLInputElement | null)?.checked;
    const labelWrap = panel.querySelector("[data-label-wrap]") as HTMLElement | null;
    if (labelWrap) labelWrap.hidden = !displayOn;
    const row = panel.querySelector("[data-snips]") as HTMLElement;
    row.innerHTML = "";
    for (const item of EQ_CATEGORIES[cat]!.items) {
      const b = s.ownerDoc.createElement("button");
      b.type = "button";
      b.className = "pde-eq-snip";
      b.textContent = item.label;
      b.title = item.latex;
      b.onclick = () => {
        const el = ta()!;
        el.value = insertAt(el.value, item.latex);
        paint();
        if (mode === "latex") el.focus();
      };
      row.appendChild(b);
    }
    panel.querySelectorAll("[data-cat]").forEach((el, i) => el.classList.toggle("is-on", i === cat));
  }

  function commit(): void {
    const latex = (ta()?.value ?? "").trim();
    if (!latex) { hide(); return; }
    if (!validateLatex(latex).valid) {
      // Keep the panel open: the preview already shows the TeX error.
      paint();
      if (mode === "latex") ta()?.focus();
      return;
    }
    const display = !!(panel?.querySelector("[data-display]") as HTMLInputElement | null)?.checked;
    const label = ((panel?.querySelector("[data-label]") as HTMLInputElement | null)?.value ?? "").trim();
    if (editing && s.container.contains(editing)) {
      const wasBlock = editing.getAttribute("data-node-type") === "equation-block";
      const id = editing.getAttribute("data-node-id") ?? s.idGen.next();
      if (wasBlock && !display) {
        // Convert block equation → inline equation inside a paragraph.
        const found = findParentList(s.getDoc(), id);
        if (found) {
          s.pushSnapshot();
          found.list[found.index] = {
            type: "paragraph",
            id: `${id}_p`,
            children: [{ type: "equation", id, latex }],
          };
          s.setDoc(normalizeDocument(s.getDoc()));
          s.render();
          s.opts.onChange?.(s.getDoc());
        }
      } else if (!wasBlock && display) {
        // Convert inline equation → equation-block.
        editing.setAttribute("data-latex", latex);
        editing.classList.add("pde-equation--block");
        const block = s.ownerDoc.createElement("div");
        block.setAttribute("data-node-id", id);
        block.setAttribute("data-node-type", "equation-block");
        block.setAttribute("contenteditable", "false");
        block.setAttribute("data-latex", latex);
        if (label) block.setAttribute("data-label", label);
        block.className = "pde-equation pde-equation--block";
        block.innerHTML = latexToHtml(latex, { display: true });
        editing.replaceWith(block);
        s.syncFromDom(false);
      } else {
        editing.setAttribute("data-latex", latex);
        if (wasBlock) {
          if (label) editing.setAttribute("data-label", label);
          else editing.removeAttribute("data-label");
        }
        editing.innerHTML = latexToHtml(latex, { display: wasBlock || editing.classList.contains("pde-equation--block") });
        s.syncFromDom(false);
      }
    } else {
      restoreCaret();
      cmds.insertEquation(latex, display);
      if (display && label) {
        const doc = s.getDoc();
        const blk = doc.root.children.find((b) => b.type === "equation-block" && b.latex === latex);
        if (blk && blk.type === "equation-block") { blk.label = label; s.render(); s.opts.onChange?.(doc); }
      }
    }
    hide();
  }

  function open(opts?: { latex?: string; display?: boolean; label?: string; node?: HTMLElement }): void {
    hide();
    const sel = s.selection();
    const r = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    savedRange = r && s.container.contains(r.startContainer) ? r.cloneRange() : null;
    cat = 0;
    mode = "preview";
    editing = opts?.node ?? null;
    panel = s.ownerDoc.createElement("div");
    panel.className = "pde-eq-editor";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Equation editor");
    const cats = EQ_CATEGORIES.map((c, i) => `<button type="button" data-cat="${i}">${c.title}</button>`).join("");
    const btnText = editing ? "Update" : "Insert";
    panel.innerHTML = `<div class="pde-eq-cats">${cats}</div>
      <div class="pde-eq-snips" data-snips></div>
      <div class="pde-eq-tabs">
        <button type="button" data-tab-preview aria-selected="true">Preview</button>
        <button type="button" data-tab-latex aria-selected="false">LaTeX</button>
      </div>
      <div class="pde-eq-pane is-on" data-pane-preview><div data-preview class="pde-eq-preview"></div></div>
      <div class="pde-eq-pane" data-pane-latex><textarea data-src spellcheck="false" aria-label="LaTeX"></textarea></div>
      <p class="pde-eq-error" role="alert" data-error hidden></p>
      <div class="pde-eq-foot">
        <label><input type="checkbox" data-display /> Block</label>
        <label data-label-wrap hidden>Label <input type="text" data-label placeholder="(1)" /></label>
        <span class="pde-eq-keys"><kbd>Esc</kbd> exit · <kbd>Ctrl+Enter</kbd> ${editing ? "update" : "insert"}</span>
        <button type="button" data-insert>${btnText}</button>
      </div>`;
    s.wrapper.appendChild(panel);
    const src = ta()!;
    src.value = opts?.latex ?? "";
    const dispInput = panel.querySelector("[data-display]") as HTMLInputElement;
    if (opts?.display) dispInput.checked = true;
    const lblInput = panel.querySelector("[data-label]") as HTMLInputElement;
    lblInput.value = opts?.label ?? "";
    dispInput.onchange = () => paint();
    panel.querySelectorAll("[data-cat]").forEach((btn, i) => {
      (btn as HTMLButtonElement).onclick = () => { cat = i; paint(); };
    });
    (panel.querySelector("[data-tab-preview]") as HTMLButtonElement).onclick = () => { mode = "preview"; paint(); };
    (panel.querySelector("[data-tab-latex]") as HTMLButtonElement).onclick = () => { mode = "latex"; paint(); src.focus(); };
    (panel.querySelector("[data-insert]") as HTMLButtonElement).onclick = () => commit();
    src.oninput = () => paint();
    panel.onkeydown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); hide(); }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(); }
    };
    paint();
  }

  const onDocDown = (e: Event): void => {
    if (!panel) return;
    const t = e.target as Node | null;
    if (t && panel.contains(t)) return;
    hide();
  };
  const onDbl = (e: MouseEvent): void => {
    const el = (e.target as HTMLElement).closest?.("[data-node-type='equation'], [data-node-type='equation-block']") as HTMLElement | null;
    if (!el || !s.container.contains(el)) return;
    e.preventDefault();
    open({
      latex: el.getAttribute("data-latex") ?? "",
      display: el.getAttribute("data-node-type") === "equation-block",
      label: el.getAttribute("data-label") ?? "",
      node: el,
    });
  };
  s.container.addEventListener("dblclick", onDbl);
  s.ownerDoc.addEventListener("pointerdown", onDocDown, true);

  return {
    open,
    destroy() {
      hide();
      s.container.removeEventListener("dblclick", onDbl);
      s.ownerDoc.removeEventListener("pointerdown", onDocDown, true);
    },
  };
}
