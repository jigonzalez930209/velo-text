#!/usr/bin/env node
// Runtime dependency guard: only the allowlisted, exactly-pinned packages may ship.
// MathJax is the single runtime dependency (LaTeX typesetting for editor + exports).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

export const ALLOWED_RUNTIME_DEPS = new Set([
  "@mathjax/src",
  "@mathjax/mathjax-newcm-font",
  "@mathjax/mathjax-mhchem-font-extension",
]);

const deps = Object.entries(pkg.dependencies ?? {});
const errors = [];
for (const [name, range] of deps) {
  if (!ALLOWED_RUNTIME_DEPS.has(name)) errors.push(`not allowlisted: ${name}`);
  else if (!/^\d+\.\d+\.\d+$/.test(range)) errors.push(`must be pinned to an exact version: ${name}@${range}`);
}
const versions = new Set(deps.filter(([n]) => n.startsWith("@mathjax/")).map(([, v]) => v));
if (versions.size > 1) errors.push(`@mathjax/* packages must share one version: ${[...versions].join(", ")}`);

if (errors.length) {
  console.error(`FAIL: runtime dependencies\n  ${errors.join("\n  ")}`);
  process.exit(1);
}
console.log(`PASS: runtime dependencies allowlisted (${deps.map(([n, v]) => `${n}@${v}`).join(", ") || "none"})`);
