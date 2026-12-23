/** The small part of XML that SVG files use. DTD entities are not expanded, on purpose. */
export interface XmlElement {
  /** Name without its namespace prefix. */
  tag: string;
  attrs: Record<string, string>;
  children: Array<XmlElement | string>;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const MAX_ELEMENTS = 100_000;
const MAX_DEPTH = 200;

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) => {
    if (e[0] !== "#") return Object.hasOwn(ENTITIES, e) ? ENTITIES[e]! : "";
    const cp = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : all;
  });
}

function decodeText(data: Uint8Array): string {
  const bom = data[0] === 0xff && data[1] === 0xfe ? "utf-16le" : data[0] === 0xfe && data[1] === 0xff ? "utf-16be" : "utf-8";
  return new TextDecoder(bom).decode(data);
}

/** Returns the root element. Throws when the text is not well formed. */
export function parseXml(data: Uint8Array): XmlElement {
  const src = decodeText(data);
  const root: XmlElement = { tag: "", attrs: {}, children: [] };
  const open: XmlElement[] = [root];
  let count = 0;
  let at = 0;
  const past = (end: string, from: number): number => {
    const i = src.indexOf(end, from);
    if (i < 0) throw new Error(`it ends before "${end}"`);
    return i + end.length;
  };
  while (at < src.length) {
    const top = open[open.length - 1]!;
    const lt = src.indexOf("<", at);
    if (lt !== at) {
      top.children.push(decode(src.slice(at, lt < 0 ? undefined : lt)));
      if (lt < 0) break;
      at = lt;
    }
    if (src.startsWith("<!--", at)) at = past("-->", at + 4);
    else if (src.startsWith("<![CDATA[", at)) {
      const end = past("]]>", at);
      top.children.push(src.slice(at + 9, end - 3));
      at = end;
    } else if (src.startsWith("<?", at)) at = past("?>", at);
    else if (src.startsWith("<!", at)) {
      const gt = past(">", at);
      const subset = src.indexOf("[", at);
      at = subset > 0 && subset < gt ? past(">", past("]", subset)) : gt;
    } else if (src[at + 1] === "/") {
      const end = past(">", at);
      const name = src.slice(at + 2, end - 1).trim().replace(/^.*:/, "");
      if (open.length < 2 || top.tag !== name) throw new Error(`unexpected </${name}>`);
      open.pop();
      at = end;
    } else {
      const tag = /<(?:[\w.-]+:)?([\w.-]+)/y;
      tag.lastIndex = at;
      const m = tag.exec(src);
      if (!m) throw new Error("a stray \"<\"");
      const el: XmlElement = { tag: m[1]!, attrs: {}, children: [] };
      at = tag.lastIndex;
      const attr = /\s*([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
      for (;;) {
        attr.lastIndex = at;
        const a = attr.exec(src);
        if (!a) break;
        el.attrs[a[1]!] = decode(a[2] ?? a[3] ?? "");
        at = attr.lastIndex;
      }
      const close = /\s*(\/?)>/y;
      close.lastIndex = at;
      const c = close.exec(src);
      if (!c) throw new Error(`<${el.tag}> is malformed`);
      at = close.lastIndex;
      if (++count > MAX_ELEMENTS) throw new Error("it has too many elements");
      top.children.push(el);
      if (!c[1]) {
        open.push(el);
        if (open.length > MAX_DEPTH) throw new Error("its elements are nested too deeply");
      }
    }
  }
  if (open.length > 1) throw new Error(`<${open[open.length - 1]!.tag}> is not closed`);
  const el = root.children.find((c): c is XmlElement => typeof c !== "string");
  if (!el) throw new Error("it is empty");
  return el;
}
