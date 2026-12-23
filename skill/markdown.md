# Markdown for velo-text

GitHub Markdown, plus page setup, template tags and a few blocks. Mistakes are reported with their line number.

## Page setup (optional, first lines of the file)

```
---
title: Monthly report
description: Sales summary for the board
locale: en-US
page: A4
orientation: portrait
margin: 20mm
header: Acme Inc. | | {{date}}
footer: Page {{page}} of {{pages}}
---
```

- `description` is not printed; it tells templates apart.
- `page`: A4 (default), A3, A5, Letter, Legal. `orientation`: portrait or landscape.
- `locale` sets how numbers, currencies and dates are written. Default `es-AR`.
- `header` and `footer`: `left | center | right`. They accept `{{page}}`, `{{pages}}`, `{{title}}`, `{{date}}` (creation date) and your own variables.
- All are optional; no other keys exist.

## Text

```
# Heading 1 … ###### Heading 6
**bold**  *italic*  ~~strike~~  `code`  [link](https://example.com)
Line ending with a backslash\
starts a new line.
```

A plain line break joins lines, as in standard Markdown. Write `\` before `* _ $ | {{` to print them. HTML is not interpreted, except `<br>`.

```
- item
  - nested

1. first
2. second

- [x] done
- [ ] to do

> Quote

Text with a note[^1].

[^1]: Text of the footnote.
```

On a line of their own: `---` draws a horizontal line, `\pagebreak` starts a new page and `[toc]` inserts the table of contents.

List items hold text, code and nested lists only.

## Tables

```
| Product | Price |
| :------ | ----: |
| Coffee  |  4.50 |
```

`:--` left, `:-:` center, `--:` right. Columns fit their content. Write `\|` for a literal bar (not needed inside `{{…}}`).

## Images

```
![Logo](logo.png)
![Logo](logo.png){width=40mm align=center}
```

Sizes: `mm`, `cm`, `in`, `pt`, `px` or `%` of the text width. Without a size: natural, never wider than the page. Images always take their own line. Local PNG, JPEG, WebP or SVG files.

## Formulas

`$E = mc^2$` inside a line, or on lines of their own:

```
$$
\frac{a}{b}
$$
```

`$5 and $10` stays as text.

## Blocks

```
:::warning Payment due
Any content: text, lists…
:::

:::columns 60 40
Left
+++
Right
:::

:::center
Centered text
:::
```

- Callouts: `info`, `tip`, `note`, `warning`, `danger`; the title is optional. `> [!WARNING]` works too.
- `columns`: separate them with `+++`; the widths are optional. Put text, lists and images inside, not tables.
- `center` and `right` align text, headings and images.

## Variables

```
{{customer.name}}
{{total | currency:USD}}
{{phone ?? "no phone"}}
{{items[0].name}}
[Pay now]({{paymentUrl}})
```

Formats: `currency:USD`, `number`, `percent` (0.21 → 21%), `date`, `date:dd/MM/yyyy`, `date:yyyy-MM-dd`, `upper`, `lower`. Values are inserted as plain text, never as Markdown. There is no arithmetic.

## Conditions

Tags on lines of their own wrap whole blocks; inside a line they wrap text:

```
{{#if total > 1000 && customer.vip}}
Thank you for your order.
{{else}}
Orders over 1000 ship free.
{{/if}}

Dear {{#if formal}}Sir or Madam{{else}}{{name}}{{/if}},
```

Operators: `!` `==` `!=` `<` `<=` `>` `>=` `&&` `||` and parentheses. Compare with text in quotes: `status == "paid"`. For a list with items: `items.length > 0`.

## Repeating

```
{{#each people as person}}
- {{person.name}} ({{person.role}})
{{else}}
Nobody yet.
{{/each}}
```

Repeat a table row by wrapping it:

```
| # | Product | Amount |
| --: | :-- | --: |
{{#each items as item}}
| {{itemIndex}} | {{item.name}} | {{item.amount | currency:USD}} |
{{/each}}
| | **Total** | **{{total | currency:USD}}** |
```

`{{itemIndex}}` (the alias plus `Index`) counts from 1. One `{{#each}}` per table, wrapping one row. The tags go on lines of their own.
