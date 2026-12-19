/**
 * Presentation shared by every exporter (PDF, DOCX, ODT) for the rich blocks,
 * so a document looks the same in all three formats.
 */
import type { CalloutVariant } from "../core/model/types.js";

/** Link targets allowed in exported documents (everything else becomes plain text). */
export function isAllowedUri(url?: string): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim().toLowerCase();
  return trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("mailto:");
}

export interface CalloutStyle {
  /** Label shown when the callout has no title. */
  label: string;
  /** Left bar / title colour (hex, no #). */
  accent: string;
  /** Background tint (hex, no #). */
  tint: string;
}

export const CALLOUT_STYLES: Record<CalloutVariant, CalloutStyle> = {
  info: { label: "Info", accent: "3B82F6", tint: "EFF6FF" },
  tip: { label: "Tip", accent: "10B981", tint: "ECFDF5" },
  warning: { label: "Warning", accent: "F59E0B", tint: "FFFBEB" },
  danger: { label: "Danger", accent: "F43F5E", tint: "FFF1F2" },
  note: { label: "Note", accent: "64748B", tint: "F8FAFC" },
};

export function calloutStyle(variant: unknown): CalloutStyle {
  return CALLOUT_STYLES[variant as CalloutVariant] ?? CALLOUT_STYLES.info;
}

/** Task list markers (U+2610 / U+2612: present in Liberation, DejaVu, Cambria, Segoe UI Symbol). */
export function taskMarker(checked: boolean): string {
  return checked ? "\u2612" : "\u2610";
}

/** Code block background and line-number colours (hex, no #). */
export const CODE_STYLE = { background: "F8FAFC", border: "E2E8F0", lineNumber: "94A3B8", fontFamily: "Liberation Mono" };
