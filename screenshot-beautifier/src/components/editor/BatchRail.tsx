/**
 * Left-Rail Batch Queue Studio Inspector
 *
 * Architectural Role:
 * Controls multi-screenshot batch processing (`StudioMode === "batch"`) inside DistriDash
 * Screenshot Beautifier. Users ingest multiple screenshots, toggle between shared (`"all"`)
 * and per-item (`"item"`) style editing scope, inspect/reset/promote item-level overrides,
 * and render the entire queue into a downloadable Fastlane-ready ZIP archive.
 *
 * Data Flow:
 * - Edits performed in any left-rail inspector while `mode === "batch"` flow through
 *   `store.updateScene` -> `applyBatchSceneEdit` according to `batchScope`.
 * - Selecting an item via `selectBatchItem` switches `scene` to `itemScene(batch, id)` for live preview.
 *
 * Primary Exports:
 * - `BatchRail`
 */
import { Check, CopyCheck, Download, Layers, RotateCcw, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import {
  addBatchItems,
  applyItemStyleToAll,
  exportBatchZip,
  removeBatchItem,
  resetItemOverrides,
} from "../../engine/batch/batch";
import { GROUP_LABELS, overrideGroups } from "../../engine/batch/style";
import { type ExportFormat, triggerBlobDownload } from "../../engine/export/export";
import { getEngineAssetResolver, ingestBlobAsset } from "../../state/assets";
import { useStudioStore } from "../../state/store";

/**
 * Left-rail inspector component for managing the batch screenshot queue and ZIP export options.
 */
export function BatchRail() {
  const batch = useStudioStore((s) => s.batch);
  const batchScope = useStudioStore((s) => s.batchScope);
  const setBatchScope = useStudioStore((s) => s.setBatchScope);
  const selectBatchItem = useStudioStore((s) => s.selectBatchItem);
  const updateBatch = useStudioStore((s) => s.updateBatch);
  const pushToast = useStudioStore((s) => s.pushToast);

  const filesRef = useRef<HTMLInputElement>(null);
  const [format, setFormat] = useState<ExportFormat>("png");
  const [scale, setScale] = useState<1 | 2 | 3>(2);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  /** Ingest one or more image files into the asset registry and append them to the batch queue. */
  const handleAddFiles = async (files: File[]) => {
    const loaded: { assetId: string; name: string }[] = [];
    for (const f of files) {
      const info = await ingestBlobAsset(f, f.name);
      loaded.push({ assetId: info.id, name: f.name });
    }
    updateBatch((prev) => addBatchItems(prev, loaded));
    useStudioStore.setState((s) => ({ assetsVersion: s.assetsVersion + 1 }));
    pushToast(`Added ${loaded.length} image(s) to batch queue`, "success");
  };

  /** Render every queued screen at the chosen `format` and `scale`, bundle into a ZIP, and download. */
  const handleExportZip = async () => {
    if (!batch.items.length || exportStatus) return;
    setExportStatus("Starting export…");
    try {
      const zip = await exportBatchZip(batch, getEngineAssetResolver(), {
        format,
        scale,
        onProgress: (d, total) => setExportStatus(`Exporting ${Math.min(total, d + 1)} / ${total}…`),
      });
      // `.slice()` guarantees a standard ArrayBuffer-backed view for Blob creation.
      const blob = new Blob([zip.slice()], { type: "application/zip" });
      triggerBlobDownload(blob, `distridash-batch-${batch.items.length}x-${format}.zip`);
      pushToast(`Exported ${batch.items.length} batch screens`, "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Batch ZIP export failed.", "danger");
    } finally {
      setExportStatus(null);
    }
  };

  const activeItem = batch.items.find((i) => i.id === batch.activeId) ?? batch.items[0];
  const activeOverrides = activeItem ? overrideGroups(activeItem.overrides) : [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase dark:text-zinc-400">
          <Layers className="h-3.5 w-3.5 text-indigo-500" />
          Batch Queue ({batch.items.length})
        </div>
        <button
          type="button"
          onClick={() => filesRef.current?.click()}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
        >
          <Upload className="h-3 w-3" />
          Add Images
        </button>
        <input
          ref={filesRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length) void handleAddFiles(list);
            e.target.value = "";
          }}
        />
      </div>

      {/* Style Edit Scope */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          Apply Style Changes To
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-200 bg-zinc-50 p-1 dark:border-zinc-800 dark:bg-zinc-900">
          <button
            type="button"
            onClick={() => setBatchScope("all")}
            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
              batchScope === "all"
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-50"
                : "text-zinc-600 dark:text-zinc-400"
            }`}
          >
            All Screens
          </button>
          <button
            type="button"
            onClick={() => setBatchScope("item")}
            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
              batchScope === "item"
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-50"
                : "text-zinc-600 dark:text-zinc-400"
            }`}
          >
            This Screen Only
          </button>
        </div>
      </div>

      {/* Active Item Override Chips */}
      {activeItem && activeOverrides.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="flex items-center justify-between text-[11px] font-semibold text-amber-800 dark:text-amber-300">
            <span>Custom overrides on this item</span>
            <button
              type="button"
              onClick={() => updateBatch((b) => applyItemStyleToAll(b, activeItem.id))}
              className="inline-flex items-center gap-1 underline hover:no-underline"
            >
              <CopyCheck className="h-3 w-3" />
              Apply to All
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {activeOverrides.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => updateBatch((b) => resetItemOverrides(b, activeItem.id, [g]))}
                title={`Reset ${GROUP_LABELS[g]} override back to shared`}
                className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[10px] font-medium text-amber-900 shadow-sm hover:bg-amber-100 dark:bg-zinc-800 dark:text-amber-200"
              >
                {GROUP_LABELS[g]}
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Queue List */}
      <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
        {batch.items.length === 0 ? (
          <button
            type="button"
            onClick={() => filesRef.current?.click()}
            className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-zinc-300 py-6 text-center text-xs text-zinc-500 hover:border-indigo-400 dark:border-zinc-700"
          >
            <Upload className="h-4 w-4 text-indigo-500" />
            <span>Drop or select screenshots to batch frame</span>
          </button>
        ) : (
          batch.items.map((item, idx) => {
            const active = item.id === batch.activeId;
            const ovCount = overrideGroups(item.overrides).length;
            return (
              <div
                key={item.id}
                className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 transition ${
                  active
                    ? "border-indigo-500 bg-indigo-50/50 dark:border-indigo-600 dark:bg-indigo-950/30"
                    : "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
                }`}
              >
                <button
                  type="button"
                  onClick={() => selectBatchItem(item.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-zinc-100 text-[10px] font-bold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    {active ? <Check className="h-3 w-3 text-indigo-500" /> : idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      {item.name}
                    </div>
                    {ovCount > 0 && (
                      <div className="text-[10px] text-amber-600 dark:text-amber-400">
                        {ovCount} override{ovCount > 1 ? "s" : ""}
                      </div>
                    )}
                  </div>
                </button>
                {batch.items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => updateBatch((b) => removeBatchItem(b, item.id))}
                    className="rounded-md p-1 text-zinc-400 hover:text-indigo-500"
                    title="Remove from queue"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Format + Export All */}
      {batch.items.length > 0 && (
        <div className="space-y-2 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
          <div className="flex items-center justify-between gap-2">
            <div className="grid flex-1 grid-cols-3 gap-1 rounded-lg bg-zinc-200/70 p-0.5 dark:bg-zinc-800">
              {(["png", "webp", "jpeg"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormat(f)}
                  className={`rounded-md py-1 text-[10px] font-semibold uppercase ${
                    format === f
                      ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-50"
                      : "text-zinc-500"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-200/70 p-0.5 dark:bg-zinc-800">
              {([1, 2, 3] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setScale(s)}
                  className={`rounded-md px-2 py-1 text-[10px] font-semibold ${
                    scale === s
                      ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-50"
                      : "text-zinc-500"
                  }`}
                >
                  {s}×
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={Boolean(exportStatus)}
            onClick={() => void handleExportZip()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            {exportStatus ?? `Export ${batch.items.length} Screens (.zip)`}
          </button>
        </div>
      )}
    </div>
  );
}
