# Short API

```ts
import { render, toPdf, toDocx, toOdt, inspectTemplate } from "velo-text/render";
```

Also exported by `"velo-text"`. `velo-text/render` leaves the editor out: prefer it on servers. The first argument is Markdown ([syntax](markdown.md)) or a `PortableDocument`.

```ts
const pdf = await toPdf(markdown, data, options);                          // Uint8Array
const { bytes, mediaType, pages, warnings } = await render(markdown, "docx", data, options);
```

| Option | Default | |
| --- | --- | --- |
| `images` | `{}` | Bytes by the name used in the Markdown: `{ "logo.png": bytes }` |
| `missing` | `"error"` | Missing data: `error`, `empty` (blank) or `keep` (prints the tag) |
| `timezone` | `America/Argentina/Buenos_Aires` | For dates that carry a time |
| `clock` | now | `{ nowIso: () => "2026-01-01T00:00:00.000Z" }` gives identical bytes every time |
| `title` `locale` `page` `orientation` `margin` `header` `footer` | | Same as the front matter, and win over it. Markdown sources only |

## Errors

- `MarkdownError` — a mistake in the template. `.line` has the line.
- `MissingDataError` — `.missing` lists every absent value and image.

Images can be PNG, JPEG, WebP or SVG in every format, with no browser involved. PDF keeps SVG as vectors, with its text in the document fonts; Word gets a PNG. A damaged image is an error that names it.

`warnings` (from `render`) are readable sentences about things that did not stop the file, like an invalid formula.

## What does a template need?

```ts
const { fields, images, sampleData } = inspectTemplate(markdown);
// fields: [{ path: "items[].name", required: true }, …]
```

Use `sampleData` to build a form, a test or a first JSON file.

## Server

```ts
import fs from "node:fs/promises";
import express from "express";
import { render, MissingDataError } from "velo-text/render";

const template = await fs.readFile("invoice.md", "utf8");
const logo = await fs.readFile("logo.png");

express().use(express.json()).post("/invoice", async (req, res) => {
  try {
    const { bytes, mediaType } = await render(template, "pdf", req.body, { images: { "logo.png": logo } });
    res.type(mediaType).send(Buffer.from(bytes));
  } catch (e) {
    if (e instanceof MissingDataError) res.status(422).json({ missing: e.missing });
    else throw e;
  }
}).listen(3000);
```

## Markdown in the editor

```ts
import { markdownToDocument, mountVanillaEditor } from "velo-text";
import "velo-text/themes/base.css";
import "velo-text/themes/components.css";

mountVanillaEditor(host, { document: markdownToDocument(markdown) });
```

Then export what the user edited: `await toPdf(editor.getDocument(), data)`.
