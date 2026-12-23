# MCP server

Lets any MCP client (Claude Code, Claude Desktop, Cursor, …) create documents. It runs locally over stdio and makes no network requests.

Claude Code:

```bash
claude mcp add velo-text -- npx -y velo-text mcp
```

Clients configured with JSON:

```json
{
  "mcpServers": {
    "velo-text": {
      "command": "npx",
      "args": ["-y", "velo-text", "mcp", "--root", "/path/to/documents"]
    }
  }
}
```

`--root` is the only folder it can read and write; the default is the folder it starts in. Set it for desktop apps, which start servers in a folder of their own.

| Tool | Does |
| --- | --- |
| `save_template` | Checks and saves a document written in Markdown, with `{{variables}}` where the values change |
| `list_templates` | Lists the saved templates and the data each one needs |
| `fill_template` | Makes the PDF, DOCX or ODT files from a template and its values |
| `create_document` | Makes the files straight from Markdown, for documents made only once |
| `inspect_template` | Shows the text of a template, its data and images, and sample data |
| `get_syntax_guide` | Returns the [Markdown guide](markdown.md) |

## Templates: write once, then only fill in

Ask for it in your own words: *"Make a template for our service contract, with the client, the start date and the price as variables."* The agent writes the whole text and saves it:

```json
{
  "name": "contract",
  "markdown": "---\ndescription: Service contract\n---\n# Service contract\n\nBetween **Acme** and **{{client.name}}**, from {{start | date}}, for {{price | currency:USD}} a month.\n\n{{#if trial}}\nThe first month is free.\n{{/if}}"
}
```

The answer has the data to fill in. From then on *"a contract for Ada, 500 a month from March 1st"* only takes the values:

```json
{
  "template": "contract",
  "data": { "client": { "name": "Ada" }, "start": "2027-03-01", "price": 500, "trial": false },
  "output_paths": ["contracts/ada.pdf"]
}
```

- Templates are plain `.md` files in the `templates` folder inside `--root`: edit them by hand, keep them in git, or render them with the CLI. Names may have folders: `legal/contract`.
- Put images (a logo, a signature) next to the template and write `![Logo](logo.svg)`.
- When data is missing nothing is written, and the error lists all of it.
- Existing files and templates are not replaced unless `overwrite` is `true`.
- `template` also takes the path of any other `.md` file inside `--root`.
