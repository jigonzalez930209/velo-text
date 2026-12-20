import type { CalloutVariant, SupportedCodeLanguage } from "../../core/model/block.js";
import { createParagraph, createText } from "../../core/model/factories.js";
import { normalizeDocument } from "../../core/normalize/normalize.js";
import { focusBlockEl } from "../ux/outline.js";
import { findParentList } from "./nesting.js";
import { clampToWrapper } from "./table-resize.js";
import type { EditorState } from "./types.js";

const CODE_LANGS: SupportedCodeLanguage[] = ["typescript", "javascript", "html", "css", "json", "sql", "python", "bash", "plain"];
const CALLOUT_VARIANTS: CalloutVariant[] = ["info", "tip", "warning", "danger", "note"];

export function attachRichBlocksUi(s: EditorState): {
  openHeaderFooterDialog: () => void;
  destroy: () => void;
} {
  let pop: HTMLElement | null = null;
  function hide(): void { pop?.remove(); pop = null; }

  function commit(mutate: () => void): void {
    s.pushSnapshot();
    mutate();
    s.setDoc(normalizeDocument(s.getDoc()));
    s.render();
    s.opts.onChange?.(s.getDoc());
  }

  function showPopover(anchor: HTMLElement, label: string, html: string): HTMLElement {
    hide();
    const r = anchor.getBoundingClientRect();
    const w = s.wrapper.getBoundingClientRect();
    pop = s.ownerDoc.createElement("div");
    pop.className = "pde-block-menu pde-rich-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", label);
    pop.innerHTML = html;
    pop.style.left = `${Math.max(4, r.left - w.left)}px`;
    pop.style.top = `${Math.max(4, r.bottom - w.top + 4)}px`;
    pop.addEventListener("keydown", (ev: KeyboardEvent) => {
      if (ev.key === "Escape") { ev.preventDefault(); hide(); }
    });
    s.ui.append(pop);
    clampToWrapper(s, pop);
    return pop;
  }

  function openCodeEditor(el: HTMLElement): void {
    const id = el.getAttribute("data-node-id") ?? "";
    const found = findParentList(s.getDoc(), id);
    const node = found?.list[found.index];
    if (!node || node.type !== "code-block") return;
    const opts = CODE_LANGS.map((l) => `<option value="${l}"${l === node.language ? " selected" : ""}>${l}</option>`).join("");
    const p = showPopover(
      el,
      "Edit code block",
      `<label>Language <select data-lang>${opts}</select></label>
       <label><input type="checkbox" data-nums${node.showLineNumbers !== false ? " checked" : ""} /> Line numbers</label>
       <textarea data-code spellcheck="false" rows="6" aria-label="Code">${esc(node.code ?? "")}</textarea>
       <div class="pde-pop-actions">
         <button type="button" data-copy>Copy</button>
         <button type="button" data-apply>Apply</button>
       </div>`,
    );
    const ta = p.querySelector("[data-code]") as HTMLTextAreaElement;
    ta.addEventListener("keydown", (ev: KeyboardEvent) => {
      if (ev.key === "Tab") {
        ev.preventDefault();
        const st = ta.selectionStart ?? 0;
        const en = ta.selectionEnd ?? 0;
        ta.value = `${ta.value.slice(0, st)}  ${ta.value.slice(en)}`;
        ta.selectionStart = ta.selectionEnd = st + 2;
      }
    });
    p.querySelector("[data-copy]")?.addEventListener("click", () => {
      void s.ownerDoc.defaultView?.navigator?.clipboard?.writeText?.(ta.value).catch(() => undefined);
    });
    p.querySelector("[data-apply]")?.addEventListener("click", () => {
      const lang = (p.querySelector("[data-lang]") as HTMLSelectElement).value as SupportedCodeLanguage;
      const showNums = (p.querySelector("[data-nums]") as HTMLInputElement).checked;
      commit(() => {
        node.language = lang;
        node.showLineNumbers = showNums;
        node.code = ta.value;
      });
      hide();
    });
    ta.focus();
  }

  function openCalloutEditor(el: HTMLElement): void {
    const id = el.getAttribute("data-node-id") ?? "";
    const found = findParentList(s.getDoc(), id);
    const node = found?.list[found.index];
    if (!node || node.type !== "callout") return;
    const opts = CALLOUT_VARIANTS.map((v) => `<option value="${v}"${v === node.variant ? " selected" : ""}>${v}</option>`).join("");
    const p = showPopover(
      el,
      "Edit callout",
      `<label>Variant <select data-var>${opts}</select></label>
       <label>Title <input data-title type="text" value="${esc(node.title ?? "")}" placeholder="Optional title" /></label>
       <div class="pde-pop-actions"><button type="button" data-apply>Apply</button></div>`,
    );
    p.querySelector("[data-apply]")?.addEventListener("click", () => {
      const variant = (p.querySelector("[data-var]") as HTMLSelectElement).value as CalloutVariant;
      const title = (p.querySelector("[data-title]") as HTMLInputElement).value.trim();
      commit(() => {
        node.variant = variant;
        if (title) node.title = title;
        else delete node.title;
      });
      hide();
    });
  }

  function openTocEditor(el: HTMLElement): void {
    const id = el.getAttribute("data-node-id") ?? "";
    const found = findParentList(s.getDoc(), id);
    const node = found?.list[found.index];
    if (!node || node.type !== "table-of-contents") return;
    const depth = node.maxDepth ?? 3;
    const leader = node.leaderStyle ?? "dots";
    const p = showPopover(
      el,
      "Edit table of contents",
      `<label>Max depth <select data-depth>${[1, 2, 3, 4, 5, 6].map((d) => `<option value="${d}"${d === depth ? " selected" : ""}>H${d}</option>`).join("")}</select></label>
       <label>Leader <select data-leader>${(["dots", "line", "none"] as const).map((l) => `<option value="${l}"${l === leader ? " selected" : ""}>${l}</option>`).join("")}</select></label>
       <div class="pde-pop-actions"><button type="button" data-apply>Apply</button></div>`,
    );
    p.querySelector("[data-apply]")?.addEventListener("click", () => {
      const nextDepth = Number((p.querySelector("[data-depth]") as HTMLSelectElement).value) as 1 | 2 | 3 | 4 | 5 | 6;
      const nextLeader = (p.querySelector("[data-leader]") as HTMLSelectElement).value as "dots" | "line" | "none";
      commit(() => {
        node.maxDepth = nextDepth;
        node.leaderStyle = nextLeader;
      });
      hide();
    });
  }

  function openSectionEditor(el: HTMLElement): void {
    const id = el.getAttribute("data-node-id") ?? "";
    const found = findParentList(s.getDoc(), id);
    const node = found?.list[found.index];
    if (!node || node.type !== "section-break") return;
    const st = node.settings ?? {};
    const p = showPopover(
      el,
      "Edit section break",
      `<label>Orientation <select data-ori>
         <option value="portrait"${st.orientation !== "landscape" ? " selected" : ""}>Portrait</option>
         <option value="landscape"${st.orientation === "landscape" ? " selected" : ""}>Landscape</option>
       </select></label>
       <label><input type="checkbox" data-restart${st.restartPageNumbering ? " checked" : ""} /> Restart page numbering</label>
       <label>Start at <input type="number" data-start min="1" value="${st.startPageNumber ?? 1}" /></label>
       <div class="pde-pop-actions"><button type="button" data-apply>Apply</button></div>`,
    );
    p.querySelector("[data-apply]")?.addEventListener("click", () => {
      const orientation = (p.querySelector("[data-ori]") as HTMLSelectElement).value as "portrait" | "landscape";
      const restartPageNumbering = (p.querySelector("[data-restart]") as HTMLInputElement).checked;
      const startPageNumber = Math.max(1, Number((p.querySelector("[data-start]") as HTMLInputElement).value) || 1);
      commit(() => {
        node.settings = { ...st, orientation, restartPageNumbering, startPageNumber };
      });
      hide();
    });
  }

  function openFootnoteEditor(el: HTMLElement): void {
    const fid = el.getAttribute("data-footnote-id") ?? "";
    const doc = s.getDoc();
    const fn = doc.footnotes?.[fid];
    const currentText = fn?.blocks.map((b) =>
      (b.type === "paragraph" || b.type === "heading" || b.type === "quote")
        ? b.children.map((c) => c.type === "text" ? c.text : "").join("")
        : "",
    ).join(" ") ?? "";
    const customMark = el.getAttribute("data-custom-mark") ?? "";
    const p = showPopover(
      el,
      "Edit footnote",
      `<label>Text <input data-text type="text" value="${esc(currentText)}" /></label>
       <label>Custom mark <input data-mark type="text" value="${esc(customMark)}" placeholder="auto (1, 2, 3)" /></label>
       <div class="pde-pop-actions">
         <button type="button" data-apply>Save</button>
         <button type="button" data-del>Delete</button>
       </div>`,
    );
    const txtIn = p.querySelector("[data-text]") as HTMLInputElement;
    p.querySelector("[data-apply]")?.addEventListener("click", () => {
      const text = txtIn.value;
      const mark = (p.querySelector("[data-mark]") as HTMLInputElement).value.trim();
      commit(() => {
        if (!doc.footnotes) doc.footnotes = {};
        doc.footnotes[fid] = {
          id: fid,
          blocks: [createParagraph(s.idGen, [createText(s.idGen, text)])],
        };
        if (mark) el.setAttribute("data-custom-mark", mark);
        else el.removeAttribute("data-custom-mark");
      });
      hide();
    });
    p.querySelector("[data-del]")?.addEventListener("click", () => {
      el.remove();
      s.syncFromDom(false);
      if (s.getDoc().footnotes && fid) {
        delete s.getDoc().footnotes![fid];
        s.render();
        s.opts.onChange?.(s.getDoc());
      }
      hide();
    });
    txtIn.focus();
  }

  function openTplEditor(head: HTMLElement): void {
    const owner = head.closest("[data-node-type='conditional'], [data-node-type='loop']") as HTMLElement | null;
    if (!owner) return;
    const id = owner.getAttribute("data-node-id") ?? "";
    const found = findParentList(s.getDoc(), id);
    const node = found?.list[found.index];
    if (!node) return;
    if (node.type === "conditional") {
      const p = showPopover(
        head,
        "Edit conditional",
        `<label>Expression <input data-expr type="text" value="${esc(node.expression ?? "")}" /></label>
         <label><input type="checkbox" data-else${node.elseChildren?.length ? " checked" : ""} /> Include else branch</label>
         <div class="pde-pop-actions"><button type="button" data-apply>Apply</button></div>`,
      );
      p.querySelector("[data-apply]")?.addEventListener("click", () => {
        const expr = (p.querySelector("[data-expr]") as HTMLInputElement).value.trim() || "show";
        const hasElse = (p.querySelector("[data-else]") as HTMLInputElement).checked;
        commit(() => {
          node.expression = expr;
          if (hasElse && !node.elseChildren?.length) node.elseChildren = [createParagraph(s.idGen, [createText(s.idGen, "")])];
          else if (!hasElse) delete node.elseChildren;
        });
        hide();
      });
    } else if (node.type === "loop") {
      const p = showPopover(
        head,
        "Edit loop",
        `<label>Path <input data-path type="text" value="${esc(node.path ?? "")}" /></label>
         <label>Alias <input data-alias type="text" value="${esc(node.alias ?? "item")}" /></label>
         <label><input type="checkbox" data-empty${node.emptyChildren?.length ? " checked" : ""} /> Include empty branch</label>
         <div class="pde-pop-actions"><button type="button" data-apply>Apply</button></div>`,
      );
      p.querySelector("[data-apply]")?.addEventListener("click", () => {
        const path = (p.querySelector("[data-path]") as HTMLInputElement).value.trim() || "items";
        const alias = (p.querySelector("[data-alias]") as HTMLInputElement).value.trim() || "item";
        const hasEmpty = (p.querySelector("[data-empty]") as HTMLInputElement).checked;
        commit(() => {
          node.path = path;
          node.alias = alias;
          if (hasEmpty && !node.emptyChildren?.length) node.emptyChildren = [createParagraph(s.idGen, [createText(s.idGen, "")])];
          else if (!hasEmpty) delete node.emptyChildren;
        });
        hide();
      });
    }
  }

  function openHeaderFooterDialog(): void {
    hide();
    const doc = s.getDoc();
    const hf = doc.page?.headerFooter ?? {};
    const zoneText = (z?: { left?: unknown[]; center?: unknown[]; right?: unknown[] }, k: "left" | "center" | "right" = "left"): string => {
      const arr = z?.[k] as Array<{ type?: string; text?: string; source?: string }> | undefined;
      return arr?.map((n) => n.type === "text" ? (n.text ?? "") : (n.source ?? "")).join("") ?? "";
    };
    const mkZone = (txt: string) => txt ? [{ type: "text" as const, id: s.idGen.next(), text: txt }] : undefined;
    pop = s.ownerDoc.createElement("div");
    pop.className = "pde-block-menu pde-rich-pop pde-hf-dialog";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Header and footer");
    pop.innerHTML = `<strong>Header &amp; Footer</strong>
      <div class="pde-hf-grid">
        <label>Header left<input data-hl value="${esc(zoneText(hf.header, "left"))}" /></label>
        <label>Header center<input data-hc value="${esc(zoneText(hf.header, "center"))}" /></label>
        <label>Header right<input data-hr value="${esc(zoneText(hf.header, "right"))}" /></label>
        <label>Footer left<input data-fl value="${esc(zoneText(hf.footer, "left"))}" /></label>
        <label>Footer center<input data-fc value="${esc(zoneText(hf.footer, "center"))}" /></label>
        <label>Footer right<input data-fr value="${esc(zoneText(hf.footer, "right"))}" /></label>
      </div>
      <label><input type="checkbox" data-fp${hf.firstPageDifferent ? " checked" : ""} /> Different first page</label>
      <label><input type="checkbox" data-oe${hf.oddEvenDifferent ? " checked" : ""} /> Different odd / even pages</label>
      <div class="pde-pop-actions">
        <button type="button" data-cancel>Cancel</button>
        <button type="button" data-apply>Apply</button>
      </div>`;
    pop.addEventListener("keydown", (ev: KeyboardEvent) => {
      if (ev.key === "Escape") { ev.preventDefault(); hide(); }
    });
    pop.querySelector("[data-cancel]")?.addEventListener("click", hide);
    pop.querySelector("[data-apply]")?.addEventListener("click", () => {
      const val = (sel: string) => (pop!.querySelector(sel) as HTMLInputElement).value;
      const header = {
        ...(val("[data-hl]") ? { left: mkZone(val("[data-hl]")) } : {}),
        ...(val("[data-hc]") ? { center: mkZone(val("[data-hc]")) } : {}),
        ...(val("[data-hr]") ? { right: mkZone(val("[data-hr]")) } : {}),
      };
      const footer = {
        ...(val("[data-fl]") ? { left: mkZone(val("[data-fl]")) } : {}),
        ...(val("[data-fc]") ? { center: mkZone(val("[data-fc]")) } : {}),
        ...(val("[data-fr]") ? { right: mkZone(val("[data-fr]")) } : {}),
      };
      commit(() => {
        if (!doc.page) doc.page = { widthUm: 210000, heightUm: 297000, marginUm: { top: 20000, right: 20000, bottom: 20000, left: 20000 } };
        doc.page.headerFooter = {
          ...hf,
          ...(Object.keys(header).length ? { header } : { header: undefined }),
          ...(Object.keys(footer).length ? { footer } : { footer: undefined }),
          firstPageDifferent: (pop!.querySelector("[data-fp]") as HTMLInputElement).checked,
          oddEvenDifferent: (pop!.querySelector("[data-oe]") as HTMLInputElement).checked,
        };
      });
      hide();
    });
    s.wrapper.append(pop);
  }

  s.addBoth("click", ((e: MouseEvent) => {
    const t = e.target as HTMLElement | null;
    if (!t || t.closest?.(".pde-rich-pop")) return;
    const tocLink = t.closest?.("a[data-toc-target]") as HTMLElement | null;
    if (tocLink && s.container.contains(tocLink)) {
      e.preventDefault();
      focusBlockEl(s.container, tocLink.getAttribute("data-toc-target") ?? "");
      return;
    }
    const tplHead = t.closest?.(".pde-tpl-head") as HTMLElement | null;
    if (tplHead && s.container.contains(tplHead)) { e.preventDefault(); openTplEditor(tplHead); return; }
    const fnRef = t.closest?.('[data-node-type="footnote-ref"]') as HTMLElement | null;
    if (fnRef && s.container.contains(fnRef)) { e.preventDefault(); openFootnoteEditor(fnRef); return; }
    const code = t.closest?.('[data-node-type="code-block"]') as HTMLElement | null;
    if (code && s.container.contains(code)) { e.preventDefault(); openCodeEditor(code); return; }
    const sec = t.closest?.('[data-node-type="section-break"]') as HTMLElement | null;
    if (sec && s.container.contains(sec)) { e.preventDefault(); openSectionEditor(sec); return; }
    const toc = t.closest?.('[data-node-type="table-of-contents"]') as HTMLElement | null;
    if (toc && s.container.contains(toc)) { e.preventDefault(); openTocEditor(toc); return; }
    const callout = t.closest?.('[data-node-type="callout"]') as HTMLElement | null;
    if (callout && s.container.contains(callout)) {
      if (t === callout || t.closest?.("[data-callout-title]")) openCalloutEditor(callout);
      return;
    }
    hide();
  }) as never);

  const onKey = (e: KeyboardEvent): void => { if (e.key === "Escape") hide(); };
  s.ownerDoc.addEventListener("keydown", onKey);
  return {
    openHeaderFooterDialog,
    destroy() { hide(); s.ownerDoc.removeEventListener("keydown", onKey); },
  };
}

function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
