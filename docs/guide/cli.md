# Command line

`npx velo-text` turns a Markdown file and a JSON file into a finished document. There is nothing to configure.

```bash
npx velo-text init                                   # writes invoice.md and invoice.json
npx velo-text render invoice.md -d invoice.json      # writes invoice.pdf
```

::: v-pre

## `render`

```bash
npx velo-text render contract.md -d ada.json -o ada.pdf -o ada.docx
```

| Option | |
| --- | --- |
| `-d`, `--data <file.json>` | Values for the `{{variables}}` |
| `-o`, `--out <file>` | `.pdf`, `.docx` or `.odt`. Repeat it to write several. Default: the template name with `.pdf` |
| `--missing <mode>` | Missing data: `error` (default), `empty` (blank) or `keep` (prints the tag) |

The template is Markdown ([syntax](/guide/markdown)) or a `.json` file with a `PortableDocument`. Image paths are relative to the template.

## `inspect`

```bash
npx velo-text inspect contract.md
```

Lists the data and the images the template needs, and prints a sample JSON you can edit.

## `init`

`npx velo-text init [folder]` writes a sample invoice and its data.

## `mcp`

`npx velo-text mcp [--root <folder>]` starts the [MCP server](/guide/mcp) for AI agents.

## `skill`

`npx velo-text skill` installs the agent skill in `.claude/skills/`, `.cursor/skills/` and `.agents/skills/`.

| Option | |
| --- | --- |
| `--dir <path>` | Project folder. Default: the current one |
| `--no-claude`, `--no-cursor`, `--no-agents` | Skip that folder |

## Errors and warnings

Warnings do not stop the document from being made. After an error nothing is written, the message says what to fix, and the exit code is `1`:

```
error: Line 12: {{#each}} is not closed; add {{/each}} after the row
error: Missing data: customer.name, total. Pass the values, or write a default in the template: {{customer.name ?? "-"}}.
```

:::
