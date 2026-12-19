# Public API Report — velo-text v1.0.4
Generated: 2026-12-18T23:38:27.138Z

## Exports from `src/public-api`
- `COLUMN_PRESETS`
- `DOCUMENT_FONTS`
- `DocxWriter`
- `Editor`
- `EditorOptions`
- `ExportFormat`
- `ExportPdfResult`
- `ExportRequest`
- `ExportResult`
- `History`
- `IconName`
- `IconOptions`
- `OdtWriter`
- `PDF_FILL_OPTIONS`
- `PdfDiag`
- `PdfWriter`
- `PluginDef`
- `ThemeName`
- `ThemeTokens`
- `XmlWriter`
- `ZipWriter`
- `allThemesCss`
- `assertValid`
- `canonicalBytes`
- `canonicalStringify`
- `clampTableSize`
- `collectOutline`
- `collectPdfDiagnostics`
- `contentHashHex`
- `crc32`
- `createCollapsedSelection`
- `createColumns`
- `createDocument`
- `createEditor`
- `createEquation`
- `createEquationBlock`
- `createHeading`
- `createIdGenerator`
- `createImageBlock`
- `createInMemoryRepository`
- `createParagraph`
- `createRangeSelection`
- `createSystemClock`
- `createTable`
- `createText`
- `createTransaction`
- `createVariable`
- `documentFontsCss`
- `ensureDocumentFonts`
- `equationCss`
- `exportDocument`
- `exportPdf`
- `findTextHits`
- `formatValue`
- `getAllIcons`
- `getCommand`
- `getDimensions`
- `getIconSvg`
- `getNodeTypePlugin`
- `getPlugin`
- `iconCss`
- `inspectVariables`
- `intentToOperation`
- `isAllowedMediaType`
- `isCollapsed`
- `isIdempotent`
- `isPluginNodeType`
- `latexToHtml`
- `latexToPlainText`
- `listCommands`
- `listPlugins`
- `makeToolbarNavigable`
- `mapSelectionThroughOps`
- `mountVanillaEditor`
- `normalizeDocument`
- `openColumnsMenu`
- `openMosaicPicker`
- `openSizePicker`
- `openTableMenu`
- `parseVariableSource`
- `placeOverlay`
- `previewPdf`
- `reconcileDom`
- `registerCommand`
- `registerFormatter`
- `registerNodeType`
- `registerPlugin`
- `renderBlocksToHtml`
- `renderDocumentToHtml`
- `renderTemplate`
- `replaceTextInDocument`
- `resolveDocumentFont`
- `safeResolve`
- `sanitizeSvg`
- `sniffImage`
- `themeCss`
- `themes`
- `tokenizeVariablesInText`
- `unregisterPlugin`
- `validateDocument`
- `validateLatex`
- `validatePluginCoverage`
- `wireToolbar`

## Entry points (package.json exports)
- `.`: {"types":"./dist/public-api/index.d.ts","default":"./dist/public-api/index.js"}
- `./core`: {"types":"./dist/core/model/index.d.ts","default":"./dist/core/model/index.js"}
- `./template`: {"types":"./dist/template/index.d.ts","default":"./dist/template/index.js"}
- `./export`: {"types":"./dist/export/index.d.ts","default":"./dist/export/index.js"}
- `./editor-web`: {"types":"./dist/editor-web/index.d.ts","default":"./dist/editor-web/index.js"}
- `./vanilla`: {"types":"./dist/adapters/vanilla.d.ts","default":"./dist/adapters/vanilla.js"}
- `./backend`: {"types":"./dist/adapters/backend/index.d.ts","default":"./dist/adapters/backend/index.js"}
- `./api-report`: {"types":"./dist/api-report/index.d.ts","default":"./dist/api-report/index.js"}
- `./themes/*`: "./themes/*"

## Zero runtime dependencies
FAIL

## Types
- Main types: `dist/public-api/index.d.ts`
- Declarations: `dist/public-api/index.d.ts`

## Changelog guidance
- Follow semver: breaking changes require major bump
- Document deprecations in CHANGELOG.md before removal
