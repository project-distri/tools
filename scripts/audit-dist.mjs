/**
 * Production Asset & Cloudflare 25 MiB Limits Audit Script (`scripts/audit-dist.mjs`).
 *
 * Verifies against unified `dist/`:
 * 1. Every file across all built tools is strictly < 25 MiB (26,214,400 bytes) Cloudflare cap.
 * 2. Every discovered tool in `tools/` is present in `dist/tools/manifest.json` & `wrangler.jsonc`.
 * 3. `screen-recorder-studio` ships required PWA assets (`manifest.webmanifest`, `sw.js`,
 *    local `selfie_segmentation.onnx`, initial entry bundle < 2 MB) cleanly offline.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discoverTools } from "./tool-discovery.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");
export const CLOUDFLARE_MAX_ASSET_BYTES = 25 * 1024 * 1024; // 26,214,400 bytes
export const INITIAL_SHELL_BUDGET_BYTES = 2 * 1024 * 1024; // 2 MiB max initial load JS+CSS+HTML

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push({ path: full, size: fs.statSync(full).size });
    }
  }
  return out;
}

export function runDistAudit() {
  if (!fs.existsSync(distDir)) {
    throw new Error(`Unified dist/ directory not found at ${distDir}. Run npm run build first.`);
  }

  const allFiles = walkFiles(distDir);
  const oversized = allFiles.filter((f) => f.size >= CLOUDFLARE_MAX_ASSET_BYTES);
  if (oversized.length > 0) {
    throw new Error(
      `Cloudflare 25 MiB asset limit exceeded by: ${oversized
        .map((f) => `${path.relative(rootDir, f.path)} (${(f.size / (1024 * 1024)).toFixed(2)} MiB)`)
        .join(", ")}`
    );
  }

  const tools = discoverTools();
  const manifestPath = path.join(distDir, "tools", "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const manifestSlugs = new Set(manifest.tools.map((t) => t.slug));
  for (const tool of tools) {
    if (!manifestSlugs.has(tool.slug)) {
      throw new Error(`Tool "${tool.slug}" missing from dist/tools/manifest.json`);
    }
  }

  const wranglerRaw = fs.readFileSync(path.join(rootDir, "wrangler.jsonc"), "utf8");
  for (const tool of tools) {
    if (!wranglerRaw.includes(`/tools/${tool.slug}*`)) {
      throw new Error(`Missing Cloudflare Worker route in wrangler.jsonc for /tools/${tool.slug}*`);
    }
  }

  // Screen Studio specific PWA, initial shell budget & offline asset audit
  const studioDist = path.join(distDir, "tools", "screen-recorder-studio");
  const requiredStudioFiles = [
    "index.html",
    "manifest.webmanifest",
    "sw.js",
    "models/selfie_segmentation.onnx",
  ];
  for (const rel of requiredStudioFiles) {
    const p = path.join(studioDist, rel);
    if (!fs.existsSync(p)) {
      throw new Error(`Missing required Screen Studio artifact: ${path.relative(rootDir, p)}`);
    }
  }

  // Verify initial HTML-referenced assets fit strictly within < 2 MB budget
  const studioIndexHtml = fs.readFileSync(path.join(studioDist, "index.html"), "utf8");
  const assetRefs = [...studioIndexHtml.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map(
    (m) => m[1]
  );
  let initialShellBytes = fs.statSync(path.join(studioDist, "index.html")).size;
  for (const relAsset of assetRefs) {
    const abs = path.join(studioDist, relAsset);
    if (fs.existsSync(abs)) {
      initialShellBytes += fs.statSync(abs).size;
    }
  }
  if (initialShellBytes >= INITIAL_SHELL_BUDGET_BYTES) {
    throw new Error(
      `Screen Studio initial shell (${(initialShellBytes / (1024 * 1024)).toFixed(2)} MiB) exceeds 2 MiB budget.`
    );
  }

  const maxAsset = allFiles.reduce((m, f) => (f.size > m.size ? f : m), allFiles[0]);
  return {
    toolCount: tools.length,
    totalDistFiles: allFiles.length,
    maxAssetPath: path.relative(rootDir, maxAsset.path),
    maxAssetBytes: maxAsset.size,
    studioInitialShellBytes: initialShellBytes,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const report = runDistAudit();
  console.log("Dist & Cloudflare 25 MiB Audit PASSED:", JSON.stringify(report, null, 2));
}
