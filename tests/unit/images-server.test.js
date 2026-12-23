/** WebP and SVG without a browser: decoding, drawing and what each format receives. */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import zlib from "node:zlib";
import { decodeWebp } from "../../dist/export/images/webp/index.js";
import { loadSvg, rasterize } from "../../dist/export/images/svg/index.js";
import { fitsPdf } from "../../dist/export/pdf/svg-form.js";
import { encodePng } from "../../dist/export/images/png-encode.js";
import { getDimensions } from "../../dist/assets/dimensions/index.js";
import { sniffImage } from "../../dist/assets/sniff/index.js";
import { render } from "../../dist/render/index.js";

const samples = JSON.parse(fs.readFileSync(new URL("../samples/webp.json", import.meta.url), "utf8"));
const bytesOf = (name) => new Uint8Array(Buffer.from(samples[name].data, "base64"));
const hash = (b) => crypto.createHash("sha256").update(b).digest("hex").slice(0, 16);
const enc = (s) => new TextEncoder().encode(s);
const svg = (body, attrs = 'viewBox="0 0 100 100"') => enc(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${body}</svg>`);
const failure = (p) => Promise.resolve().then(p).then(() => assert.fail("should fail"), (e) => e.message);

/** Draws at 100×100 and reads pixels as [r, g, b, a]. */
async function draw(body, attrs) {
  const scene = await loadSvg(svg(body, attrs));
  const img = rasterize(scene, 100);
  const at = (x, y) => { const i = y * img.width + x; return [...img.rgb.slice(i * 3, i * 3 + 3), img.alpha ? img.alpha[i] : 255]; };
  return { scene, img, at };
}
const near = (got, want, msg) => assert(got.every((v, i) => Math.abs(v - want[i]) <= 6), `${msg ?? ""} got ${got}, expected ${want}`);

/** Files of a ZIP: name → bytes. */
function readZipEntries(zip) {
  const b = Buffer.from(zip); const files = {};
  for (let i = 0; b.readUInt32LE(i) === 0x04034b50;) {
    const size = b.readUInt32LE(i + 18), n = b.readUInt16LE(i + 26), start = i + 30 + n + b.readUInt16LE(i + 28);
    const raw = b.subarray(start, start + size);
    files[b.toString("utf8", i + 30, i + 30 + n)] = new Uint8Array(b.readUInt16LE(i + 8) ? zlib.inflateRawSync(raw) : raw);
    i = start + size;
  }
  return files;
}

/** The drawing operators of every object of a PDF. */
function streams(pdf) {
  const buf = Buffer.from(pdf); const text = buf.toString("latin1"); const out = [];
  for (const m of text.matchAll(/<<((?:(?!endobj)[\s\S])*?)>>\s*stream\r?\n/g)) {
    const start = m.index + m[0].length; const raw = buf.subarray(start, text.indexOf("endstream", start));
    let body = raw; if (/FlateDecode/.test(m[1])) { try { body = zlib.inflateSync(raw); } catch { /* not a whole stream */ } }
    out.push({ dict: m[1], body: body.toString("latin1") });
  }
  return out;
}

test("webp: same pixels as libwebp (lossy, lossless, alpha, palette, animation)", () => {
  for (const [name, want] of Object.entries(samples)) {
    const img = decodeWebp(bytesOf(name));
    assert.deepEqual([img.width, img.height], [want.width, want.height], name);
    assert.equal(hash(img.rgb), want.rgb, `${name} rgb`);
    if (want.alpha) assert.equal(hash(img.alpha), want.alpha, `${name} alpha`);
    const d = getDimensions(bytesOf(name), "image/webp");
    assert.deepEqual([d.widthPx, d.heightPx], [want.width, want.height], `${name} dimensions`);
  }
});

test("webp: damaged files fail cleanly", () => {
  for (const name of Object.keys(samples)) {
    const whole = bytesOf(name);
    for (const cut of [0, 11, 20, 30]) assert.throws(() => decodeWebp(whole.slice(0, cut)), undefined, `${name} cut at ${cut}`);
    for (let i = 12; i < whole.length; i += 7) {
      const bad = whole.slice(); bad[i] ^= 0xff;
      try { decodeWebp(bad); } catch (e) { assert(e instanceof Error && !(e instanceof TypeError), `${name}@${i}: ${e}`); }
    }
  }
});

test("svg: shapes, styles and transforms", async () => {
  const { at, scene } = await draw(`<style>.k{fill:#00f} g > rect{fill:lime} #z{fill:red !important}</style>
    <rect class="k" width="20" height="20"/><g transform="translate(30 0)"><rect width="20" height="20"/></g><rect id="z" fill="blue" x="60" width="20" height="20"/>
    <circle cx="10" cy="40" r="8" style="fill:rgb(255,0,255)"/><ellipse cx="40" cy="40" rx="9" ry="5" fill="var(--x, orange)"/><polygon points="60,30 80,30 80,50 60,50" fill="teal"/>
    <path d="M0 60h20v20h-20zM5 65h10v10h-10z" fill-rule="evenodd"/><line x1="30" y1="70" x2="50" y2="70" stroke="red" stroke-width="6"/><polyline points="60,60 80,60 80,80" fill="none" stroke="navy" stroke-width="6" stroke-linejoin="round" stroke-linecap="square"/>
    <rect y="90" width="10" height="10" fill="var(--none)"/><path d="M20 95h60" stroke="red" stroke-width="8" stroke-dasharray="20 20"/>`);
  near(at(10, 10), [0, 0, 255, 255]); near(at(40, 10), [0, 255, 0, 255]); near(at(70, 10), [255, 0, 0, 255]);
  near(at(10, 40), [255, 0, 255, 255]); near(at(40, 40), [255, 165, 0, 255]); near(at(70, 40), [0, 128, 128, 255]);
  near(at(2, 62), [0, 0, 0, 255]); assert.equal(at(10, 70)[3], 0, "even-odd hole"); near(at(40, 70), [255, 0, 0, 255]); near(at(79, 70), [0, 0, 128, 255]);
  near(at(5, 95), [0, 0, 0, 255], "unknown variable: default"); near(at(30, 95), [255, 0, 0, 255]); assert.equal(at(50, 95)[3], 0, "gap of the dash");
  assert.deepEqual(scene.unsupported, []); assert(fitsPdf(scene));
});

test("svg: gradients, clips, masks, use, symbol, markers and group opacity", async () => {
  const { at, scene } = await draw(`<defs><linearGradient id="a"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient><radialGradient id="r" xlink:href="#a"/>
    <clipPath id="c"><circle cx="50" cy="10" r="8"/></clipPath><mask id="m"><rect x="70" width="10" height="20" fill="#fff"/></mask><symbol id="s" viewBox="0 0 10 10"><rect width="10" height="10" fill="lime"/></symbol>
    <marker id="k" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0h10v10h-10z" fill="context-stroke"/></marker></defs>
    <rect width="30" height="20" fill="url(#a)"/><g clip-path="url(#c)"><rect x="40" width="20" height="20"/></g><rect x="70" width="20" height="20" mask="url(#m)"/>
    <use href="#s" x="0" y="30" width="20" height="20"/><path d="M30 40h30" stroke="red" stroke-width="3" marker-end="url(#k)"/><g opacity=".5"><rect y="60" width="20" height="20" fill="red"/><rect y="60" width="20" height="20" fill="blue"/></g><circle cx="80" cy="70" r="10" fill="url(#r)"/>`);
  assert(at(2, 10)[0] > 220 && at(27, 10)[2] > 220, "linear"); near(at(80, 70), [237, 0, 18, 255], "radial");
  assert.equal(at(50, 10)[3], 255); assert.equal(at(41, 1)[3], 0, "clipped"); assert.equal(at(75, 10)[3], 255); assert.equal(at(85, 10)[3], 0, "masked");
  near(at(10, 40), [0, 255, 0, 255]); near(at(60, 44), [255, 0, 0, 255], "marker takes the colour of the line"); near(at(10, 70), [0, 0, 255, 128], "opacity of the group as a whole");
  assert(!fitsPdf(scene), "masks need pixels");
});

test("svg: text becomes outlines; what cannot be drawn is listed", async () => {
  const { img, scene } = await draw('<text x="50" y="60" font-size="40" font-weight="bold" text-anchor="middle">Añ<tspan fill="red">H</tspan></text>');
  assert(img.alpha.some((a) => a === 255)); assert(fitsPdf(scene));
  const odd = await loadSvg(svg('<defs><filter id="f"/><pattern id="p"/></defs><rect filter="url(#f)" width="5" height="5"/><rect fill="url(#p)" width="5" height="5"/><image href="http://x.test/a.png" width="5" height="5"/><foreignObject/><text>日</text><use href="http://x.test/a.svg#b"/>'));
  assert(odd.unsupported.length >= 5, odd.unsupported.join());
  const r = await render("![x](x.svg)", "pdf", {}, { images: { "x.svg": svg('<rect filter="url(#f)" width="5" height="5"/>') } });
  assert.match(r.warnings[0], /SVG image "x.svg" is drawn without filters/);
});

test("svg: hostile and broken files stay harmless", async () => {
  const bomb = `<defs><g id="a0"><path d="M0 0h1"/></g>${Array.from({ length: 30 }, (_, i) => `<g id="a${i + 1}">${`<use href="#a${i}"/>`.repeat(10)}</g>`).join("")}</defs><use href="#a30"/>`;
  assert.match(await failure(() => loadSvg(svg(bomb))), /too (many|deep)|deeply/);
  assert.match(await failure(() => loadSvg(svg("<g>".repeat(5000)))), /deeply/);
  assert.match(await failure(() => loadSvg(enc("<html/>"))), /not an SVG/);
  const loop = await draw('<g id="q"><use href="#q"/><rect width="50" height="50"/></g>'); near(loop.at(20, 20), [0, 0, 0, 255]);
  const entity = await loadSvg(enc('<!DOCTYPE svg [<!ENTITY a SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><text>&a;</text></svg>')); assert(entity.root);
  const odd = svg('<path d="M0 0L NaN 3"/><rect width="1e400" height="5"/><circle r="1e300"/><path d="M0 0h1e9" stroke="red" stroke-dasharray=".0001"/>');
  const { bytes } = await render("![x](x.svg)", "pdf", {}, { images: { "x.svg": odd } });
  assert(!streams(bytes).some((s) => /\/Form/.test(s.dict) && /NaN|Infinity|\de[+-]?\d/.test(s.body)));
  assert.equal(sniffImage(enc("<!-- logo --><svg/>")).mediaType, "image/svg+xml"); assert.notEqual(sniffImage(enc("<!DOCTYPE html><html/>")).mediaType, "image/svg+xml");
});

test("pdf: SVG stays vector, masks and WebP become pixels", async () => {
  const pdf = async (image, name) => streams((await render(`![x](${name})`, "pdf", {}, { images: { [name]: image } })).bytes);
  const vector = await pdf(svg('<defs><linearGradient id="a"><stop stop-color="red"/><stop offset="1"/></linearGradient><clipPath id="c"><rect width="50" height="50"/></clipPath></defs><circle cx="50" cy="50" r="40" fill="url(#a)" stroke="blue" stroke-opacity=".5"/><g clip-path="url(#c)"><path d="M0 0h90" stroke="red"/></g>'), "a.svg");
  const form = vector.find((s) => /\/Form/.test(s.dict)); assert(form && / c\n/.test(form.body)); assert(!vector.some((s) => /\/Subtype\s*\/Image/.test(s.dict)));
  const raster = await pdf(svg('<mask id="m"><rect width="50" height="50" fill="#fff"/></mask><rect width="90" height="90" mask="url(#m)"/>'), "a.svg");
  assert(raster.some((s) => /\/Image/.test(s.dict) && /\/SMask/.test(s.dict)));
  assert((await pdf(bytesOf("lossy"), "a.webp")).some((s) => /\/Width 37\b/.test(s.dict)));
  assert((await pdf(bytesOf("lossyAlpha"), "a.webp")).some((s) => /\/SMask/.test(s.dict)));
});

test("word gets real PNGs, ODT the original files; damaged images are named", async () => {
  const images = { "a.svg": svg('<rect width="100" height="100" fill="red"/>'), "b.webp": bytesOf("lossy") };
  const docx = readZipEntries((await render("![x](a.svg)\n\n![x](b.webp)", "docx", {}, { images })).bytes);
  const media = Object.keys(docx).filter((n) => n.startsWith("word/media/"));
  assert(media.length === 2 && media.every((n) => n.endsWith(".png")), media.join());
  for (const n of media) assert(getDimensions(docx[n], "image/png").widthPx > 30);
  const odt = Object.keys(readZipEntries((await render("![x](a.svg)\n\n![x](b.webp)", "odt", {}, { images })).bytes));
  assert(odt.some((n) => n.endsWith(".svg")) && odt.some((n) => n.endsWith(".webp")));
  assert.match(await failure(() => render("![x](b.webp)", "pdf", {}, { images: { "b.webp": bytesOf("lossy").slice(0, 60) } })), /Image "b.webp" is damaged/);
});

test("pdf: image and text of a column do not overlap; big packages build", async () => {
  const page = async (body) => streams((await render(`:::columns 40 60\n${body}\n+++\nx\n:::`, "pdf", {}, { images: { "a.svg": svg('<rect width="100" height="100"/>', 'width="100" height="100"') } })).bytes).find((s) => / cm \/Im/.test(s.body)).body;
  const at = (b) => ({ image: Number(/ ([\d.]+) cm \/Im/.exec(b)[1]), text: Number(/ ([\d.]+) Tm/.exec(b)[1]) });
  const above = at(await page("![x](a.svg)\nCaption")); assert(above.text < above.image, JSON.stringify(above));
  const below = at(await page("Caption\n\n![x](a.svg)")); assert(below.text > below.image + 70, JSON.stringify(below));
  const noise = crypto.randomBytes(600 * 600 * 3);
  const png = await encodePng(600, 600, new Uint8Array(noise));
  assert((await render("![x](a.png)", "docx", {}, { images: { "a.png": png } })).bytes.length > 900_000);
});
