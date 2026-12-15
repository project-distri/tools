/**
 * Batch Queue Document, Style Scope Propagation & Fastlane ZIP Exporter
 * Ported cleanly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import type { AssetResolver } from "../assets/types";
import { zipFiles } from "../appstore/pack";
import { type ExportFormat, exportSceneBlob } from "../export/export";
import type {
  Annotation,
  CaptionSpec,
  ImageContent,
  LayoutSpec,
  Scene,
  ScreenSlot,
} from "../scene/types";
import {
  type OverrideGroup,
  type StyleOverrides,
  applyStyleOverrides,
  diffStyle,
  dropOverrideGroups,
} from "./style";

export const BATCH_VERSION = 1;
export const BATCH_MAX = 60;

export interface BatchItem {
  id: string;
  name: string;
  content: ImageContent;
  annotations: Annotation[];
  caption?: CaptionSpec;
  layout?: LayoutSpec;
  slots?: ScreenSlot[];
  overrides?: StyleOverrides;
}

export interface Batch {
  kind: "batch";
  version: typeof BATCH_VERSION;
  shared: Scene;
  items: BatchItem[];
  activeId: string;
}

export type EditScope = "all" | "item";

let batchSeq = 0;
export function newBatchItemId(): string {
  batchSeq += 1;
  return `bi_${Date.now().toString(36)}_${batchSeq.toString(36)}`;
}

export function createBatch(shared: Scene, items: readonly BatchItem[]): Batch {
  const safeShared: Scene = {
    ...shared,
    content: { kind: "image", assetId: null },
    annotations: [],
  };
  return {
    kind: "batch",
    version: BATCH_VERSION,
    shared: safeShared,
    items: items.slice(0, BATCH_MAX),
    activeId: items[0]?.id ?? "",
  };
}

export function activeBatchItem(batch: Batch): BatchItem | undefined {
  return batch.items.find((it) => it.id === batch.activeId) ?? batch.items[0];
}

export function itemScene(batch: Batch, itemId = batch.activeId): Scene {
  const item = batch.items.find((it) => it.id === itemId) ?? batch.items[0];
  if (!item) return batch.shared;
  const styled = applyStyleOverrides(batch.shared, item.overrides);
  const out: Scene = {
    ...styled,
    content: item.content,
    annotations: item.annotations,
    meta: { ...styled.meta, name: item.name || styled.meta.name },
  };
  if (item.caption !== undefined) out.caption = item.caption;
  else delete out.caption;
  if (item.layout !== undefined) out.layout = item.layout;
  else delete out.layout;
  if (item.slots !== undefined) out.slots = item.slots;
  else delete out.slots;
  return out;
}

export function addBatchItems(
  batch: Batch,
  entries: readonly { assetId: string; name: string }[],
): Batch {
  const remaining = Math.max(0, BATCH_MAX - batch.items.length);
  const additions: BatchItem[] = entries.slice(0, remaining).map((e) => ({
    id: newBatchItemId(),
    name: e.name,
    content: { kind: "image", assetId: e.assetId },
    annotations: [],
  }));
  if (!additions.length) return batch;
  return {
    ...batch,
    items: [...batch.items, ...additions],
    activeId: batch.activeId || additions[0]!.id,
  };
}

export function removeBatchItem(batch: Batch, itemId: string): Batch {
  const nextItems = batch.items.filter((it) => it.id !== itemId);
  const nextActive =
    batch.activeId === itemId ? (nextItems[0]?.id ?? "") : batch.activeId;
  return { ...batch, items: nextItems, activeId: nextActive };
}

/**
 * Route an interactive scene edit cleanly into `batch`:
 * - Per-image fields (`content`, `annotations`, `caption`, `layout`, `slots`) always save to `item`.
 * - Style fields write to `batch.shared` when `scope === "all"`, or sparse `item.overrides` when `"item"`.
 */
