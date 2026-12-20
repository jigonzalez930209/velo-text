import { normalizeDocument } from "../../core/normalize/normalize.js";
import type { TableNode } from "../../core/model/types.js";
import { applyDensity, applyPreset, cellFill, cellVAlign, clearCellStyle, clearTableStyle, resolvedLook, shadeCell, toggleLook, setCellVAlign } from "../../core/model/table-look.js";
import type { EditorState } from "./types.js";
import { bindTableResize, findTableNode, showTableResize, wrapperRel, clampToWrapper } from "./table-resize.js";
import { findParentList } from "./nesting.js";
import { insertBlankRow, deleteCols, deleteRows, forPickedCells, insertCol, isMergedAt, mergePicks, setCellTextAlign, splitAt } from "./table-ops.js";
import { buildGrid, rectOfPicks } from "../../core/model/table-grid.js";
import { cellPick, expandDrag, paintCellClasses, type TablePick } from "./table-select.js";
import { barAlignPad, barCellSwatch, barFlyBtn, barIconBtn, barMenuItem, barTableStylePad, closeCellFillPalette } from "./bar-chrome.js";
import { parkContextBar } from "./chrome-bar.js";
import { placeOverlay } from "./place-overlay.js";

function cellAt(tbl: TableNode, row: number, col: number): TableNode["rows"][number]["cells"][number] | undefined {
  return buildGrid(tbl)[row]?.[col]?.cell;
}

function domCellAt(table: HTMLTableElement | null, pick: TablePick | null): HTMLElement | null {
  if (!table || !pick) return null;
  for (const el of Array.from(table.querySelectorAll("td, th")) as HTMLElement[]) {
    const p = cellPick(el);
    if (!p) continue;
    const r1 = p.row + Math.max(1, Number(el.getAttribute("rowspan")) || 1) - 1;
    const c1 = p.col + Math.max(1, Number(el.getAttribute("colspan")) || 1) - 1;
    if (pick.row >= p.row && pick.row <= r1 && pick.col >= p.col && pick.col <= c1) return el;
  }
  return null;
}

const BAR_H = 36;
const GAP = 3;

