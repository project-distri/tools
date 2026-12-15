/**
 * Asset collector helper for Batch serialization (keeps project.ts free of heavy ZIP imports).
 */
import type { Batch } from "../batch/batch";

export type { Batch };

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