export function applyBatchSceneEdit(
  batch: Batch,
  prevActiveScene: Scene,
  nextActiveScene: Scene,
  scope: EditScope,
): Batch {
  const item = activeBatchItem(batch);
  if (!item) return batch;

  const updatedItemBase: BatchItem = {
    ...item,
    content: nextActiveScene.content.kind === "image" ? nextActiveScene.content : item.content,
    annotations: nextActiveScene.annotations,
    ...(nextActiveScene.caption !== undefined ? { caption: nextActiveScene.caption } : {}),
    ...(nextActiveScene.layout !== undefined ? { layout: nextActiveScene.layout } : {}),
    ...(nextActiveScene.slots !== undefined ? { slots: nextActiveScene.slots } : {}),
  };
  if (nextActiveScene.caption === undefined) delete updatedItemBase.caption;
  if (nextActiveScene.layout === undefined) delete updatedItemBase.layout;
  if (nextActiveScene.slots === undefined) delete updatedItemBase.slots;

  const styleChanged =
    prevActiveScene.canvas !== nextActiveScene.canvas ||
    prevActiveScene.background !== nextActiveScene.background ||
    prevActiveScene.card !== nextActiveScene.card ||
    prevActiveScene.animation !== nextActiveScene.animation ||
    prevActiveScene.overlays !== nextActiveScene.overlays;

  if (!styleChanged) {
    return {
      ...batch,
      items: batch.items.map((it) => (it.id === item.id ? updatedItemBase : it)),
    };
  }

  if (scope === "item") {
    const sparse = diffStyle(batch.shared, nextActiveScene);
    const nextItem: BatchItem = { ...updatedItemBase };
    if (Object.keys(sparse).length > 0) nextItem.overrides = sparse;
    else delete nextItem.overrides;
    return {
      ...batch,
      items: batch.items.map((it) => (it.id === item.id ? nextItem : it)),
    };
  }

  // Scope === "all": update shared base AND strip any conflicting item overrides
  const nextShared: Scene = {
    ...batch.shared,
    canvas: nextActiveScene.canvas,
    background: nextActiveScene.background,
    card: nextActiveScene.card,
    overlays: nextActiveScene.overlays,
    meta: { ...batch.shared.meta, stylePresetId: nextActiveScene.meta.stylePresetId },
  };
  if (nextActiveScene.animation !== undefined) nextShared.animation = nextActiveScene.animation;
  else delete nextShared.animation;

  const nextItems = batch.items.map((it) => {
    const base = it.id === item.id ? updatedItemBase : it;
    if (!base.overrides) return base;
    const pruned = diffStyle(nextShared, applyStyleOverrides(nextShared, base.overrides));
    const res: BatchItem = { ...base };
    if (Object.keys(pruned).length > 0) res.overrides = pruned;
    else delete res.overrides;
    return res;
  });

  return { ...batch, shared: nextShared, items: nextItems };
}

export function resetItemOverrides(
  batch: Batch,
  itemId: string,
  groups?: readonly OverrideGroup[],
): Batch {
  return {
    ...batch,
    items: batch.items.map((it) => {
      if (it.id !== itemId || !it.overrides) return it;
      const nextOv = groups ? dropOverrideGroups(it.overrides, groups) : undefined;
      const copy: BatchItem = { ...it };
      if (nextOv) copy.overrides = nextOv;
      else delete copy.overrides;
      return copy;
    }),
  };
}

export function applyItemStyleToAll(batch: Batch, itemId: string): Batch {
  const effective = itemScene(batch, itemId);
  const nextShared: Scene = {
    ...batch.shared,
    canvas: effective.canvas,
    background: effective.background,
    card: effective.card,
    overlays: effective.overlays,
  };
  if (effective.animation !== undefined) nextShared.animation = effective.animation;
  else delete nextShared.animation;

  return {
    ...batch,
    shared: nextShared,
    items: batch.items.map((it) => {
      const clean = { ...it };
      delete clean.overrides;
      return clean;
    }),
  };
}

export function uniqueBatchFilenames(
  items: readonly BatchItem[],
  ext: string,
): string[] {
  const counts = new Map<string, number>();
  return items.map((item, idx) => {
    const raw = (item.name || `screen-${idx + 1}`).replace(/\.[^.]+$/, "").replace(/[^a-z0-9-_]+/gi, "-");
    const stem = raw || `screen-${idx + 1}`;
    const seen = (counts.get(stem) ?? 0) + 1;
    counts.set(stem, seen);
    return seen === 1 ? `${stem}.${ext}` : `${stem}-${seen}.${ext}`;
  });
}

export async function exportBatchZip(
  batch: Batch,
  assets: AssetResolver,
  options: {
    format: ExportFormat;
    scale: 1 | 2 | 3;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<Uint8Array> {
  const names = uniqueBatchFilenames(batch.items, options.format);
  const files: { name: string; data: Uint8Array }[] = [];
  for (let i = 0; i < batch.items.length; i++) {
    options.onProgress?.(i, batch.items.length);
    const sc = itemScene(batch, batch.items[i]!.id);
    const { blob } = await exportSceneBlob(sc, assets, {
      format: options.format,
      scale: options.scale,
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    files.push({ name: names[i]!, data: bytes });
  }
  options.onProgress?.(batch.items.length, batch.items.length);
  return zipFiles(files);
}
