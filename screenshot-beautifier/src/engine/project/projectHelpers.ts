/**
 * Batch Asset Collector Helper for Project Serialization
 *
 * Role in DistriDash Screenshot Beautifier:
 * Extracts all unique image/video asset identifiers referenced anywhere inside a
 * {@link Batch} queue (primary item screenshots, multi-screen secondary slots, and shared
 * background image fills) without importing runtime ZIP/export dependencies.
 *
 * Architectural pipeline position:
 * Thin type-only bridge imported by `engine/project/project.ts` so project save bundles
 * remain decoupled from `engine/batch/batch.ts` runtime imports (`fflate` / export).
 *
 * Data flow & invariants:
 * - Deduplicates all discovered IDs via a `Set<string>` while ignoring null/empty IDs.
 * - Preserves `"builtin:"` IDs in the returned array so callers (such as
 *   `createProjectFile`) can filter built-in wallpapers/assets explicitly.
 *
 * Primary exports:
 * {@link Batch} (type re-export), {@link batchAssetIdsFrom}.
 */
import type { Batch } from "../batch/batch";

export type { Batch };

/**
 * Collect all unique asset IDs referenced by a {@link Batch} document across its items,
 * multi-screen slots, and shared image backdrop fill.
 *
 * @param batch Batch queue whose referenced assets should be inventoried.
 * @returns Deduplicated list of non-empty asset IDs.
 */
export function batchAssetIdsFrom(batch: Batch): string[] {
  const ids = new Set<string>();
  for (const item of batch.items) {
    if (item.content.assetId) ids.add(item.content.assetId);
    for (const s of item.slots ?? []) {
      if (s.assetId) ids.add(s.assetId);
    }
  }
  if (batch.shared.background.fill.kind === "image" && batch.shared.background.fill.assetId) {
    ids.add(batch.shared.background.fill.assetId);
  }
  return [...ids];
}
