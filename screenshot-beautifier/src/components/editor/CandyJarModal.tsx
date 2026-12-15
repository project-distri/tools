/**
 * Candy Jar (`G`) — Live Thumbnail Style Browser Modal
 *
 * Architectural Role:
 * Full-gallery modal preset picker for DistriDash Screenshot Beautifier.
 * Renders every curated `StylePreset` dynamically onto the user's own active screenshot
 * (or Ghost fallback prior to import) inside the `OffscreenCanvas` `ThumbService` worker.
 *
 * Behavior & Preloading Invariants:
 * - Supports category filtering via `STYLE_FAMILIES`, keyword filtering across `name`,
 *   `description`, and `family`, and `Escape` or backdrop-click dismissal.
 * - Assigns descending `priority` weights to `StyleThumb` tiles so top-row looks render first.
 * - Triggers `preloadBackgroundAsset` / `preloadHardwareAssets` before or alongside `applyStyle`
 *   so wallpaper and photographic hardware mockup presets appear immediately on the main stage.
 *
 * Primary Exports:
 * - `CandyJarModal`
 */
import { useEffect, useState } from "react";
import { Check, Search, Sparkles, X } from "lucide-react";
import { STYLE_FAMILIES, STYLE_PRESETS } from "../../engine/presets/styles";
import { useStudioStore } from "../../state/store";
import { StyleThumb } from "../ui/StyleThumb";

/**
 * Modal gallery overlay opened via the `G` shortcut, Header gallery trigger, or Command Palette.
 */
export function CandyJarModal() {
  const open = useStudioStore((s) => s.galleryOpen);
  const setGalleryOpen = useStudioStore((s) => s.setGalleryOpen);
  const currentId = useStudioStore((s) => s.scene.meta.stylePresetId);
  const applyStyle = useStudioStore((s) => s.applyStyle);
  const preloadBackgroundAsset = useStudioStore((s) => s.preloadBackgroundAsset);
  const preloadHardwareAssets = useStudioStore((s) => s.preloadHardwareAssets);
  const pushToast = useStudioStore((s) => s.pushToast);

  const [family, setFamily] = useState("all");
  const [query, setQuery] = useState("");

  // Close on Escape while the modal is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setGalleryOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setGalleryOpen]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filtered = STYLE_PRESETS.filter((p) => {
    if (family !== "all" && p.family !== family) return false;
    if (q && !`${p.name} ${p.description} ${p.family}`.toLowerCase().includes(q)) return false;
    return true;
  });

  /**
   * Apply the chosen preset's `StylePatch`, eagerly preload any referenced builtin background
   * or photographic hardware mockup assets, show confirmation toast, and close the modal.
   */
  const handleSelect = (presetId: string) => {
    const preset = STYLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const fill = preset.patch.background?.fill;
    if (fill && fill.kind === "image") {
      void preloadBackgroundAsset(fill.assetId);
    }
    const frameId = preset.patch.card?.frame?.id;
    if (frameId && frameId.startsWith("hw:")) {
      void preloadHardwareAssets(frameId);
    }
    applyStyle(preset.patch, preset.id);
    pushToast(`Applied "${preset.name}" style`, "success");
    setGalleryOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(18, 13, 10, 0.56)", backdropFilter: "blur(8px)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Candy Jar Style Gallery"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setGalleryOpen(false);
      }}
    >
      <div
        className="w-full max-w-4xl max-h-[86vh] rounded-2xl flex flex-col overflow-hidden"
        style={{
          background: "var(--sc-surface)",
          border: "1px solid var(--sc-line-strong)",
          boxShadow: "var(--sc-shadow-float)",
        }}
      >
        {/* Header Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b"
          style={{ borderColor: "var(--sc-line)" }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="w-7 h-7 rounded-lg grid place-items-center text-white"
              style={{ background: "var(--sc-accent)" }}
            >
              <Sparkles size={15} />
            </div>
            <div>
              <h2 className="text-sm font-bold leading-tight" style={{ color: "var(--sc-ink)" }}>
                Candy Jar — Live Style Gallery
              </h2>
              <p className="text-[11px]" style={{ color: "var(--sc-ink-3)" }}>
                Every look is rendered live from your screenshot in an OffscreenCanvas worker
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: "var(--sc-ink-3)" }}
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search looks..."
                autoFocus
                className="pl-8 pr-3 py-1.5 rounded-lg text-xs outline-none w-48"
                style={{
                  background: "var(--sc-well)",
                  color: "var(--sc-ink)",
                  boxShadow: "var(--sc-shadow-well)",
                }}
              />
            </div>
            <button
              type="button"
              onClick={() => setGalleryOpen(false)}
              className="icon-btn sm"
              aria-label="Close Candy Jar"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Family Filter Bar */}
        <div
          className="flex items-center gap-1.5 px-5 py-2.5 overflow-x-auto border-b"
          style={{ borderColor: "var(--sc-line)", background: "var(--sc-bg)" }}
        >
          <button
            type="button"
            onClick={() => setFamily("all")}
            className="px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 transition-colors"
            style={{
              background: family === "all" ? "var(--sc-ink)" : "var(--sc-surface)",
              color: family === "all" ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
              boxShadow: family === "all" ? "none" : "var(--sc-shadow-raised)",
            }}
          >
            All ({STYLE_PRESETS.length})
          </button>
          {STYLE_FAMILIES.map((fam) => {
            const active = family === fam.id;
            return (
              <button
                key={fam.id}
                type="button"
                onClick={() => setFamily(fam.id)}
                className="px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 transition-colors"
                style={{
                  background: active ? "var(--sc-ink)" : "var(--sc-surface)",
                  color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                  boxShadow: active ? "none" : "var(--sc-shadow-raised)",
                }}
              >
                {fam.label}
              </button>
            );
          })}
        </div>

        {/* Thumb Grid */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
          {filtered.map((preset, idx) => {
            const active = currentId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelect(preset.id)}
                className="group text-left rounded-xl overflow-hidden transition-all hover:-translate-y-0.5 flex flex-col"
                style={{
                  background: "var(--sc-bg)",
                  border: active ? "2px solid var(--sc-accent)" : "1px solid var(--sc-line)",
                  boxShadow: active ? "0 0 0 3px var(--sc-accent-soft)" : "var(--sc-shadow-raised)",
                }}
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden">
                  <StyleThumb
                    styleKey={preset.id}
                    patch={preset.patch}
                    aspect={[4, 3]}
                    target={210}
                    priority={STYLE_PRESETS.length - idx}
                  />
                  {active && (
                    <span
                      className="absolute top-2 right-2 w-5 h-5 rounded-full grid place-items-center text-white"
                      style={{ background: "var(--sc-accent)" }}
                    >
                      <Check size={12} />
                    </span>
                  )}
                </div>
                <div className="px-2.5 py-2">
                  <div className="text-xs font-bold truncate" style={{ color: "var(--sc-ink)" }}>
                    {preset.name}
                  </div>
                  <div className="text-[10.5px] truncate mt-0.5" style={{ color: "var(--sc-ink-3)" }}>
                    {preset.description}
                  </div>
                </div>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="col-span-full py-12 text-center text-xs" style={{ color: "var(--sc-ink-3)" }}>
              No presets matched “{query}”. Try clearing the search box.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
