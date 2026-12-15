/**
 * Left Control Rail (Primary Editing Controls on the Left Side)
 * Directly inspired by Screenshot-Studio's LeftEditPanel & SidebarLeft layout,
 * styled with ShotCandy's Confectionery Light & Cocoa Dark tactile trays.
 */
import { ExternalLink, ImagePlus, Layers, Palette, SlidersHorizontal, Sparkles } from "lucide-react";
import type { BackgroundFill, LeftRailTab, ShadowPresetId } from "../../engine/scene/types";
import { useStudioStore } from "../../state/store";
import { openFilesPicker } from "./EmptyState";
import { CandySlider, SectionTray, Segmented } from "../ui/Controls";

const TAB_OPTIONS: { id: LeftRailTab; label: string; icon: React.ReactNode }[] = [
  { id: "design", label: "Design", icon: <Sparkles size={12} /> },
  { id: "frame3d", label: "Frame & 3D", icon: <Layers size={12} /> },
  { id: "background", label: "BG", icon: <Palette size={12} /> },
  { id: "enhance", label: "Adjust", icon: <SlidersHorizontal size={12} /> },
];

const QUICK_BG_SWATCHES: { id: string; label: string; fill: BackgroundFill; css: string }[] = [
  {
    id: "sherbet",
    label: "Sherbet Glow",
    fill: {
      kind: "linear",
      angle: 135,
      stops: [
        { offset: 0, color: "#ffb38a" },
        { offset: 1, color: "#ff6f91" },
      ],
    },
    css: "linear-gradient(135deg, #ffb38a, #ff6f91)",
  },
  {
    id: "seaglass",
    label: "Sea Glass",
    fill: {
      kind: "linear",
      angle: 140,
      stops: [
        { offset: 0, color: "#a6ebcf" },
        { offset: 1, color: "#4f8bff" },
      ],
    },
    css: "linear-gradient(140deg, #a6ebcf, #4f8bff)",
  },
  {
    id: "midnight",
    label: "Cocoa Midnight",
    fill: {
      kind: "linear",
      angle: 155,
      stops: [
        { offset: 0, color: "#261d19" },
        { offset: 1, color: "#0f172a" },
      ],
    },
    css: "linear-gradient(155deg, #261d19, #0f172a)",
  },
  {
    id: "grape",
    label: "Grape Dusk",
    fill: {
      kind: "linear",
      angle: 135,
      stops: [
        { offset: 0, color: "#8b6cff" },
        { offset: 1, color: "#d42a5f" },
      ],
    },
    css: "linear-gradient(135deg, #8b6cff, #d42a5f)",
  },
  {
    id: "cloud",
    label: "Warm Cream",
    fill: { kind: "solid", color: "#fbf5ec" },
    css: "#fbf5ec",
  },
  {
    id: "slate",
    label: "Obsidian Slate",
    fill: { kind: "solid", color: "#14161a" },
    css: "#14161a",
  },
];

const FRAME_OPTIONS: { id: string; label: string }[] = [
  { id: "none", label: "None" },
  { id: "macos", label: "macOS" },
  { id: "browser", label: "Browser" },
  { id: "phone", label: "Phone" },
  { id: "tablet", label: "Tablet" },
  { id: "laptop", label: "Laptop" },
  { id: "canvas", label: "Design" },
];

const SHADOW_PRESETS: { id: ShadowPresetId; label: string }[] = [
  { id: "none", label: "None" },
  { id: "hug", label: "Hug" },
  { id: "soft", label: "Soft" },
  { id: "float", label: "Float" },
  { id: "dramatic", label: "Dramatic" },
];

