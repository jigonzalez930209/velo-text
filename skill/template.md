# Templates

The engine under the Markdown tags, on JSON documents. For Markdown see [markdown.md](markdown.md).

No JS eval. Formatters are registered functions.

## Grammar

```
{{ path [| format[:arg]] [?? "fallback"] }}
path = ident { .ident | [int] }
```

Examples: `{{name}}`, `{{customer.address.city}}`, `{{invoice.total | currency:ARS}}`, `{{createdAt | date:dd/MM/yyyy}}`, `{{missing ?? "Sin datos"}}`.

## API

```ts
import { parseVariableSource, tokenizeVariablesInText, safeResolve, formatValue, renderTemplate, inspectVariables } from "velo-text";
// or velo-text/template

parseVariableSource("{{a.b | currency:USD ?? \"x\"}}");
const rendered = renderTemplate(document, data, {
  mode: "strict", // or "tolerant"
  locale: "es-AR",
  timezone: "America/Argentina/Buenos_Aires",
  missing: "error", // "empty" | "keep"
});
// { document, diagnostics, usedVariables, unusedVariables }
inspectVariables(document);
```

`safeResolve` — own-property only; blocks `__proto__` / `prototype` / `constructor`; max depth 10; max string length 10000; results are **text**, never HTML.

Built-in formatters: `currency`, `number`, `percent`, `date`, `upper`, `lower`. A date without a time (`"2026-12-23"`) is a calendar day: no time zone shifts it. Extra: `registerFormatter(name, fn)`.

## Repeat rows

```ts
table.repeat = { path: "items", alias: "item", templateRowId: table.rows[0].id };
// cell: {{item.name}}, {{itemIndex}} (from 1)  → clone template row per element, new ids
```

Empty collection → fallback row. Cap 1000 rows. Layout can repeat header rows on page split.

## Conditions and loops

- Blocks: `{ type: "conditional", expression, children, elseChildren? }`, `{ type: "loop", path, alias, children, emptyChildren? }`.
- Inside a line: `{{#if x}}…{{else}}…{{/if}}` in text nodes; it may wrap variables, links and marks.
- Variables also resolve in link targets (`href: "{{url}}"`) and in headers and footers.

## Export fill

`exportDocument({ document, data, assets, ... })` runs `renderTemplate` before writers. `missingVariable`: `"error" | "empty" | "keep"`.
