# Template Engine

## Grammar (EBNF)
```
variable = "{{", ws, path, [ws, "|", ws, format], [ws, "??", ws, string], ws, "}}" ;
path     = identifier, { ".", identifier | "[", integer, "]" } ;
format   = identifier, [":", formatArg] ;
```
Examples: `&#123;&#123;name&#125;&#125;`, `&#123;&#123;customer.address.city&#125;&#125;`, `&#123;&#123;invoice.total | currency:ARS&#125;&#125;`, `&#123;&#123;createdAt | date:dd/MM/yyyy&#125;&#125;`, `&#123;&#123;missing ?? "Sin datos"&#125;&#125;`

No JS execution; formatters are registered typed functions.

## API
```ts
const result = renderTemplate(document, data, {
  mode: "strict", locale: "es-AR", timezone: "America/Argentina/Buenos_Aires", missing: "error"
});
// → { document: materialized, diagnostics, usedVariables, unusedVariables }
```

## Security
- Own-property access only, blocks `__proto__`/`prototype`/`constructor`, max depth 10, max result length 10000, values become text nodes never HTML.

## Repeat rows
```ts
table.repeat = { path: "items", alias: "item", templateRowId: "tmpl" }
// Inside cell: {{item.name}} → cloned per collection element with new IDs
```
Handles empty collection (fallback row), limit 1000, header repeat on page split via layout.

## Conditionals

```ts
{ type: "conditional", id: "c1", expression: "customer.vip && total >= 100",
  children: [/* when true */], elseChildren: [/* when false (optional) */] }
```

Inline text can use <code>&#123;&#123;#if expr&#125;&#125;…&#123;&#123;else&#125;&#125;…&#123;&#123;/if&#125;&#125;</code>. Expressions are parsed by a small recursive-descent evaluator (no `eval`, no `Function`): paths, literals, `== != < <= > >=`, `&& || !` and parentheses.

## Loops

```ts
{ type: "loop", id: "l1", path: "order.items", alias: "item",
  children: [/* {{item.name}}, {{itemIndex}} (1-based) */],
  emptyChildren: [/* shown when the array is empty or missing (optional) */] }
```

The body is copied once per element (ids get a suffix, so they stay unique), limit 1000. Conditionals and loops expand at any depth: inside callouts, columns, table cells, other loops and footnotes. Every export runs the template first, so PDF, DOCX and ODT always see the expanded document. In the editor both blocks are shown framed (`if …`, `for each … in …`) and are not edited as text.

See `src/template/parser/parser.ts`, `resolver/resolver.ts`, `formatter/`.
