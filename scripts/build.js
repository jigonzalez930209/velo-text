#!/usr/bin/env node
// Build interno — Fase 1.1.1: verify ESM entrypoints, no external deps, optional single-file bundle
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

console.log("[build] checking entrypoints...");
const entrypoints = [
  "src/public-api/index.js",
  "src/core/model/index.js",
  "src/template/index.js",
  "src/export/index.js",
  "src/editor-web/index.js",
  "src/api-report/index.js",
];
for (const ep of entrypoints) {
  const full = path.join(root, ep);
  if (!fs.existsSync(full)) console.warn(`[build] missing entrypoint (will be created): ${ep}`);
  else console.log(`[build] ok ${ep}`);
}

// verify runtime deps are limited to the allowlist (MathJax only)
import { execFileSync } from "node:child_process";
try {
  execFileSync(process.execPath, [path.join(root, "scripts/check-deps.js")], { stdio: "inherit" });
} catch {
  console.error("[build] ERROR: runtime dependencies outside the allowlist");
  process.exit(1);
}
console.log("[build] runtime deps verified");

// hash deterministic check
import crypto from "node:crypto";
function hashFile(p) {
  const buf = fs.readFileSync(p);
  return crypto.createHash("sha256").update(buf).digest("hex").slice(0, 12);
}
console.log("[build] build complete (no bundling yet - ESM direct)");
