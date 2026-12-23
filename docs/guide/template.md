# Template engine

The engine behind the `{{…}}` tags. Writing Markdown? The [syntax page](/guide/markdown) is all you need. This page is for code that works with JSON documents.

::: v-pre

## Variables

```
{{ path | format:argument ?? "fallback" }}
```

The format and the fallback are optional.

| Example | |
| --- | --- |
| `{{customer.address.city}}` | A path; `items[0].name` also works |
| `{{total \| currency:USD}}` | Formatted for the locale of the document |
| `{{createdAt \| date:dd/MM/yyyy}}` | |
| `{{phone ?? "no phone"}}` | Used when the value is missing |

| Format | |
| --- | --- |
| `currency:USD` | Any ISO currency. Default `ARS` |
| `number`, `percent` | `0.21` as `percent` is 21% |
| `date` | Short date of the locale |
| `date:dd/MM/yyyy`, `date:yyyy-MM-dd` | The two fixed patterns. Any other prints the locale date |
| `upper`, `lower` | |

A date without a time (`"2026-12-23"`) is a calendar day: no time zone shifts it.

The set of formats is fixed. For anything else, format the value in your code and pass the text.

## API

```ts
import { renderTemplate, inspectVariables } from "velo-text/template";

const { document, diagnostics, usedVariables, unusedVariables } = renderTemplate(template, data, {
  mode: "strict",       // or "tolerant"
  missing: "error",     // or "empty" | "keep"
  locale: "en-US",      // default es-AR
  timezone: "UTC",      // default America/Argentina/Buenos_Aires
});
```

Every export runs it first, so you rarely call it yourself. `inspectVariables(document)` lists the variable nodes; to know which data a template needs, with sample values, use [`inspectTemplate`](/guide/render).

## Repeated rows

```ts
table.repeat = { path: "items", alias: "item", templateRowId: "row_1" };
```

That row is copied once per element, with new ids. Its cells use `{{item.name}}` and `{{itemIndex}}`, which counts from 1.

## Conditions

```ts
{ type: "conditional", id: "c1", expression: "customer.vip && total >= 100",
  children: [/* when true */], elseChildren: [/* optional */] }
```

Inside a line, write `{{#if expr}}…{{else}}…{{/if}}` in the text; it may wrap variables, links and marks.

Expressions have paths, literals, `== != < <= > >=`, `&& || !` and parentheses. A small parser evaluates them: no `eval`, no `Function`.

## Loops

```ts
{ type: "loop", id: "l1", path: "order.items", alias: "item",
  children: [/* {{item.name}}, {{itemIndex}} */],
  emptyChildren: [/* optional: when the list is empty or missing */] }
```

Conditions and loops work at any depth: in callouts, columns, table cells, other loops and footnotes. Variables also work in link targets, headers and footers.

## Limits and safety

- A loop or a repeated table takes 1000 elements.
- A path has 10 levels at most, and a value 10,000 characters.
- Values are always plain text, never HTML or Markdown.
- Only own properties are read; `__proto__`, `prototype` and `constructor` are blocked.

:::
