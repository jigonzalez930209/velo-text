# Images and storage

## Formats

PNG, JPEG, WebP and SVG work in the editor and in the three export formats, on Node and in the browser. The decoders are part of the library: no browser, `sharp` or canvas is needed.

| | PDF | DOCX | ODT |
| --- | --- | --- | --- |
| PNG | Downscaled to its size on the page | Original | Original |
| JPEG | Original | Original | Original |
| WebP | Decoded, with transparency | PNG | Original |
| SVG | Vectors, with its text in the document fonts | PNG, 1600 px on the longest side | Original |

- Of an animated WebP, the first frame is used.
- SVGs with masks, translucent gradients or groups with opacity become pixels in the PDF.
- **Not drawn in an SVG:** filters (shadows, blur), pattern fills, embedded bitmaps, `foreignObject`, text on a path and characters missing from the document fonts. The short API returns a warning that names them.
- External references inside an SVG are never followed.
- A damaged image is an error that names the file.

## Pass images to an export

By the name used in the document:

```ts
import { toPdf } from "velo-text/render";

await toPdf("![Logo](logo.svg){width=40mm}", {}, { images: { "logo.svg": bytes } });
```

With `exportDocument`, by asset id: `assets: { logo: { id: "logo", mediaType: "image/svg+xml", data: bytes } }`.

## Check an upload

```ts
import { sniffImage, getDimensions, sanitizeSvg } from "velo-text";

sniffImage(bytes, "image/png");          // { mediaType, valid, reason? } from the first bytes, not the name
getDimensions(bytes, "image/webp");      // { widthPx, heightPx } without decoding; null for SVG
sanitizeSvg(text);                       // removes scripts, handlers, foreignObject and remote references
```

Use `sanitizeSvg` before showing someone else's SVG in a page.

## Store them

The document keeps an `AssetRef` with `storageKey` and `sha256`, never a URL: signed URLs expire. A usual upload:

```
size limit → sniffImage → getDimensions → SHA-256 → upload intent → PUT to a presigned URL → confirm → insert the node
```

The repository has two pieces to start from. They are not package entry points, so copy what you need:

- `src/assets/store` — in-memory reference store: deduplicates by tenant and hash, counts references and collects the unused.
- `src/adapters/s3-compatible` — presigned URLs (SigV4) limited by key, method, expiry and checksum, plus a fake for tests. Example: `examples/s3.mjs`.