export function LeftRailContent() {
  const leftTab = useStudioStore((s) => s.leftTab);
  const setLeftTab = useStudioStore((s) => s.setLeftTab);
  const scene = useStudioStore((s) => s.scene);
  const setSceneField = useStudioStore((s) => s.setSceneField);
  const importFiles = useStudioStore((s) => s.importFiles);

  const hasImage = scene.content.kind === "image" && Boolean(scene.content.assetId);

  return (
    <>
      {/* Top Tab Switcher inside Left Rail */}
      <div className="left-rail-tabs">
        <Segmented
          options={TAB_OPTIONS}
          value={leftTab}
          onChange={setLeftTab}
          ariaLabel="Studio inspector tabs"
        />
      </div>

      {/* Scrollable Inspector Controls */}
      <div className="left-rail-scroll">
        <div key={leftTab} className="left-rail-pane">
          {leftTab === "design" && (
            <>
              <SectionTray
                title="Screenshot Source"
                right={
                  <button
                    type="button"
                    className="text-xs font-semibold inline-flex items-center gap-1"
                    style={{ color: "var(--sc-accent-text)" }}
                    onClick={() => openFilesPicker((files) => void importFiles(files))}
                  >
                    <ImagePlus size={13} />
                    {hasImage ? "Replace" : "Upload"}
                  </button>
                }
              >
                <p className="text-xs" style={{ color: "var(--sc-ink-2)" }}>
                  {hasImage
                    ? `Active: ${scene.meta.name}`
                    : "Drop, paste (⌘/Ctrl+V), or click Upload to load any screenshot."}
                </p>
              </SectionTray>

              <SectionTray title="Canvas & Card Layout">
                <div className="space-y-1">
                  <CandySlider
                    label="Padding"
                    value={scene.canvas.padding}
                    min={0}
                    max={200}
                    step={4}
                    unit="px"
                    onChange={(v) => setSceneField(["canvas", "padding"], v, { coalesce: "padding" })}
                  />
                  <CandySlider
                    label="Corners"
                    value={scene.card.radius}
                    min={0}
                    max={48}
                    step={1}
                    unit="px"
                    onChange={(v) => setSceneField(["card", "radius"], v, { coalesce: "radius" })}
                  />
                  <CandySlider
                    label="Scale"
                    value={Math.round(scene.card.transform.scale * 100)}
                    min={50}
                    max={120}
                    step={1}
                    unit="%"
                    onChange={(v) =>
                      setSceneField(["card", "transform", "scale"], v / 100, { coalesce: "scale" })
                    }
                  />
                </div>
              </SectionTray>

              <SectionTray title="Elevation Shadow">
                <div className="grid grid-cols-3 gap-1.5">
                  {SHADOW_PRESETS.map((sh) => {
                    const active = scene.card.shadow.preset === sh.id;
                    return (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => setSceneField(["card", "shadow", "preset"], sh.id)}
                        className="px-2 py-2 rounded-lg text-xs font-semibold transition-all"
                        style={{
                          background: active ? "var(--sc-ink)" : "var(--sc-well)",
                          color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                        }}
                      >
                        {sh.label}
                      </button>
                    );
                  })}
                </div>
              </SectionTray>
            </>
          )}

          {leftTab === "frame3d" && (
            <>
              <SectionTray title="Window & Device Chrome">
                <div className="grid grid-cols-3 gap-1.5 mb-3">
                  {FRAME_OPTIONS.map((f) => {
                    const active = scene.card.frame.id === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setSceneField(["card", "frame", "id"], f.id)}
                        className="px-2 py-2 rounded-lg text-xs font-semibold transition-all"
                        style={{
                          background: active ? "var(--sc-ink)" : "var(--sc-well)",
                          color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                        }}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                {(scene.card.frame.id === "browser" || scene.card.frame.id === "macos") && (
                  <div className="space-y-2 pt-2 border-t" style={{ borderColor: "var(--sc-line)" }}>
                    <div>
                      <label className="block text-[11px] font-semibold mb-1" style={{ color: "var(--sc-ink-2)" }}>
                        {scene.card.frame.id === "browser" ? "Address Bar URL" : "Window Title"}
                      </label>
                      <input
                        type="text"
                        value={
                          scene.card.frame.id === "browser"
                            ? (scene.card.frame.url ?? "")
                            : (scene.card.frame.title ?? "")
                        }
                        onChange={(e) =>
                          setSceneField(
                            ["card", "frame", scene.card.frame.id === "browser" ? "url" : "title"],
                            e.target.value,
                            { coalesce: "frame-text" },
                          )
                        }
                        placeholder="distridash.com"
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs outline-none"
                        style={{
                          background: "var(--sc-well)",
                          boxShadow: "var(--sc-shadow-well)",
                        }}
                      />
                    </div>
                  </div>
                )}
              </SectionTray>

              <SectionTray title="3D Perspective Tilt">
                <div className="space-y-1">
                  <CandySlider
                    label="Pitch X"
                    value={scene.card.tilt.rotateX}
                    min={-30}
                    max={30}
                    step={1}
                    unit="°"
                    onChange={(v) => setSceneField(["card", "tilt", "rotateX"], v, { coalesce: "rx" })}
                  />
                  <CandySlider
                    label="Yaw Y"
                    value={scene.card.tilt.rotateY}
                    min={-35}
                    max={35}
                    step={1}
                    unit="°"
                    onChange={(v) => setSceneField(["card", "tilt", "rotateY"], v, { coalesce: "ry" })}
                  />
                  <CandySlider
                    label="Roll Z"
                    value={scene.card.tilt.rotateZ}
                    min={-25}
                    max={25}
                    step={1}
                    unit="°"
                    onChange={(v) => setSceneField(["card", "tilt", "rotateZ"], v, { coalesce: "rz" })}
                  />
                </div>
                <p className="text-[11px] mt-2" style={{ color: "var(--sc-ink-3)" }}>
                  Step 2 upgrades Stage rendering to ShotCandy&apos;s inverse-homography warp + Step 3 adds the circular 3D Tilt Joystick &amp; Transform gallery.
                </p>
              </SectionTray>
            </>
          )}

          {leftTab === "background" && (
            <>
              <SectionTray title="Backdrop Fill">
                <div className="grid grid-cols-6 gap-2">
                  {QUICK_BG_SWATCHES.map((sw) => {
                    const serialized = JSON.stringify(scene.background.fill);
                    const active = serialized === JSON.stringify(sw.fill);
                    return (
                      <button
                        key={sw.id}
                        type="button"
                        title={sw.label}
                        aria-label={sw.label}
                        onClick={() => setSceneField(["background", "fill"], sw.fill)}
                        className="w-8 h-8 rounded-full transition-transform hover:scale-105"
                        style={{
                          background: sw.css,
                          boxShadow: active ? "var(--sc-selected-ring)" : "var(--sc-shadow-swatch)",
                        }}
                      />
                    );
                  })}
                </div>
              </SectionTray>

              <SectionTray title="Canvas Corners">
                <CandySlider
                  label="Outer Radius"
                  value={scene.canvas.borderRadius ?? 0}
                  min={0}
                  max={64}
                  step={2}
                  unit="px"
                  onChange={(v) =>
                    setSceneField(["canvas", "borderRadius"], v, { coalesce: "outer-radius" })
                  }
                />
              </SectionTray>
            </>
          )}

          {leftTab === "enhance" && (
            <>
              <SectionTray title="Image Enhancements">
                <div className="space-y-1">
                  <CandySlider
                    label="Brightness"
                    value={scene.card.filters.brightness}
                    min={50}
                    max={150}
                    step={1}
                    unit="%"
                    onChange={(v) =>
                      setSceneField(["card", "filters", "brightness"], v, { coalesce: "f-bright" })
                    }
                  />
                  <CandySlider
                    label="Contrast"
                    value={scene.card.filters.contrast}
                    min={50}
                    max={150}
                    step={1}
                    unit="%"
                    onChange={(v) =>
                      setSceneField(["card", "filters", "contrast"], v, { coalesce: "f-contrast" })
                    }
                  />
                  <CandySlider
                    label="Saturate"
                    value={scene.card.filters.saturate}
                    min={0}
                    max={200}
                    step={1}
                    unit="%"
                    onChange={(v) =>
                      setSceneField(["card", "filters", "saturate"], v, { coalesce: "f-sat" })
                    }
                  />
                  <CandySlider
                    label="Border"
                    value={scene.card.border.width}
                    min={0}
                    max={24}
                    step={1}
                    unit="px"
                    onChange={(v) =>
                      setSceneField(["card", "border", "width"], v, { coalesce: "border-w" })
                    }
                  />
                </div>
              </SectionTray>

              <SectionTray title="Optional Footer Badge">
                <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                  <span style={{ color: "var(--sc-ink-2)" }}>Stamp badge on exported PNG</span>
                  <input
                    type="checkbox"
                    checked={Boolean(scene.canvas.watermark?.enabled)}
                    onChange={(e) =>
                      setSceneField(["canvas", "watermark", "enabled"], e.target.checked)
                    }
                    className="accent-rose-500 w-4 h-4"
                  />
                </label>
              </SectionTray>
            </>
          )}
        </div>
      </div>

      {/* Permanent Left-Rail Footer: DistriDash Attribution Card */}
      <div className="left-rail-footer">
        <a
          href="https://distridash.com/?utm_source=tools&utm_medium=screenshot_studio&utm_campaign=left_rail"
          target="_blank"
          rel="noopener noreferrer"
          className="block rounded-xl p-2.5 transition-all group"
          style={{
            background: "var(--sc-surface)",
            boxShadow: "var(--sc-shadow-raised)",
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-bold flex items-center gap-1.5" style={{ color: "var(--sc-ink)" }}>
                <span
                  className="inline-block w-2 h-2 rounded-full"
                  style={{ background: "var(--sc-accent)" }}
                />
                Built by DistriDash
              </div>
              <p className="text-[11px] leading-snug mt-1" style={{ color: "var(--sc-ink-2)" }}>
                Posting this update to X or Reddit? Track which posts drive signups &amp; MRR.
              </p>
            </div>
            <ExternalLink
              size={13}
              className="shrink-0 mt-0.5 opacity-60 group-hover:opacity-100 transition-opacity"
              style={{ color: "var(--sc-accent-text)" }}
            />
          </div>
        </a>
      </div>
    </>
  );
}

export function LeftRail() {
  return (
    <aside className="left-rail" aria-label="Studio Controls">
      <LeftRailContent />
    </aside>
  );
}
