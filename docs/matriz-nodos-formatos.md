---
aside: false
---

# Node × format matrix

What each block does in the editor and in the three formats.

✅ complete · ⚠️ limited

| Node | Editor | PDF | ODT | DOCX | Notes |
|---|---|---|---|---|---|
| Paragraph | ✅ | ✅ | ✅ | ✅ | Alignment and indent |
| Heading 1–6 | ✅ | ✅ | ✅ | ✅ | Feed the outline and the table of contents; never alone at the end of a PDF page |
| Quote | ✅ | ✅ | ✅ | ✅ | |
| Lists | ✅ nested, Tab / Shift+Tab | ✅ | ✅ | ✅ | |
| Task list | ✅ clickable | ✅ | ✅ | ✅ | |
| Table | ✅ merge, split, resize | ✅ | ✅ | ✅ | Borders, header fill, widths; the header repeats on every page |
| Columns | ✅ | ✅ | ✅ | ✅ | Office files use a table without borders. In PDF: text, lists and one image per column |
| Image: PNG, JPEG | ✅ resize, align, replace | ✅ | ✅ | ✅ | |
| Image: WebP | ✅ | ✅ decoded | ✅ original | ✅ as PNG | First frame of an animation |
| Image: SVG | ✅ | ✅ vector | ✅ original | ✅ as PNG | No filters, patterns or embedded bitmaps |
| Inline image | ✅ | ⚠️ not drawn, with a diagnostic | ⚠️ | ⚠️ | Use an image block |
| Variable, format, default | ✅ chip with preview | ✅ | ✅ | ✅ | |
| Repeated rows | ✅ | ✅ | ✅ | ✅ | 1000 at most |
| Condition `#if` / `else` | ✅ | ✅ | ✅ | ✅ | |
| Loop `#each` / `else` | ✅ | ✅ | ✅ | ✅ | 1000 at most |
| Code block | ✅ | ✅ highlighted | ✅ | ✅ | 9 languages, optional line numbers |
| Callout | ✅ | ✅ | ✅ | ✅ | info, tip, warning, danger, note |
| Table of contents | ✅ clickable | ✅ links and outline | ✅ pre-filled | ✅ Word field, pre-filled | |
| Section break | ✅ | ✅ | ✅ | ✅ | Orientation, size, margins, page numbering |
| Header and footer | ✅ dialog | ✅ | ✅ live fields | ✅ live fields | First page and odd / even variants |
| Footnotes | ✅ | ✅ | ✅ native | ✅ native | Automatic or custom mark |
| Page break, horizontal rule | ✅ | ✅ | ✅ | ✅ | |
| Bold, italic, underline, strike, code | ✅ | ✅ | ✅ | ✅ | |
| Color, highlight, font, size | ✅ | ✅ | ✅ | ✅ | PDF embeds the four document fonts |
| Link | ✅ | ✅ | ✅ | ✅ | `http:`, `https:`, `mailto:` |
| Hard break | ✅ | ✅ | ✅ | ✅ | |
| Formula, inline or block | ✅ | ✅ vector | ✅ LibreOffice formula | ✅ Word equation | Typeset by MathJax 4 |
| Your own node type | ⚠️ placeholder | — | — | — | [Not connected yet](/guide/plugins) |
