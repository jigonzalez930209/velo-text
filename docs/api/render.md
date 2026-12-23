# Short API

Guide with examples: [Short API](/guide/render).

## `velo-text/render`

```ts
toPdf(source, data?, options?): Promise<Uint8Array>
toDocx(source, data?, options?): Promise<Uint8Array>
toOdt(source, data?, options?): Promise<Uint8Array>
render(source, format, data?, options?): Promise<RenderedFile>
inspectTemplate(source): TemplateInfo
```

`source` is Markdown or a `PortableDocument`; `format` is `"pdf"`, `"docx"` or `"odt"`.

```ts
interface RenderedFile {
  bytes: Uint8Array;
  format: "pdf" | "docx" | "odt";
  mediaType: string;
  pages?: number;      // PDF only
  warnings: string[];
}

interface RenderFileOptions extends PageOptions {
  images?: Record<string, Uint8Array>; // by the name used in the document
  missing?: "error" | "empty" | "keep";
  timezone?: string;
  clock?: Clock;
}

interface TemplateInfo {
  fields: { path: string; format?: string; required: boolean }[];
  images: string[];
  sampleData: Record<string, unknown>;
}
```

`MissingDataError` has `.missing`, the names of the absent values and images. `MEDIA_TYPES` maps each format to its MIME type.

## `velo-text/markdown`

```ts
markdownToDocument(markdown, options?): PortableDocument
```

`options` are the page options (`title`, `description`, `locale`, `page`, `orientation`, `margin`, `header`, `footer`), which win over the front matter, plus `id` and `clock`. `PAGE_SIZES` lists the paper names. A mistake throws `MarkdownError`, with the line in `.line`.

## `velo-text/mcp`

Node only. To start the server from the terminal, see [MCP server](/guide/mcp).

```ts
serveStdio({ root, version }): Promise<void>             // until the input closes
createMcpHandler({ root, version }): (message) => Promise<object | undefined>
```

`createMcpHandler` answers one JSON-RPC message, for another transport.
