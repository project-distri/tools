/**
 * Left Control Rail (Primary Editing Controls on the Left Side)
 * Directly hosts Layout, Fit/Anchor/Bleed, Shadows, Stacks, Floor Reflections,
 * Frames, 3D Warp Sliders, 50+ Magic Mesh/Gradient/Wallpaper Presets,
 * Grain, Procedural Patterns (Grid/Dots/Lines), Textures & 8 Image Filters.
 */
import { useState } from "react";
import { ExternalLink, ImagePlus, Layers, Palette, RefreshCw, SlidersHorizontal, Sparkles } from "lucide-react";
import { ALL_BACKGROUNDS, type BackgroundCategory } from "../../engine/presets/backgrounds";
import { SHADOW_PRESETS } from "../../engine/presets/shadows";
import { DEFAULT_FILTERS, DEFAULT_PATTERN } from "../../engine/scene/defaults";
import type { CanvasAnchor, CanvasFit, FrameTheme, LeftRailTab } from "../../engine/scene/types";
import { useStudioStore } from "../../state/store";
import { CandySlider, SectionTray, Segmented } from "../ui/Controls";
import { openFilesPicker } from "./EmptyState";

const TAB_OPTIONS: { id: LeftRailTab; label: string; icon: React.ReactNode }[] = [
  { id: "design", label: "Design", icon: <Sparkles size={12} /> },
  { id: "frame3d", label: "Frame & 3D", icon: <Layers size={12} /> },
  { id: "background", label: "BG", icon: <Palette size={12} /> },
  { id: "enhance", label: "Adjust", icon: <SlidersHorizontal size={12} /> },
];

