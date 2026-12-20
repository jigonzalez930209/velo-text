import { isAllowedUri } from "../../core/safe-url.js";
import type { bindCommands } from "../controller/commands.js";
import type { EditorState } from "../controller/types.js";
import { clampToWrapper } from "../controller/table-resize.js";

export function attachLinkUi(s: EditorState, _cmds: ReturnType<typeof bindCommands>): { destroy: () => void } {
  let pop: HTMLElement | null = null;
  function hide(): void { pop?.remove(); pop = null; }

  s.addBoth("click", ((e: MouseEvent) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest?.(".pde-link-pop")) return;
    const a = t?.closest?.("a") as HTMLAnchorElement | null;
    if (!a || !s.container.contains(a) || a.hasAttribute("data-toc-target")) { hide(); return; }
    e.preventDefault();
    hide();
    const r = a.getBoundingClientRect();
    const w = s.wrapper.getBoundingClientRect();
    pop = s.ownerDoc.createElement("div");
    pop.className = "pde-link-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Edit link");
    const hrefVal = a.getAttribute("data-href") || a.getAttribute("href") || "";
    const titleVal = a.getAttribute("title") ?? "";
    pop.innerHTML = `<input data-href aria-label="URL" placeholder="https://…" value="${esc(hrefVal)}" />
      <input data-title aria-label="Title" placeholder="Title (optional)" value="${esc(titleVal)}" />
      <button type="button" data-ok>Save</button>
      <button type="button" data-off>Unlink</button>
      <span data-err class="pde-inline-err" role="alert" hidden></span>`;
    pop.style.left = `${r.left - w.left}px`;
    pop.style.top = `${r.bottom - w.top + 4}px`;
    const hrefInput = pop.querySelector("[data-href]") as HTMLInputElement;
    const titleInput = pop.querySelector("[data-title]") as HTMLInputElement;
    const errEl = pop.querySelector("[data-err]") as HTMLElement;
    const save = (): void => {
      const href = hrefInput.value.trim();
      if (!isAllowedUri(href)) {
        errEl.textContent = "Use https://, http://, mailto: or #";
        errEl.hidden = false;
        hrefInput.focus();
        return;
      }
      a.setAttribute("href", href);
      a.setAttribute("data-href", href);
      const ttl = titleInput.value.trim();
      if (ttl) a.setAttribute("title", ttl);
      else a.removeAttribute("title");
      s.syncFromDom(false);
      hide();
    };
    pop.querySelector("[data-ok]")!.addEventListener("click", save);
    pop.querySelector("[data-off]")!.addEventListener("click", () => {
      const parent = a.parentNode;
      if (parent) {
        while (a.firstChild) parent.insertBefore(a.firstChild, a);
        parent.removeChild(a);
        parent.normalize();
      }
      s.syncFromDom(false);
      hide();
    });
    pop.addEventListener("keydown", (ev: KeyboardEvent) => {
      if (ev.key === "Escape") { ev.preventDefault(); hide(); }
      else if (ev.key === "Enter") { ev.preventDefault(); save(); }
    });
    s.wrapper.appendChild(pop);
    clampToWrapper(s, pop);
    hrefInput.focus();
  }) as never);

  const onKey = (e: KeyboardEvent): void => { if (e.key === "Escape") hide(); };
  s.ownerDoc.addEventListener("keydown", onKey);
  return { destroy() { hide(); s.ownerDoc.removeEventListener("keydown", onKey); } };
}

function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
