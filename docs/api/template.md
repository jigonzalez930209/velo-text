# Template

::: v-pre

`parseVariableSource('{{a.b | currency:USD ?? "-"}}')` — a tag into its path, format and fallback. `tokenizeVariablesInText` splits a text into text and tags.

`renderTemplate(document, data, { mode?, missing?, locale?, timezone? })` → `{ document, diagnostics, usedVariables, unusedVariables, hash }`. Fills variables, expands conditions, loops and repeated rows (`LOOP_LIMIT`, 1000).

`inspectVariables(document)` — the variable nodes: `{ id, path, source, format? }[]`.

`safeResolve(data, path)` → `{ found, value }`. Own properties only.

`formatValue(value, format, locale?, timezone?)` — `currency:XXX`, `number`, `percent`, `date`, `date:dd/MM/yyyy`, `date:yyyy-MM-dd`, `upper`, `lower`. With an unknown format it returns the value as text.

`evaluateExpression(expression, data)` → `boolean`, for conditions.

:::

Guide: [Template engine](/guide/template).
