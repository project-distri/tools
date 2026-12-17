/**
 * @module vite-plugins/swPrecache
 * Build-time Vite plugin generating a hashed asset precache list into `dist/sw.js`.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Recursively collects build output files to precache into `dist/sw.js`, excluding
 * source maps, `sw.js` itself, and large `models/` AI weights (cached lazily on demand).
 */
function collectPrecacheFiles(rootDir, currentDir = rootDir) {
  const out = [];
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const abs = path.join(currentDir, entry.name);
    const rel = path.relative(rootDir, abs).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      if (rel === "models") continue;
      out.push(...collectPrecacheFiles(rootDir, abs));
    } else if (entry.isFile()) {
      if (rel === "sw.js" || rel.endsWith(".map")) continue;
      out.push({ rel: `./${rel}`, size: fs.statSync(abs).size });
    }
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

/** Vite build plugin injecting hashed bundle assets & cache version hash into `dist/sw.js`. */
export function injectSwPrecacheManifest() {
  let outDir = "";
  return {
    name: "studio-sw-precache-manifest",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const swPath = path.join(outDir, "sw.js");
      if (!outDir || !fs.existsSync(swPath)) return;
      const files = collectPrecacheFiles(outDir);
      const urls = ["./", ...files.map((f) => f.rel)];
      const digest = crypto
        .createHash("sha256")
        .update(JSON.stringify(files))
        .digest("hex")
        .slice(0, 10);

      let sw = fs.readFileSync(swPath, "utf8");
      sw = sw.replace(/__BUILD_HASH__/g, digest);
      sw = sw.replace(
        /const SHELL_PRECACHE_URLS = \[[\s\S]*?\];/,
        `const SHELL_PRECACHE_URLS = ${JSON.stringify(urls, null, 2)};`
      );
      fs.writeFileSync(swPath, sw, "utf8");
    },
  };
}
