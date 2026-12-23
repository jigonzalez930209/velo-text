import type { XmlWriter } from "../xml/writer.js";
import { TABLE_BORDER } from "../table-style.js";

const cm = (um: number): string => `${(um / 10_000).toFixed(3)}cm`;

/** Automatic styles of tables, columns and cells, one per distinct look. */
export class OdtTableStyles {
  private readonly tables: Array<{ name: string; widthUm: number; shares: number[] }> = [];
  private readonly cells = new Map<string, { vAlign: string; fill: string | null; bordered: boolean }>();

  table(widthUm: number, shares: number[]): { table: string; columns: string[] } {
    const name = `Table${this.tables.length + 1}`;
    this.tables.push({ name, widthUm, shares });
    return { table: name, columns: shares.map((_, i) => `${name}_C${i + 1}`) };
  }

  cell(vAlign: string, fill: string | null, bordered: boolean): string {
    const name = `${bordered ? "Cell" : "Slot"}_${vAlign}${fill ? `_${fill}` : ""}`;
    this.cells.set(name, { vAlign, fill, bordered });
    return name;
  }

  write(w: XmlWriter): void {
    for (const t of this.tables) {
      w.open("style:style", { "style:name": t.name, "style:family": "table" });
      w.selfClose("style:table-properties", { "style:width": cm(t.widthUm), "table:align": "left", "fo:margin-top": "0.1cm", "fo:margin-bottom": "0.3cm" });
      w.close();
      t.shares.forEach((share, i) => {
        w.open("style:style", { "style:name": `${t.name}_C${i + 1}`, "style:family": "table-column" });
        w.selfClose("style:table-column-properties", { "style:column-width": cm(t.widthUm * share) });
        w.close();
      });
    }
    for (const [name, c] of this.cells) {
      w.open("style:style", { "style:name": name, "style:family": "table-cell" });
      w.selfClose("style:table-cell-properties", {
        "style:vertical-align": c.vAlign,
        ...(c.fill ? { "fo:background-color": `#${c.fill}` } : {}),
        ...(c.bordered ? { "fo:border": `0.018cm solid #${TABLE_BORDER}`, "fo:padding": "0.15cm" } : { "fo:border": "none", "fo:padding": "0cm", "fo:padding-right": "0.2cm" }),
      });
      w.close();
    }
  }
}
