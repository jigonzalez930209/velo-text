# Core — Model

`src/core/model/types.ts` — barrel: `primitives.ts`, `inline.ts`, `block.ts`, `document.ts`. Exports `PortableDocument`, `BlockNode` (16 block types), `InlineNode`, `AssetRef`, `PageSettings`, `Selection`, ports.

`src/core/model/factories.ts` — `createDocument(opts)`, `createIdGenerator`, `createSystemClock`, `createParagraph`, `createHeading`, `createText`, `createVariable`, `createEquation`, `createImageBlock` (optional `align`, `widthUm`, `heightUm`), `createTable`, `createColumns` with injected `IdGenerator`/`Clock`, defaults `A4 210x297mm`, `locale es-AR`.

Imported from `velo-text` or `velo-text/core`. Blocks without a factory (`callout`, `code-block`, `loop`…) are plain objects: see the [data model](/guide/model).
