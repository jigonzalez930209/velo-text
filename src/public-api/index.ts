/**
 * Public API — Phase 12.1
 * Minimal exported surface
 */
export { render, toPdf, toDocx, toOdt, inspectTemplate, MissingDataError } from "../render/index.js";
export { markdownToDocument, MarkdownError } from "../markdown/index.js";
export {
  createDocument,
  createIdGenerator,
  createSystemClock,
  createParagraph,
  createHeading,
  createText,
  createVariable,
  createImageBlock,
  createTable,
  createEquation,
  createEquationBlock,
  createColumns,
} from "../core/model/factories.js";
export { validateDocument, assertValid } from "../core/schema/validator.js";
export { canonicalStringify, canonicalBytes, contentHashHex } from "../core/schema/canonical.js";
export { normalizeDocument, isIdempotent } from "../core/normalize/normalize.js";
export { createTransaction } from "../core/operations/operations.js";
export { createCollapsedSelection, createRangeSelection, isCollapsed, mapSelectionThroughOps } from "../core/selection/selection.js";
export { History } from "../core/history/history.js";
export { parseVariableSource, tokenizeVariablesInText } from "../template/parser/parser.js";
export { safeResolve, formatValue, renderTemplate, inspectVariables } from "../template/resolver/resolver.js";
export { XmlWriter } from "../export/xml/writer.js";
export { crc32 } from "../export/zip/crc32.js";
export { ZipWriter } from "../export/zip/zipWriter.js";
export { PdfWriter } from "../export/pdf/writer.js";
export { OdtWriter } from "../export/odt/writer.js";
export { DocxWriter } from "../export/docx/writer.js";
export { exportPdf, previewPdf, PDF_FILL_OPTIONS } from "../export/pdf/export-pdf.js";
export { collectPdfDiagnostics } from "../export/pdf/diagnostics.js";
export { exportDocument } from "../export/index.js";
export { sniffImage, isAllowedMediaType } from "../assets/sniff/index.js";
export { getDimensions } from "../assets/dimensions/index.js";
export { sanitizeSvg } from "../assets/svg/index.js";
export { getIconSvg, getAllIcons, iconCss } from "../assets/icons/index.js";
export { validateLatex, latexToHtml, latexToMathml, latexToPlainText, equationCss, MAX_LATEX_LENGTH } from "../core/equation/index.js";
export { renderLatex, checkLatex, MATH_PACKAGES, type MathRender } from "../core/math/engine.js";
export { latexToOmml } from "../export/docx/omml.js";
export { tokenizeCode, tokenizeLine, highlightCodeToHtml, THEME_COLORS } from "../core/code-highlight/index.js";
export { themes, themeCss, allThemesCss } from "../theme/index.js";
export { renderDocumentToHtml, renderBlocksToHtml, reconcileDom } from "../editor-web/view/index.js";
export { createEditor, openSizePicker, openMosaicPicker, clampTableSize, placeOverlay } from "../editor-web/controller/index.js";
export { mountVanillaEditor } from "../adapters/vanilla.js";
export { DOCUMENT_FONTS, resolveDocumentFont } from "../fonts/catalog.js";
export { documentFontsCss, ensureDocumentFonts, loadDocumentFonts, documentFontsLoaded } from "../fonts/index.js";
export { loadMathEngine, onMathEngineReady, onMathEngineChange, loadExtendedMathFonts } from "../core/math/registry.js";
export { loadExportAssets } from "../export/assets.js";
export { createInMemoryRepository } from "../adapters/postgres-contract/index.js";
export { collectOutline } from "../editor-web/ux/outline.js";
export { findTextHits, replaceTextInDocument } from "../editor-web/ux/find-text.js";
export { COLUMN_PRESETS } from "../editor-web/controller/column-presets.js";
export { registerCommand, getCommand, listCommands } from "../editor-web/toolbar/index.js";
export { makeToolbarNavigable } from "../editor-web/accessibility/index.js";
export { wireToolbar, openTableMenu, openColumnsMenu } from "../editor-web/toolbar/wire-playground.js";
export { intentToOperation } from "../editor-web/input/index.js";
export {
  registerPlugin,
  unregisterPlugin,
  getPlugin,
  listPlugins,
  getNodeTypePlugin,
  isPluginNodeType,
  validatePluginCoverage,
  registerNodeType,
  registerFormatter,
} from "../core/plugin/index.js";

export type { RenderFormat, RenderFileOptions, RenderedFile, ImageMap, TemplateInfo, TemplateField } from "../render/index.js";
export type { MarkdownOptions, PageOptions } from "../markdown/index.js";
export type { ThemeName, ThemeTokens } from "../theme/index.js";
export type { ExportFormat, ExportRequest, ExportResult } from "../export/index.js";
export type { ExportPdfResult, PdfDiag } from "../export/pdf/export-pdf.js";
export type { IconName, IconOptions } from "../assets/icons/index.js";
export type { PluginDef } from "../core/plugin/index.js";
export type { Editor, EditorOptions } from "../editor-web/controller/types.js";
export type { SupportedCodeLanguage, CodeBlockNode, CodeBlock, CalloutVariant, CalloutBlockNode, CalloutBlock, ListItemNode, ListItem, ConditionalBlockNode, ConditionalBlock } from "../core/model/block.js";
export type { CodeToken, TokenKind } from "../core/code-highlight/index.js";
export { evaluateExpression } from "../template/evaluator/index.js";
