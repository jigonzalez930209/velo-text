# Extensions

`src/editor-web/toolbar/index.ts` — `registerCommand(def)`, `getCommand(id)`, `listCommands()`. `CommandDef` is `{ id, label, icon?, canExecute, execute }`.

`src/core/plugin/index.ts` — `registerPlugin(def)`, `unregisterPlugin(type)`, `getPlugin(type)`, `listPlugins()`, `registerNodeType`, `getNodeTypePlugin`, `isPluginNodeType`, `registerFormatter`, `validatePluginCoverage()`.

::: warning
The plugin functions only store definitions. Templates, validation and exports do not use them yet. What to do meanwhile: [Extending](/guide/plugins).
:::
