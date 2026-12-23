# Assets

`src/assets/sniff/index.ts` — `sniffImage(bytes, declared?) → {mediaType, valid, reason}` (PNG `89 50 4E 47`, JPEG `FF D8 FF`, WebP `RIFF....WEBP`, SVG, also after a comment or DOCTYPE).

`src/assets/dimensions/index.ts` — `getDimensions(bytes, mediaType?) → { widthPx, heightPx } | null` for PNG, JPEG and WebP. SVG has no pixels: `null`.

`src/assets/hashing/index.ts` — `sha256Hex` (WebCrypto or Node `crypto`), `sha256HexSync`.

`src/assets/svg/index.ts` — `sanitizeSvg` (allowlist elements/attrs, strips `script`, `foreignObject`, `javascript:`).

`src/assets/icons/index.ts` — 62 icons, `getIconSvg(name,{size,color,className,title})` with `currentColor`, `getAllIcons`, `iconCss`.

`src/assets/store/index.ts` — `createInMemoryAssetStore()`, an `AssetStore` (`createIntent` dedupe per tenant, `confirm`, `addReference`, `gc`, `list` keyset).

Exported by the package: `sniffImage`, `isAllowedMediaType`, `getDimensions`, `sanitizeSvg`, `getIconSvg`, `getAllIcons`, `iconCss`. The store, the hashes and `src/adapters/s3-compatible` are reference code in the repository.

Guide: [Images and storage](/guide/assets).
