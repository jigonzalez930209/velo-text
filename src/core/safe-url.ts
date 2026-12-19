/**
 * Link targets a document may carry into any output (editor, PDF, DOCX, ODT).
 * Everything else — javascript:, data:, file:, relative paths — is dropped and
 * the link text is kept as plain text.
 */
export function isAllowedUri(url?: string): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim().toLowerCase();
  return trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("mailto:");
}
