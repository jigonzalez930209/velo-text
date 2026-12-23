# Files from your backend

## From Markdown

<<< @/../examples/render.mjs{js}

An Express server with images and errors: [Short API](/guide/render#server).

## From the editor


The editor stores <code v-pre>{{name}}</code> as a `VariableNode`. The backend does **not** parse HTML. Discover inject points with [`reportSlots`](/guide/api-report) (`velo-text/api-report`), then send AST + `data` + assets.

```json
{
  "document": { "...editor.getDocument()..." },
  "data": { "name": "Ada Lovelace", "total": 1280, "customer": { "name": "Acme" } }
}
```

The images go in `assets`, by id: `{ "mediaType": "image/png", "data": "<base64>" }`. `handlePdfExportJson` answers PDF with status 200, 400 when the body has no document and 422 when the export fails. The same body works for:

<<< @/../examples/backend/client-fill.js

<<< @/../examples/backend/vite.config.ts

<<< @/../examples/backend/express.ts

<<< @/../examples/backend/vercel-api.ts
