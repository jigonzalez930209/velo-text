# Extending

## Editor commands

`listCommands()` and `getCommand(id)` return the commands you register, for your own toolbar or menu:

```ts
import { registerCommand, getCommand, listCommands } from "velo-text";

registerCommand({
  id: "insert-signature",
  label: "Signature",
  icon: "image",
  canExecute: () => true,
  execute: () => editor.commands.insertImage("signature"),
});
```

## Node types and formatters: not connected yet

`registerPlugin`, `registerNodeType` and `registerFormatter` keep a definition in a registry, and `getPlugin` or `listPlugins` read it back. **Rendering does not use that registry yet:**

- A formatter registered this way has no effect in templates.
- A document with a node type of your own fails validation, so it cannot be exported.

Until then:

| You want | Do this |
| --- | --- |
| A format of your own | Format the value in your code and pass the text as data |
| A block of your own | Write a function that returns standard nodes (paragraphs, tables, images) |
| A drawing, a chart, a QR code | Make an SVG and [insert it as an image](/guide/assets): it stays vector in PDF |

`PluginDef` is in `src/core/plugin/index.ts`. Its status is tracked in the [roadmap](/guide/roadmap).
