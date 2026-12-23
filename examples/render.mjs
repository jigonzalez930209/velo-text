#!/usr/bin/env node
// Markdown + data → PDF, Word and LibreOffice. Run: node examples/render.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { render } from "velo-text/render";

const template = `---
title: Quote
locale: en-US
footer: "Page {{page}} of {{pages}}"
---
![Logo](logo.svg){width=30mm}

# Quote for {{customer.name}}

| Service | Amount |
| :-- | --: |
{{#each items as item}}
| {{item.name}} | {{item.amount | currency:USD}} |
{{/each}}
| **Total** | **{{total | currency:USD}}** |

Valid until {{validUntil | date}}.
`;

const data = {
  customer: { name: "Ada Lovelace" },
  items: [{ name: "Design", amount: 1200 }, { name: "Development", amount: 3400 }],
  total: 4600,
  validUntil: "2027-01-31",
};

const logo = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40">
  <rect width="120" height="40" rx="8" fill="#2563eb"/>
  <text x="60" y="26" font-size="18" font-weight="bold" fill="#fff" text-anchor="middle">ACME</text>
</svg>`;

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "velo-text-"));
for (const format of ["pdf", "docx", "odt"]) {
  const { bytes, warnings } = await render(template, format, data, { images: { "logo.svg": new TextEncoder().encode(logo) } });
  const file = path.join(folder, `quote.${format}`);
  fs.writeFileSync(file, bytes);
  console.log(file, ...warnings);
}
