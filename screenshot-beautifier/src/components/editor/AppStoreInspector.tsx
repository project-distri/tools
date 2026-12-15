/**
 * Left-Rail App Store / Play Store Panorama Set Inspector
 *
 * Architectural Role:
 * Provides configuration, slide selection, copy editing, screenshot cropping/upload,
 * and 24-bit opaque RGB PNG ZIP archive export for multi-slide App Store and Play Store
 * panorama sets (`StudioMode === "appstore"`).
 *
 * Workflow & Invariants:
 * - Supports between `SET_MIN_SLIDES` and `SET_MAX_SLIDES` slides (3–10) rendered side-by-side
 *   in `AppStoreBoard` (`src/components/editor/Board.tsx`).
 * - Synchronizes `styleId` presets across both the template `Scene` (`applyStyle`) and text color palette.
 * - Flags headlines exceeding 3 wrapped lines (`headlineLineCount`) so marketing copy fits Store bounds.
 * - `exportAppStoreZip` flattens transparency into 24-bit RGB PNGs to satisfy App Store Connect requirements.
 *
 * Primary Exports:
 * - `AppStoreInspector`
 */
import { Crop, Download, ImagePlus, Plus, Smartphone, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import {
  APPSTORE_SIZE_PRESETS,
  SET_MAX_SLIDES,
  SET_MIN_SLIDES,
  SET_STYLE_PRESETS,
  deviceCrop,
  exportAppStoreZip,
  headlineLineCount,
} from "../../engine/appstore/set";
import { triggerBlobDownload } from "../../engine/export/export";
import { getEngineAssetResolver, ingestBlobAsset } from "../../state/assets";
import { useStudioStore } from "../../state/store";
import { CandySlider } from "../ui/Controls";

/**
 * Left-rail inspector panel active when `mode === "appstore"`.
 * Manages target Store dimensions, panorama flow, slide strip, headline/subhead text,
 * per-slide screenshot ingestion/cropping, and ZIP export.
 */
export function AppStoreInspector() {
  const appStore = useStudioStore((s) => s.appStore);
  const scene = useStudioStore((s) => s.scene);
  const assetsVersion = useStudioStore((s) => s.assetsVersion);
  const updateAppStore = useStudioStore((s) => s.updateAppStore);
  const applyStyle = useStudioStore((s) => s.applyStyle);
  const pushToast = useStudioStore((s) => s.pushToast);

  const slideInputRef = useRef<HTMLInputElement>(null);
  const targetIdxRef = useRef(0);
  const [exportProgress, setExportProgress] = useState<string | null>(null);

  const activeSlide = appStore.slides[appStore.activeIndex] ?? appStore.slides[0]!;
  const assets = getEngineAssetResolver();
  // Subscribe to `assetsVersion` so newly hydrated slide assets re-resolve synchronously.
  void assetsVersion;
  const activeAsset = activeSlide.assetId ? assets.get(activeSlide.assetId) : undefined;
  const lines = headlineLineCount(appStore, activeSlide);

  /** Ingest an uploaded screenshot and bind it to slide index `idx`. */
  const handleUploadSlide = async (idx: number, file: File) => {
    const loaded = await ingestBlobAsset(file, file.name);
    updateAppStore((prev) => ({
      ...prev,
      activeIndex: idx,
      slides: prev.slides.map((sl, i) => (i === idx ? { ...sl, assetId: loaded.id } : sl)),
    }));
    useStudioStore.setState((s) => ({ assetsVersion: s.assetsVersion + 1 }));
    pushToast(`Loaded screen for slide ${idx + 1}`, "success");
  };

  /** Render all slides into 24-bit opaque RGB PNGs, package into a ZIP, and trigger browser download. */
  const handleExportZip = async () => {
    if (exportProgress) return;
    setExportProgress("Preparing slides…");
    try {
      const zip = await exportAppStoreZip(appStore, scene, getEngineAssetResolver(), (d, total) => {
        setExportProgress(`Rendering ${Math.min(total, d + 1)} / ${total}…`);
      });
      // `.slice()` copies into a standalone ArrayBuffer-backed Uint8Array accepted by `new Blob()`.
      const blob = new Blob([zip.slice()], { type: "application/zip" });
      triggerBlobDownload(blob, `appstore-${appStore.sizePresetId}-${appStore.slides.length}slides.zip`);
      pushToast(`Exported ${appStore.slides.length} App Store 24-bit RGB PNGs`, "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Failed to build App Store ZIP.", "danger");
    } finally {
      setExportProgress(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase dark:text-zinc-400">
          <Smartphone className="h-3.5 w-3.5 text-indigo-500" />
          Store Panorama Set
        </div>
        <span className="text-[10px] font-medium text-zinc-400">
          24-bit RGB PNG
        </span>
      </div>

      {/* Store Dimensions & Panoramic Options */}
      <div className="space-y-2 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
        <label className="block space-y-1">
          <span className="text-[10px] font-medium text-zinc-500">Store Target Size</span>
          <select
            value={appStore.sizePresetId}
            onChange={(e) => updateAppStore((prev) => ({ ...prev, sizePresetId: e.target.value }))}
            className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          >
            {APPSTORE_SIZE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.hint})
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-3 gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => updateAppStore((prev) => ({ ...prev, flow: !prev.flow }))}
            className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
              appStore.flow
                ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                : "border-zinc-200 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400"
            }`}
          >
            Panorama {appStore.flow ? "On" : "Off"}
          </button>

          <button
            type="button"
            onClick={() =>
              updateAppStore((prev) => ({
                ...prev,
                device: prev.device === "fit" ? "bleed" : "fit",
              }))
            }
            className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
          >
            Device: {appStore.device === "fit" ? "Fit" : "Bleed"}
          </button>

          <button
            type="button"
            onClick={() => updateAppStore((prev) => ({ ...prev, landscape: !prev.landscape }))}
            className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
          >
            {appStore.landscape ? "Landscape" : "Portrait"}
          </button>
        </div>
      </div>

      {/* Synchronized Theme Presets */}
      <div className="grid grid-cols-4 gap-1.5">
        {SET_STYLE_PRESETS.map((st) => (
          <button
            key={st.id}
            type="button"
            onClick={() => {
              applyStyle(st.patch, st.id);
              updateAppStore((prev) => ({
                ...prev,
                styleId: st.id,
                text: { ...prev.text, color: st.text.color, subColor: st.text.subColor },
              }));
            }}
            className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 text-[10px] font-medium transition ${
              appStore.styleId === st.id
                ? "border-indigo-500 ring-1 ring-indigo-500/30"
                : "border-zinc-200 hover:border-indigo-300 dark:border-zinc-800"
            }`}
          >
            <span className="h-5 w-full rounded" style={{ background: st.swatch }} />
            <span className="truncate">{st.name.split(" ")[0]}</span>
          </button>
        ))}
      </div>

      {/* Slide Strip Picker */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            Slides ({appStore.slides.length}/{SET_MAX_SLIDES})
          </span>
          {appStore.slides.length < SET_MAX_SLIDES && (
            <button
              type="button"
              onClick={() =>
                updateAppStore((prev) => ({
                  ...prev,
                  activeIndex: prev.slides.length,
                  slides: [
                    ...prev.slides,
                    {
                      id: `s_${Date.now().toString(36)}`,
                      headline: `Feature highlight #${prev.slides.length + 1}`,
                      subhead: "Built for speed and high conversion",
                      assetId: null,
                    },
                  ],
                }))
              }
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
            >
              <Plus className="h-3 w-3" />
              Add Slide
            </button>
          )}
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {appStore.slides.map((sl, i) => (
            <button
              key={sl.id}
              type="button"
              onClick={() => updateAppStore((prev) => ({ ...prev, activeIndex: i }))}
              className={`flex flex-col items-center justify-center rounded-lg border py-1.5 text-xs font-semibold transition ${
                appStore.activeIndex === i
                  ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
                  : "border-zinc-200 bg-white text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              }`}
            >
              <span>#{i + 1}</span>
              <span className={`text-[9px] ${sl.assetId ? "text-emerald-600" : "text-zinc-400"}`}>
                {sl.assetId ? "Ready" : "Empty"}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Active Slide Copy & Image */}
      <input
        ref={slideInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadSlide(targetIdxRef.current, f);
          e.target.value = "";
        }}
      />

      <div className="space-y-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            Slide {appStore.activeIndex + 1}
          </span>
          <div className="flex items-center gap-1">
            {activeAsset && (
              <button
                type="button"
                title="Auto-crop screenshot to phone proportions"
                onClick={() =>
                  updateAppStore((prev) => ({
                    ...prev,
                    slides: prev.slides.map((sl, i) =>
                      i === appStore.activeIndex
                        ? { ...sl, crop: deviceCrop(prev, activeAsset) }
                        : sl,
                    ),
                  }))
                }
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
              >
                <Crop className="h-3 w-3" />
                Fit Ratio
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                targetIdxRef.current = appStore.activeIndex;
                slideInputRef.current?.click();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
            >
              <ImagePlus className="h-3 w-3" />
              {activeAsset ? "Swap Screen" : "Add Screen"}
            </button>
            {appStore.slides.length > SET_MIN_SLIDES && (
              <button
                type="button"
                title="Remove slide"
                onClick={() =>
                  updateAppStore((prev) => {
                    const slides = prev.slides.filter((_, i) => i !== prev.activeIndex);
                    return {
                      ...prev,
                      slides,
                      activeIndex: Math.min(prev.activeIndex, slides.length - 1),
                    };
                  })
                }
                className="rounded-lg p-1 text-zinc-400 hover:text-indigo-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-[10px] text-zinc-500">
            <span>Headline</span>
            {lines > 3 && <span className="text-amber-600">{lines} lines (keep ≤ 3)</span>}
          </div>
          <input
            type="text"
            value={activeSlide.headline}
            onChange={(e) =>
              updateAppStore((prev) => ({
                ...prev,
                slides: prev.slides.map((sl, i) =>
                  i === prev.activeIndex ? { ...sl, headline: e.target.value } : sl,
                ),
              }))
            }
            className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[10px] text-zinc-500">Subhead</span>
          <input
            type="text"
            value={activeSlide.subhead}
            onChange={(e) =>
              updateAppStore((prev) => ({
                ...prev,
                slides: prev.slides.map((sl, i) =>
                  i === prev.activeIndex ? { ...sl, subhead: e.target.value } : sl,
                ),
              }))
            }
            className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </label>

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={() =>
              updateAppStore((prev) => ({
                ...prev,
                text: {
                  ...prev.text,
                  position: prev.text.position === "top" ? "bottom" : "top",
                },
              }))
            }
            className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
          >
            Text: {appStore.text.position === "top" ? "Top" : "Bottom"}
          </button>
          <button
            type="button"
            onClick={() =>
              updateAppStore((prev) => ({
                ...prev,
                text: {
                  ...prev.text,
                  align: prev.text.align === "center" ? "left" : "center",
                },
              }))
            }
            className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
          >
            Align: {appStore.text.align === "center" ? "Center" : "Left"}
          </button>
        </div>

        <CandySlider
          label="Text Scale"
          value={appStore.text.size}
          min={0.7}
          max={1.35}
          step={0.05}
          unit="×"
          onChange={(v) =>
            updateAppStore((prev) => ({ ...prev, text: { ...prev.text, size: v } }))
          }
        />
      </div>

      <button
        type="button"
        disabled={Boolean(exportProgress)}
        onClick={() => void handleExportZip()}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
      >
        <Download className="h-3.5 w-3.5" />
        {exportProgress ?? `Export All ${appStore.slides.length} Slides (.zip)`}
      </button>
    </div>
  );
}