const ANCHOR_POINTS: readonly CanvasAnchor[] = [
  "top-left",
  "top",
  "top-right",
  "left",
  "center",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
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

const BG_CATEGORIES: { id: BackgroundCategory; label: string }[] = [
  { id: "gradient", label: "Gradients" },
  { id: "mesh", label: "Mesh" },
  { id: "magic", label: "Magic Dark" },
  { id: "wallpaper", label: "Walls" },
  { id: "solid", label: "Solids" },
];

export function LeftRailContent() {
  const leftTab = useStudioStore((s) => s.leftTab);
  const setLeftTab = useStudioStore((s) => s.setLeftTab);
  const scene = useStudioStore((s) => s.scene);
  const setSceneField = useStudioStore((s) => s.setSceneField);
  const updateScene = useStudioStore((s) => s.updateScene);
  const importFiles = useStudioStore((s) => s.importFiles);
  const preloadBackgroundAsset = useStudioStore((s) => s.preloadBackgroundAsset);

  const [bgCat, setBgCat] = useState<BackgroundCategory>("gradient");

  const hasImage = scene.content.kind === "image" && Boolean(scene.content.assetId);
  const filteredBgs = ALL_BACKGROUNDS.filter((b) => b.category === bgCat);
  const pattern = scene.background.pattern ?? DEFAULT_PATTERN;

  return (
    <>
      <div className="left-rail-tabs">
        <Segmented
          options={TAB_OPTIONS}
          value={leftTab}
          onChange={setLeftTab}
          ariaLabel="Studio inspector tabs"
        />
      </div>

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
                <p className="text-xs truncate" style={{ color: "var(--sc-ink-2)" }}>
                  {hasImage
                    ? scene.meta.name
                    : "Drop, paste (⌘/Ctrl+V), or upload any screenshot."}
                </p>
              </SectionTray>

              <SectionTray title="Spacing & Corners">
                <div className="space-y-1">
                  <CandySlider
                    label="Padding"
                    value={scene.canvas.padding}
                    min={0}
                    max={220}
                    step={4}
                    unit="cu"
                    onChange={(v) => setSceneField(["canvas", "padding"], v, { coalesce: "pad" })}
                  />
                  <CandySlider
                    label="Corners"
                    value={scene.card.radius}
                    min={0}
                    max={64}
                    step={1}
                    unit="cu"
                    onChange={(v) => setSceneField(["card", "radius"], v, { coalesce: "radius" })}
                  />
                  <CandySlider
                    label="Squircle"
                    value={Math.round(scene.card.smoothing * 100)}
                    min={0}
                    max={100}
                    step={5}
                    unit="%"
                    onChange={(v) =>
                      setSceneField(["card", "smoothing"], v / 100, { coalesce: "smooth" })
                    }
                  />
                  <CandySlider
                    label="Scale"
                    value={Math.round(scene.card.transform.scale * 100)}
                    min={45}
                    max={125}
                    step={1}
                    unit="%"
                    onChange={(v) =>
                      setSceneField(["card", "transform", "scale"], v / 100, { coalesce: "scale" })
                    }
                  />
                </div>
              </SectionTray>

              <SectionTray title="Anchor & Edge Bleed" defaultOpen={false}>
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-1">
                    {(["auto", "fill", "contain"] as CanvasFit[]).map((fitMode) => {
                      const active = (scene.canvas.fit ?? "auto") === fitMode;
                      return (
                        <button
                          key={fitMode}
                          type="button"
                          onClick={() => setSceneField(["canvas", "fit"], fitMode)}
                          className="py-1.5 rounded-lg text-[11px] font-semibold capitalize transition-colors"
                          style={{
                            background: active ? "var(--sc-ink)" : "var(--sc-well)",
                            color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                          }}
                        >
                          {fitMode}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="grid grid-cols-3 gap-1 w-24 shrink-0">
                      {ANCHOR_POINTS.map((a) => {
                        const active = (scene.canvas.anchor ?? "center") === a;
                        return (
                          <button
                            key={a}
                            type="button"
                            title={a}
                            onClick={() => setSceneField(["canvas", "anchor"], a)}
                            className="h-6 rounded flex items-center justify-center"
                            style={{
                              background: active ? "var(--sc-ink)" : "var(--sc-well)",
                            }}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ background: active ? "var(--sc-on-ink)" : "var(--sc-ink-3)" }}
                            />
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex-1 min-w-0">
                      <CandySlider
                        label="Bleed"
                        value={Math.round((scene.canvas.bleed ?? 0) * 100)}
                        min={0}
                        max={65}
                        step={5}
                        unit="%"
                        onChange={(v) =>
                          setSceneField(["canvas", "bleed"], v / 100, { coalesce: "bleed" })
                        }
                      />
                    </div>
                  </div>
                </div>
              </SectionTray>

              <SectionTray title="Elevation Shadow">
                <div className="grid grid-cols-3 gap-1.5 mb-2">
                  {SHADOW_PRESETS.slice(0, 9).map((sh) => {
                    const active = scene.card.shadow.preset === sh.id;
                    return (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => setSceneField(["card", "shadow", "preset"], sh.id)}
                        className="px-2 py-1.5 rounded-lg text-[11.5px] font-semibold transition-all"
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
                {scene.card.shadow.preset !== "none" && (
                  <CandySlider
                    label="Strength"
                    value={Math.round(scene.card.shadow.strength * 100)}
                    min={10}
                    max={200}
                    step={5}
                    unit="%"
                    onChange={(v) =>
                      setSceneField(["card", "shadow", "strength"], v / 100, { coalesce: "sh-str" })
                    }
                  />
                )}
              </SectionTray>

              <SectionTray title="Depth Effects" defaultOpen={false}>
                <div className="space-y-2.5 text-xs">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="font-semibold" style={{ color: "var(--sc-ink-2)" }}>
                      Ghost Card Stack
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(scene.card.stack && scene.card.stack.count > 0)}
                      onChange={(e) =>
                        setSceneField(
                          ["card", "stack"],
                          e.target.checked
                            ? { count: 2, x: 14, y: 10, rotate: 3, shrink: 0.04, color: "#ffffff" }
                            : null,
                        )
                      }
                      className="accent-rose-500 w-4 h-4"
                    />
                  </label>
                  {scene.card.stack && (
                    <CandySlider
                      label="Rotate"
                      value={scene.card.stack.rotate}
                      min={-12}
                      max={12}
                      step={0.5}
                      unit="°"
                      onChange={(v) =>
                        setSceneField(["card", "stack", "rotate"], v, { coalesce: "stack-rot" })
                      }
                    />
                  )}

                  <label className="flex items-center justify-between cursor-pointer pt-1">
                    <span className="font-semibold" style={{ color: "var(--sc-ink-2)" }}>
                      Floor Reflection
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(scene.card.reflection && scene.card.reflection.opacity > 0)}
                      onChange={(e) =>
                        setSceneField(
                          ["card", "reflection"],
                          e.target.checked ? { opacity: 0.34, height: 0.42, gap: 6 } : null,
                        )
                      }
                      className="accent-rose-500 w-4 h-4"
                    />
                  </label>
                  {scene.card.reflection && (
                    <CandySlider
                      label="Opacity"
                      value={Math.round(scene.card.reflection.opacity * 100)}
                      min={5}
                      max={75}
                      step={5}
                      unit="%"
                      onChange={(v) =>
                        setSceneField(["card", "reflection", "opacity"], v / 100, {
                          coalesce: "refl-op",
                        })
                      }
                    />
                  )}
                </div>
              </SectionTray>
            </>
          )}

          {leftTab === "frame3d" && (
            <>
              <SectionTray title="Window & Device Chrome">
                <div className="grid grid-cols-3 gap-1.5 mb-2.5">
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

                {scene.card.frame.id !== "none" && (
                  <div className="grid grid-cols-3 gap-1 mb-2.5">
                    {(["auto", "light", "dark"] as FrameTheme[]).map((t) => {
                      const active = scene.card.frame.theme === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setSceneField(["card", "frame", "theme"], t)}
                          className="py-1.5 rounded-lg text-[11px] font-semibold capitalize"
                          style={{
                            background: active ? "var(--sc-surface)" : "var(--sc-well)",
                            boxShadow: active ? "var(--sc-shadow-raised)" : "none",
                            color: active ? "var(--sc-ink)" : "var(--sc-ink-3)",
                          }}
                        >
                          {t}
                        </button>
                      );
                    })}
                  </div>
                )}

                {(scene.card.frame.id === "browser" || scene.card.frame.id === "macos") && (
                  <div className="pt-2 border-t" style={{ borderColor: "var(--sc-line)" }}>
                    <label
                      className="block text-[11px] font-semibold mb-1"
                      style={{ color: "var(--sc-ink-2)" }}
                    >
                      {scene.card.frame.id === "browser" ? "Address URL" : "Window Title"}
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
                )}
              </SectionTray>

              <SectionTray
                title="3D Perspective Warp"
                right={
                  (scene.card.tilt.rotateX !== 0 ||
                    scene.card.tilt.rotateY !== 0 ||
                    scene.card.tilt.rotateZ !== 0) && (
                    <button
                      type="button"
                      className="text-[11px] font-semibold"
                      style={{ color: "var(--sc-accent-text)" }}
                      onClick={() =>
                        setSceneField(["card", "tilt"], {
                          rotateX: 0,
                          rotateY: 0,
                          rotateZ: 0,
                          perspective: 3,
                        })
                      }
                    >
                      Reset
                    </button>
                  )
                }
              >
                <div className="space-y-1">
                  <CandySlider
                    label="Pitch X"
                    value={scene.card.tilt.rotateX}
                    min={-35}
                    max={35}
                    step={1}
                    unit="°"
                    onChange={(v) => setSceneField(["card", "tilt", "rotateX"], v, { coalesce: "rx" })}
                  />
                  <CandySlider
                    label="Yaw Y"
                    value={scene.card.tilt.rotateY}
                    min={-40}
                    max={40}
                    step={1}
                    unit="°"
                    onChange={(v) => setSceneField(["card", "tilt", "rotateY"], v, { coalesce: "ry" })}
                  />
                  <CandySlider
                    label="Roll Z"
                    value={scene.card.tilt.rotateZ}
                    min={-30}
                    max={30}
                    step={1}
                    unit="°"
                    onChange={(v) => setSceneField(["card", "tilt", "rotateZ"], v, { coalesce: "rz" })}
                  />
                  <CandySlider
                    label="Depth"
                    value={scene.card.tilt.perspective}
                    min={1.2}
                    max={8}
                    step={0.2}
                    unit="×"
                    onChange={(v) =>
                      setSceneField(["card", "tilt", "perspective"], v, { coalesce: "persp" })
                    }
                  />
                </div>
              </SectionTray>
            </>
          )}

          {leftTab === "background" && (
            <>
              <SectionTray title="Studio Backdrops">
                <div className="flex flex-wrap gap-1 mb-3">
                  {BG_CATEGORIES.map((cat) => {
                    const active = bgCat === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setBgCat(cat.id)}
                        className="px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors"
                        style={{
                          background: active ? "var(--sc-ink)" : "var(--sc-well)",
                          color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                        }}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-4 gap-2 max-h-60 overflow-y-auto p-0.5">
                  {filteredBgs.map((bg) => {
                    const active = JSON.stringify(scene.background.fill) === JSON.stringify(bg.fill);
                    return (
                      <button
                        key={bg.id}
                        type="button"
                        title={bg.label}
                        onClick={() => {
                          if (bg.fill.kind === "image") {
                            void preloadBackgroundAsset(bg.fill.assetId);
                          }
                          setSceneField(["background", "fill"], bg.fill);
                        }}
                        className="aspect-[4/3] rounded-lg transition-transform hover:scale-105"
                        style={{
                          background: bg.previewCss,
                          boxShadow: active ? "var(--sc-selected-ring)" : "var(--sc-shadow-swatch)",
                        }}
                      />
                    );
                  })}
                </div>
              </SectionTray>

              <SectionTray title="Grain, Texture & Pattern">
                <div className="space-y-2">
                  <CandySlider
                    label="Film Grain"
                    value={Math.round(scene.background.grain.amount * 100)}
                    min={0}
                    max={80}
                    step={5}
                    unit="%"
                    onChange={(v) =>
                      setSceneField(["background", "grain", "amount"], v / 100, { coalesce: "grain" })
                    }
                  />

                  <CandySlider
                    label="BG Blur"
                    value={scene.background.blur ?? 0}
                    min={0}
                    max={40}
                    step={1}
                    unit="px"
                    onChange={(v) =>
                      setSceneField(["background", "blur"], v, { coalesce: "bg-blur" })
                    }
                  />

                  <div className="pt-1">
                    <div className="text-[11px] font-semibold mb-1.5" style={{ color: "var(--sc-ink-2)" }}>
                      Pattern Overlay
                    </div>
                    <div className="grid grid-cols-4 gap-1 mb-1">
                      {(["none", "grid", "dots", "lines"] as const).map((pk) => {
                        const active = pattern.kind === pk;
                        return (
                          <button
                            key={pk}
                            type="button"
                            onClick={() =>
                              setSceneField(["background", "pattern"], { ...pattern, kind: pk })
                            }
                            className="py-1 rounded-md text-[11px] font-semibold capitalize"
                            style={{
                              background: active ? "var(--sc-ink)" : "var(--sc-well)",
                              color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                            }}
                          >
                            {pk}
                          </button>
                        );
                      })}
                    </div>
                    {pattern.kind !== "none" && (
                      <>
                        <CandySlider
                          label="Spacing"
                          value={pattern.spacing}
                          min={12}
                          max={72}
                          step={2}
                          unit="px"
                          onChange={(v) =>
                            setSceneField(
                              ["background", "pattern"],
                              { ...pattern, spacing: v },
                              { coalesce: "pat-space" },
                            )
                          }
                        />
                        <CandySlider
                          label="Strength"
                          value={Math.round(pattern.opacity * 100)}
                          min={5}
                          max={60}
                          step={5}
                          unit="%"
                          onChange={(v) =>
                            setSceneField(
                              ["background", "pattern"],
                              { ...pattern, opacity: v / 100 },
                              { coalesce: "pat-op" },
                            )
                          }
                        />
                      </>
                    )}
                  </div>

                  <div className="pt-1">
                    <div className="text-[11px] font-semibold mb-1.5" style={{ color: "var(--sc-ink-2)" }}>
                      Surface Texture
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {(["none", "paper", "canvas", "halftone"] as const).map((tk) => {
                        const active =
                          (tk === "none" && !scene.background.texture) ||
                          scene.background.texture?.kind === tk;
                        return (
                          <button
                            key={tk}
                            type="button"
                            onClick={() =>
                              setSceneField(
                                ["background", "texture"],
                                tk === "none" ? null : { kind: tk, strength: 0.4 },
                              )
                            }
                            className="py-1 rounded-md text-[11px] font-semibold capitalize"
                            style={{
                              background: active ? "var(--sc-ink)" : "var(--sc-well)",
                              color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                            }}
                          >
                            {tk}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </SectionTray>

              <SectionTray title="Canvas Corners" defaultOpen={false}>
                <CandySlider
                  label="Outer R"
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
              <SectionTray
                title="Image Filters"
                right={
                  <button
                    type="button"
                    className="text-[11px] font-semibold inline-flex items-center gap-1"
                    style={{ color: "var(--sc-ink-3)" }}
                    onClick={() => updateScene((s) => ({ ...s, card: { ...s.card, filters: { ...DEFAULT_FILTERS } } }))}
                    title="Reset all filters"
                  >
                    <RefreshCw size={11} />
                    Reset
                  </button>
                }
              >
                <div className="space-y-1">
                  <CandySlider
                    label="Brightness"
                    value={scene.card.filters.brightness}
                    min={40}
                    max={160}
                    step={1}
                    unit="%"
                    onChange={(v) =>
                      setSceneField(["card", "filters", "brightness"], v, { coalesce: "f-bright" })
                    }
                  />
                  <CandySlider
                    label="Contrast"
                    value={scene.card.filters.contrast}
                    min={40}
                    max={160}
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
                    label="Hue"
                    value={scene.card.filters.hueRotate}
                    min={0}
                    max={360}
                    step={5}
                    unit="°"
                    onChange={(v) =>
                      setSceneField(["card", "filters", "hueRotate"], v, { coalesce: "f-hue" })
                    }
                  />
                  <CandySlider
                    label="Grayscale"
                    value={scene.card.filters.grayscale}
                    min={0}
                    max={100}
                    step={5}
                    unit="%"
                    onChange={(v) =>
                      setSceneField(["card", "filters", "grayscale"], v, { coalesce: "f-gray" })
                    }
                  />
                  <CandySlider
                    label="Sepia"
                    value={scene.card.filters.sepia}
                    min={0}
                    max={100}
                    step={5}
                    unit="%"
                    onChange={(v) =>
                      setSceneField(["card", "filters", "sepia"], v, { coalesce: "f-sepia" })
                    }
                  />
                  <CandySlider
                    label="Soft Blur"
                    value={scene.card.filters.blur}
                    min={0}
                    max={12}
                    step={0.5}
                    unit="px"
                    onChange={(v) =>
                      setSceneField(["card", "filters", "blur"], v, { coalesce: "f-blur" })
                    }
                  />
                </div>
              </SectionTray>

              <SectionTray title="Border & Inset">
                <CandySlider
                  label="Border"
                  value={scene.card.border.width}
                  min={0}
                  max={28}
                  step={1}
                  unit="cu"
                  onChange={(v) =>
                    setSceneField(["card", "border", "width"], v, { coalesce: "border-w" })
                  }
                />
                <CandySlider
                  label="Inset Mat"
                  value={scene.card.inset.width}
                  min={0}
                  max={48}
                  step={2}
                  unit="cu"
                  onChange={(v) =>
                    setSceneField(["card", "inset", "width"], v, { coalesce: "inset-w" })
                  }
                />
              </SectionTray>

              <SectionTray title="Export Credit">
                <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                  <span style={{ color: "var(--sc-ink-2)" }}>Show subtle corner link</span>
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