export function attachTableUi(s: EditorState): { hideTableUi: () => void } {
  let flyEl: HTMLElement | null = null;
  let resizeEl: HTMLElement | null = null;
  let barEl: HTMLElement | null = null;
  let liveTable: HTMLTableElement | null = null;
  let active: TablePick | null = null;
  let sel: TablePick[] = [];
  let dragFrom: TablePick | null = null;
  let didDrag = false;
  const wipe = (): void => {
    flyEl?.remove(); resizeEl?.remove(); barEl?.remove();
    flyEl = resizeEl = barEl = null;
  };
  function hideFly(): void { flyEl?.remove(); flyEl = null; closeCellFillPalette(); }
  function hideTableUi(): void {
    wipe();
    closeCellFillPalette();
    if (liveTable) paintCellClasses(liveTable, [], null);
    liveTable = null; active = null; sel = [];
  }

  function tableOp(mutate: () => void): void {
    const id = liveTable?.getAttribute("data-node-id");
    s.pushSnapshot();
    mutate();
    s.setDoc(normalizeDocument(s.getDoc()));
    s.render();
    s.opts.onChange?.(s.getDoc());
    if (id) {
      const t = s.container.querySelector(`table[data-node-id="${id}"]`) as HTMLTableElement | null;
      if (t) showChrome(t);
    }
  }

  function toolbarFloor(): number {
    const tb = s.ownerDoc.querySelector(".pde-toolbar") as HTMLElement | null;
    if (!tb) return 4;
    return Math.max(4, tb.getBoundingClientRect().bottom - s.wrapper.getBoundingClientRect().top + 4);
  }

  function showChrome(table: HTMLTableElement): void {
    wipe();
    liveTable = table;
    resizeEl = showTableResize(s, table);
    barEl = s.ownerDoc.createElement("div");
    barEl.className = "pde-table-bar";
    barEl.setAttribute("role", "toolbar");
    barEl.setAttribute("aria-label", "Table editing");
    fillBar(table);
    parkBar(table);
    paintCellClasses(table, sel, active);
  }

  function parkBar(host: HTMLElement): void {
    if (!barEl) return;
    if (parkContextBar(s, barEl)) return;
    const cell = domCellAt(liveTable, active);
    const t = wrapperRel(s, cell ?? host);
    barEl.style.left = `${Math.max(4, t.left)}px`;
    s.ui.append(barEl);
    const h = barEl.offsetHeight || BAR_H;
    barEl.style.top = `${Math.max(toolbarFloor(), t.top - h - GAP)}px`;
    clampToWrapper(s, barEl);
  }

  function picks(): { tbl: TableNode; row: number; col: number; rows: number[]; cols: number[] } | null {
    if (!liveTable) return null;
    const tbl = findTableNode(s, liveTable);
    if (!tbl) return null;
    const row = active?.row ?? 0;
    const col = active?.col ?? 0;
    const rows = sel.length ? [...new Set(sel.map((p) => p.row))] : [row];
    const cols = sel.length ? [...new Set(sel.map((p) => p.col))] : [col];
    return { tbl, row, col, rows, cols };
  }

  function cellHV(): { h: string; v: string } {
    const p = picks();
    const cell = p ? cellAt(p.tbl, p.row, p.col) : undefined;
    const ha = (cell?.blocks[0] as { align?: string } | undefined)?.align;
    const h = ha === "center" || ha === "right" || ha === "justify" ? ha : "left";
    return { h, v: cellVAlign(cell) };
  }

  function placeFly(b: HTMLButtonElement): void {
    if (!flyEl || !barEl) return;
    if (barEl.classList.contains("pde-toolbar-group")) {
      placeOverlay(b, flyEl);
      return;
    }
    const br = barEl.getBoundingClientRect();
    const wr = s.wrapper.getBoundingClientRect();
    flyEl.style.left = `${Math.max(4, b.getBoundingClientRect().left - wr.left)}px`;
    flyEl.style.top = `${Math.max(toolbarFloor(), br.bottom - wr.top + 4)}px`;
    s.ui.append(flyEl);
    clampToWrapper(s, flyEl);
  }

  function openFly(cls: string, btn: HTMLButtonElement, fill: (el: HTMLElement) => void): void {
    hideFly();
    flyEl = s.ownerDoc.createElement("div");
    flyEl.className = cls;
    fill(flyEl);
    placeFly(btn);
  }

  function fillBar(table: HTMLTableElement): void {
    if (!barEl) return;
    barEl.replaceChildren();
    const hint = s.ownerDoc.createElement("span");
    hint.className = "pde-table-bar-cell";
    const a = active ?? cellPick(s.currentBlockEl()?.closest("td, th") as HTMLElement | null);
    hint.textContent = a ? `R${a.row + 1}C${a.col + 1}` : "—";
    hint.title = "Active cell";
    barEl.append(hint);
    const add = (icon: Parameters<typeof barIconBtn>[1], label: string, fn: () => void, danger = false) =>
      barEl!.append(barIconBtn(s.ownerDoc, icon, label, fn, danger));
    barEl.append(barFlyBtn(s.ownerDoc, "rows3", "Rows and columns", (btn) => openFly("pde-block-menu pde-table-menu pde-table-rowcol-menu", btn, (host) => {
      const iconBtn = (icon: Parameters<typeof barIconBtn>[1], label: string, fn: () => void, danger = false) => {
        host.append(barIconBtn(s.ownerDoc, icon, label, () => { hideFly(); fn(); }, danger));
      };
      iconBtn("insertRowAbove", "Insert row above", () => {
        const p = picks();
        if (!p) return;
        const r = rectOfPicks(p.tbl, [{ row: p.row, col: p.col }]);
        tableOp(() => insertBlankRow(s, p.tbl, p.row, r ? r.r0 : p.row));
      });
      iconBtn("insertRowBelow", "Insert row below", () => {
        const p = picks();
        if (!p) return;
        const r = rectOfPicks(p.tbl, [{ row: p.row, col: p.col }]);
        tableOp(() => insertBlankRow(s, p.tbl, r ? r.r1 : p.row, r ? r.r1 + 1 : p.row + 1));
      });
      iconBtn("insertColLeft", "Insert column left", () => {
        const p = picks();
        if (!p) return;
        const r = rectOfPicks(p.tbl, [{ row: p.row, col: p.col }]);
        tableOp(() => insertCol(s, p.tbl, r ? r.c0 : p.col));
      });
      iconBtn("insertColRight", "Insert column right", () => {
        const p = picks();
        if (!p) return;
        const r = rectOfPicks(p.tbl, [{ row: p.row, col: p.col }]);
        tableOp(() => insertCol(s, p.tbl, r ? r.c1 + 1 : p.col + 1));
      });
      const sep = s.ownerDoc.createElement("span");
      sep.className = "pde-style-sep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = "|";
      host.append(sep);
      iconBtn("deleteRow", "Delete row", () => { const p = picks(); if (p) tableOp(() => deleteRows(p.tbl, p.rows)); }, true);
      iconBtn("deleteCol", "Delete column", () => { const p = picks(); if (p) tableOp(() => deleteCols(p.tbl, p.cols)); }, true);
    })));
    barEl.append(barFlyBtn(s.ownerDoc, "mergeCells", "Merge and split cells", (btn) => openFly("pde-block-menu pde-table-menu pde-table-merge-menu", btn, (host) => {
      const p0 = picks();
      const targets = (): TablePick[] => (sel.length ? sel : active ? [active] : []);
      const rect0 = p0 ? rectOfPicks(p0.tbl, targets()) : null;
      let distinctCells = 0;
      if (p0 && rect0) {
        const g0 = buildGrid(p0.tbl);
        const seen0 = new Set<unknown>();
        for (let r = rect0.r0; r <= rect0.r1; r++) {
          for (let c = rect0.c0; c <= rect0.c1; c++) {
            const cell = g0[r]?.[c]?.cell;
            if (cell) seen0.add(cell);
          }
        }
        distinctCells = seen0.size;
      }
      const slot0 = p0 ? rectOfPicks(p0.tbl, [{ row: p0.row, col: p0.col }]) : null;
      const canRight = !!p0 && !!slot0 && slot0.c1 + 1 < p0.tbl.columns.length;
      const canDown = !!p0 && !!slot0 && slot0.r1 + 1 < p0.tbl.rows.length;
      const merged = !!p0 && isMergedAt(p0.tbl, p0.row, p0.col);
      const item = (label: string, icon: Parameters<typeof barMenuItem>[4], enabled: boolean, fn: () => void): void => {
        const b = barMenuItem(s.ownerDoc, label, () => { hideFly(); if (enabled) fn(); }, false, icon);
        if (!enabled) { b.disabled = true; b.classList.add("pde-disabled"); }
        host.append(b);
      };
      item("Merge selected cells", "mergeCells", distinctCells >= 2, () => {
        const p = picks();
        if (!p) return;
        const anchor = rectOfPicks(p.tbl, targets());
        if (!anchor) return;
        let ok = false;
        s.pushSnapshot();
        ok = mergePicks(p.tbl, targets());
        if (!ok) return;
        s.setDoc(normalizeDocument(s.getDoc()));
        s.render();
        s.opts.onChange?.(s.getDoc());
        active = { row: anchor.r0, col: anchor.c0 }; sel = [active];
        const t = s.container.querySelector(`table[data-node-id="${p.tbl.id}"]`) as HTMLTableElement | null;
        if (t) showChrome(t);
      });
      item("Merge with cell on the right", "mergeRight", canRight, () => {
        const p = picks();
        if (!p) return;
        const slot = rectOfPicks(p.tbl, [{ row: p.row, col: p.col }]);
        if (!slot || slot.c1 + 1 >= p.tbl.columns.length) return;
        tableOp(() => { mergePicks(p.tbl, [{ row: slot.r0, col: slot.c0 }, { row: slot.r1, col: slot.c1 + 1 }]); });
        active = { row: slot.r0, col: slot.c0 }; sel = [active];
      });
      item("Merge with cell below", "mergeDown", canDown, () => {
        const p = picks();
        if (!p) return;
        const slot = rectOfPicks(p.tbl, [{ row: p.row, col: p.col }]);
        if (!slot || slot.r1 + 1 >= p.tbl.rows.length) return;
        tableOp(() => { mergePicks(p.tbl, [{ row: slot.r0, col: slot.c0 }, { row: slot.r1 + 1, col: slot.c1 }]); });
        active = { row: slot.r0, col: slot.c0 }; sel = [active];
      });
      item("Split cell", "splitCell", merged, () => {
        const p = picks();
        if (!p || !isMergedAt(p.tbl, p.row, p.col)) return;
        tableOp(() => splitAt(s, p.tbl, p.row, p.col));
      });
    })));
    const hv = cellHV();
    const look = picks()?.tbl ? resolvedLook(picks()!.tbl) : {};
    const dens = picks()?.tbl.style?.density ?? "normal";
    barEl.append(barFlyBtn(s.ownerDoc, "alignCenter", "Cell alignment", (btn) => openFly("pde-block-menu pde-table-menu", btn, (host) => {
      const targets = () => {
        const p = picks();
        return p ? (sel.length ? sel : [{ row: p.row, col: p.col }]) : [];
      };
      host.append(barAlignPad(s.ownerDoc, hv.h, hv.v, (a) => {
        hideFly();
        const p = picks();
        if (p) tableOp(() => forPickedCells(p.tbl, targets(), (c) => setCellTextAlign(c, a)));
      }, (a) => {
        hideFly();
        const p = picks();
        if (p) tableOp(() => forPickedCells(p.tbl, targets(), (c) => setCellVAlign(c, a)));
      }));
    }), hv.h !== "left" || hv.v !== "middle"));
    const densIcon = dens === "compact" ? "rowHCompact" : dens === "large" ? "rowHLarge" : "rowHNormal";
    barEl.append(barFlyBtn(s.ownerDoc, densIcon, "Row height", (btn) => openFly("pde-block-menu pde-table-menu", btn, (host) => {
      for (const [d, l, icon] of [
        ["compact", "Compact rows", "rowHCompact"],
        ["normal", "Normal rows", "rowHNormal"],
        ["large", "Large rows", "rowHLarge"],
      ] as const) {
        host.append(barMenuItem(s.ownerDoc, l, () => {
          hideFly();
          const p = picks();
          if (p) tableOp(() => applyDensity(p.tbl, d));
        }, dens === d, icon));
      }
    }), dens !== "normal"));
    barEl.append(barFlyBtn(s.ownerDoc, "table", "Table styles", (btn) => openFly("pde-block-menu pde-table-menu pde-table-style-menu", btn, (host) => {
      const p0 = picks();
      const liveLook = p0 ? resolvedLook(p0.tbl) : look;
      host.append(barTableStylePad(s.ownerDoc, liveLook, p0?.tbl.style?.preset, (key) => {
        hideFly();
        const p = picks();
        if (p) tableOp(() => toggleLook(p.tbl, key));
      }, (id) => {
        hideFly();
        const p = picks();
        if (p) tableOp(() => applyPreset(p.tbl, id));
      }));
    }), !!(picks()?.tbl.style?.preset && picks()!.tbl.style!.preset !== "plain") || Object.values(look).some(Boolean)));
    const picked = picks();
    const fillLive = picked ? cellFill(cellAt(picked.tbl, picked.row, picked.col), picked.tbl, picked.row, picked.col) : undefined;
    barEl.append(barCellSwatch(s.ownerDoc, fillLive, (color) => {
      const p = picks();
      if (!p) return;
      tableOp(() => forPickedCells(p.tbl, sel.length ? sel : [{ row: p.row, col: p.col }], (c) => shadeCell(c, color)));
    }));
    add("eraser", "Clear selected cell styles", () => {
      const p = picks();
      if (!p) return;
      const targets = sel.length ? sel : [{ row: p.row, col: p.col }];
      tableOp(() => forPickedCells(p.tbl, targets, (c) => clearCellStyle(c)));
    });
    add("clearFormat", "Clear table styles", () => { const p = picks(); if (p) tableOp(() => clearTableStyle(p.tbl)); });
    barEl.append(barFlyBtn(s.ownerDoc, "sliders", "Repeat rows (template)", (btn) => openFly("pde-block-menu pde-table-menu pde-table-repeat-menu", btn, (host) => {
      const p0 = picks();
      const cur = p0?.tbl.repeat;
      host.innerHTML = `<label>Array path <input data-rpath type="text" value="${(cur?.path ?? "").replace(/"/g, "&quot;")}" placeholder="items" /></label>
        <label>Row alias <input data-ralias type="text" value="${(cur?.alias ?? "item").replace(/"/g, "&quot;")}" placeholder="item" /></label>
        <div class="pde-pop-actions">
          <button type="button" data-rapply>Apply</button>
          ${cur ? `<button type="button" data-rclear>Clear</button>` : ""}
        </div>`;
      host.querySelector("[data-rapply]")?.addEventListener("click", () => {
        const path = (host.querySelector("[data-rpath]") as HTMLInputElement).value.trim();
        const alias = (host.querySelector("[data-ralias]") as HTMLInputElement).value.trim() || "item";
        const p = picks();
        if (p && path) {
          const tplRow = p.tbl.rows[p.row]?.id ?? p.tbl.rows[0]?.id ?? "";
          tableOp(() => { p.tbl.repeat = { path, alias, templateRowId: tplRow }; });
        }
        hideFly();
      });
      host.querySelector("[data-rclear]")?.addEventListener("click", () => {
        const p = picks();
        if (p) tableOp(() => { delete p.tbl.repeat; });
        hideFly();
      });
    }), !!picks()?.tbl.repeat));
    add("trash", "Delete table", () => tableOp(() => {
      const found = findParentList(s.getDoc(), table.getAttribute("data-node-id") ?? "");
      if (found) found.list.splice(found.index, 1);
    }), true);
  }

  s.addBoth("click", ((e: MouseEvent) => {
    const el = e.target as HTMLElement | null;
    if (el?.closest?.(".pde-col-handle, .pde-row-handle, .pde-table-bar, .pde-table-menu")) return;
    const table = el?.closest?.("table.pde-table") as HTMLTableElement | null;
    if (!table || !s.container.contains(table)) { hideTableUi(); return; }
    const cell = el?.closest?.("td, th") as HTMLElement | null;
    const pick = cellPick(cell);
    if (pick && !didDrag) { active = pick; sel = [pick]; }
    didDrag = false;
    showChrome(table);
  }) as never);

  s.addBoth("pointerdown", ((e: PointerEvent) => {
    const cell = (e.target as HTMLElement)?.closest?.("td, th") as HTMLElement | null;
    const table = cell?.closest?.("table.pde-table") as HTMLTableElement | null;
    if (!table || !s.container.contains(table)) return;
    dragFrom = cellPick(cell);
    didDrag = false;
  }) as never);

  const onMove = (e: PointerEvent): void => {
    if (!dragFrom || !liveTable) return;
    const cell = (e.target as HTMLElement)?.closest?.("td, th") as HTMLElement | null;
    const table = cell?.closest("table.pde-table");
    if (table !== liveTable) return;
    const to = cellPick(cell);
    if (!to) return;
    if (to.row === dragFrom.row && to.col === dragFrom.col) return;
    didDrag = true;
    sel = expandDrag(liveTable, dragFrom, to);
    const tblNode = findTableNode(s, liveTable);
    const full = tblNode ? rectOfPicks(tblNode, sel) : null;
    if (full) sel = expandDrag(liveTable, { row: full.r0, col: full.c0 }, { row: full.r1, col: full.c1 });
    active = to;
    paintCellClasses(liveTable, sel, active);
    const hint = barEl?.querySelector(".pde-table-bar-cell");
    if (hint) hint.textContent = `R${active.row + 1}C${active.col + 1}`;
  };
  const onUp = (): void => { dragFrom = null; };
  s.ownerDoc.addEventListener("pointermove", onMove);
  s.ownerDoc.addEventListener("pointerup", onUp);
  s.cleanup.push(() => { s.ownerDoc.removeEventListener("pointermove", onMove); s.ownerDoc.removeEventListener("pointerup", onUp); });
  bindTableResize(s);
  return { hideTableUi };
}
