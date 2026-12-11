import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set(['node_modules', '.git', '.github', 'dist', 'extra', 'scripts', 'shared']);

function humanizeSlug(slug) {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Discovers every valid tool directory in the repository and merges metadata
 * from `tools.manifest.json`, `<tool>/package.json` (`distridash` / `description`),
 * and sensible defaults so new contributor folders are picked up automatically.
 */
export function discoverTools() {
  const manifestPath = path.join(ROOT_DIR, 'tools.manifest.json');
  const manifestBySlug = new Map();
  const manifestOrder = [];

  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const list = Array.isArray(parsed?.tools) ? parsed.tools : [];
      for (const item of list) {
        if (item?.slug) {
          manifestBySlug.set(item.slug, item);
          manifestOrder.push(item.slug);
        }
      }
    } catch {
      // Fall back to filesystem discovery
    }
  }

  const entries = fs.readdirSync(ROOT_DIR, { withFileTypes: true });
  const discoveredBySlug = new Map();

  for (const entry of entries) {
    if (!entry.isDirectory() || IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) {
      continue;
    }

    const toolDir = path.join(ROOT_DIR, entry.name);
    const pkgPath = path.join(toolDir, 'package.json');
    if (!fs.existsSync(pkgPath)) {
      continue;
    }

    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (!pkg?.scripts?.build) {
        continue;
      }

      const manifestMeta = manifestBySlug.get(entry.name) || {};
      const pkgMeta = typeof pkg.distridash === 'object' && pkg.distridash ? pkg.distridash : {};
      const title = manifestMeta.title || pkgMeta.title || humanizeSlug(entry.name);
      const description =
        manifestMeta.description ||
        pkgMeta.description ||
        pkg.description ||
        `Free client-side ${title} utility by DistriDash.`;
      const tag = manifestMeta.tag || pkgMeta.tag || 'Tool';
      const ctaLabel = manifestMeta.ctaLabel || pkgMeta.ctaLabel || `Open ${title}`;

      discoveredBySlug.set(entry.name, {
        slug: entry.name,
        title,
        tag,
        description,
        ctaLabel,
        hasTest: Boolean(pkg?.scripts?.test),
        dir: toolDir,
      });
    } catch {
      // Ignore invalid package.json
    }
  }

  const ordered = [];
  for (const slug of manifestOrder) {
    const tool = discoveredBySlug.get(slug);
    if (tool) {
      ordered.push(tool);
      discoveredBySlug.delete(slug);
    }
  }

  const remaining = Array.from(discoveredBySlug.values()).sort((a, b) =>
    a.slug.localeCompare(b.slug)
  );
  return [...ordered, ...remaining];
}
