# Extending

**Commands** work: `registerCommand({ id, label, icon?, canExecute, execute })`, then `getCommand(id)` / `listCommands()` from your own toolbar.

**Node types and formatters do not render yet.** `registerPlugin`, `registerNodeType` and `registerFormatter` only store a definition (`getPlugin`, `listPlugins`, `validatePluginCoverage` read it back). A custom formatter has no effect in templates, and a document with a custom node type fails validation. Do not propose them; use instead:

| Need | Do |
| --- | --- |
| A format of your own | Format the value in code, pass the text as data |
| A block of your own | A function that returns standard nodes, or Markdown |
| Chart, QR, drawing | Build an SVG and insert it as an image: vector in PDF |
