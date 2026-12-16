/**
 * @file Left Control Rail (`LeftRail.tsx`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Primary left-hand inspector sidebar hosting all styling, framing, 3D perspective,
 *   backdrop, and post-processing controls alongside specialized sub-inspectors for
 *   App Store sets, Batch queues, Motion timelines, Post cards, Code snippets, and
 *   Multi-Screen groups.
 *
 * Architectural Pipeline Position:
 *   Subscribes to `useStudioStore` (`mode`, `leftTab`, `scene`, `assetsVersion`) and
 *   dispatches field-level patches (`setSceneField`, `updateScene`, `applyStyle`) with
 *   coalescing keys (`pad`, `radius`, `scale`, `tilt-joy`, `grain`, etc.) so continuous
 *   slider drags collapse cleanly into single temporal undo entries.
 *
 * Coordinate Units & Tab Routing:
 *   - Sliders labeled `cu` operate in logical canvas units scaled proportionally by `layout.k`.
 *   - Top segmented bar routes between four tabs:
 *     1. `design`: Mode-specific studio inspector (or Screenshot Source + OKLCH Auto-Beautify),
 *        Style Presets, Caption Tray, Spacing & Corners, Anchor & Bleed, Elevation Shadows, Depth Effects.
 *     2. `frame3d`: Window/browser/vector/hardware frames, 3D Tilt Joystick & Preview, 3D Presets.
 *     3. `background`: Shot-matched OKLCH swatches, 50+ curated backdrops, Custom Gradient/Mesh,
 *        Grain/Pattern/Texture, Optical Shadow Overlays, and outer Canvas Corners.
 *     4. `enhance`: 7 live Image Filters, Border & Inset Mat, and 4-corner Export Credit watermark.
 *
 * Primary Exports:
 *   - `LeftRailContent`: Inner tab bar, scrollable inspector body, `CropModal`, and footer card.
 *   - `LeftRail`: `<aside>` structural shell wrapping `LeftRailContent`.
 */
import { useMemo, useState } from "react";
import {
  Crop,
  ExternalLink,
  ImagePlus,
  Layers,
  Monitor,
  Palette,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { HARDWARE_MOCKUPS, isHardwareFrameId } from "../../engine/frames/hardware";
import { ACCEPT_ATTRIBUTE } from "../../engine/input/input";
import { generateBeautifyLooks } from "../../engine/palette/beautify";
import { NEUTRAL_PALETTE, suggestMixed } from "../../engine/palette/suggest";
import { ALL_BACKGROUNDS, type BackgroundCategory } from "../../engine/presets/backgrounds";
import { OVERLAY_SHADOW_PRESETS } from "../../engine/presets/overlays";
import { SHADOW_PRESETS } from "../../engine/presets/shadows";
import { STYLE_PRESETS } from "../../engine/presets/styles";
import { DEFAULT_FILTERS, DEFAULT_PATTERN } from "../../engine/scene/defaults";
import type { CanvasAnchor, CanvasFit, FrameTheme, LeftRailTab } from "../../engine/scene/types";
import { getEngineAssetResolver, ingestBlobAsset } from "../../state/assets";
import { useStudioStore } from "../../state/store";
import { CandySlider, SectionTray, Segmented } from "../ui/Controls";
import { StyleThumb } from "../ui/StyleThumb";
import { TiltJoystick, TransformPreview } from "../ui/TiltJoystick";
import { TransformsGallery } from "../ui/TransformsGallery";
import { activeLayout } from "../../engine/scene/layouts";
import { AnnotationInspectorTray, CaptionTray } from "./AnnotationInspector";
import { AppStoreInspector } from "./AppStoreInspector";
import { BatchRail } from "./BatchRail";
import { CodeInspector } from "./CodeInspector";
import { CropModal } from "./CropModal";
import { openFilesPicker } from "./EmptyState";
import { GradientEditor } from "./GradientEditor";
import { MotionInspector } from "./MotionInspector";
import { PostInspector } from "./PostInspector";
import { ScreensTray } from "./ScreensTray";

/** Top-level inspector tab definitions rendered in the segmented switcher. */
const TAB_OPTIONS: { id: LeftRailTab; label: string; icon: React.ReactNode }[] = [
  { id: "design", label: "Design", icon: <Sparkles size={12} /> },
  { id: "frame3d", label: "Frame & 3D", icon: <Layers size={12} /> },
  { id: "background", label: "BG", icon: <Palette size={12} /> },
  { id: "enhance", label: "Adjust", icon: <SlidersHorizontal size={12} /> },
];

/** 3×3 spatial anchor grid positions used for edge-bleed card alignment. */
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

/** Built-in software window & design-canvas frame options. */
const UI_FRAME_OPTIONS: { id: string; label: string }[] = [
  { id: "none", label: "None" },
  { id: "macos", label: "macOS" },
  { id: "browser", label: "Browser" },
  { id: "canvas", label: "Canvas" },
];

/** Procedural vector hardware bezel options. */
const VECTOR_DEVICE_OPTIONS: { id: string; label: string }[] = [
  { id: "phone", label: "Phone" },
  { id: "tablet", label: "Tablet" },
  { id: "laptop", label: "Laptop" },
];

/** Sub-tab category grouping inside the Frame & Mockups inspector section. */
type FrameGroup = "ui" | "vector" | "hardware";

/** Backdrop preset filter pills inside the Background (`BG`) inspector tab. */
const BG_CATEGORIES: { id: BackgroundCategory; label: string }[] = [
  { id: "gradient", label: "Gradients" },
  { id: "mesh", label: "Mesh" },
  { id: "magic", label: "Magic Dark" },
  { id: "wallpaper", label: "Walls" },
  { id: "solid", label: "Solids" },
];

/**
 * Primary left-rail inspector content housing the 4 inspector tabs, contextual
 * mode panels, `CropModal` trigger, and permanent DistriDash attribution footer.
 */
export function LeftRailContent() {
  const mode = useStudioStore((s) => s.mode);
  const leftTab = useStudioStore((s) => s.leftTab);
  const setLeftTab = useStudioStore((s) => s.setLeftTab);
  const scene = useStudioStore((s) => s.scene);
  const setSceneField = useStudioStore((s) => s.setSceneField);
  const updateScene = useStudioStore((s) => s.updateScene);
  const importFiles = useStudioStore((s) => s.importFiles);
  const preloadBackgroundAsset = useStudioStore((s) => s.preloadBackgroundAsset);
  const preloadHardwareAssets = useStudioStore((s) => s.preloadHardwareAssets);
  const preloadOverlayAsset = useStudioStore((s) => s.preloadOverlayAsset);
  const applyStyle = useStudioStore((s) => s.applyStyle);
  const setGalleryOpen = useStudioStore((s) => s.setGalleryOpen);
  const assetsVersion = useStudioStore((s) => s.assetsVersion);
  const pushToast = useStudioStore((s) => s.pushToast);

  const [bgCat, setBgCat] = useState<BackgroundCategory>("gradient");
  const [cropOpen, setCropOpen] = useState(false);
  // Initialize frame sub-tab to match whichever frame family is active in the scene
  const [frameGroup, setFrameGroup] = useState<FrameGroup>(() => {
    const id = scene.card.frame.id;
    if (isHardwareFrameId(id)) return "hardware";
    if (id === "phone" || id === "tablet" || id === "laptop") return "vector";
    return "ui";
  });

  // Resolve active image asset & OKLCH auto-beautify look candidates (subscribed to assetsVersion)
  const hasImage = scene.content.kind === "image" && Boolean(scene.content.assetId);
  const activeAsset =
    scene.content.kind === "image" && scene.content.assetId
      ? (void assetsVersion, getEngineAssetResolver().get(scene.content.assetId))
      : undefined;
  const activePalette = activeAsset?.palette ?? null;
  const shotAspect = activeAsset ? activeAsset.width / Math.max(1, activeAsset.height) : 1.6;
  const autoLooks = useMemo(
    () => generateBeautifyLooks(activePalette, shotAspect),
    [activePalette, shotAspect],
  );
  const autoPaletteSwatches = useMemo(
    () => suggestMixed(activePalette ?? NEUTRAL_PALETTE),
    [activePalette],
  );
  const quickStyles = STYLE_PRESETS.slice(0, 6);
  const filteredBgs = useMemo(
    () => ALL_BACKGROUNDS.filter((b) => b.category === bgCat),
    [bgCat],
  );
  const activeBgFillJson = useMemo(
    () => JSON.stringify(scene.background.fill),
    [scene.background.fill],
  );
  const pattern = scene.background.pattern ?? DEFAULT_PATTERN;

  return (
    <>
      {/* =====================================================================
          INSPECTOR TAB SWITCHER (Design | Frame & 3D | BG | Adjust)
         ===================================================================== */}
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
          {/* Contextual inspector shown whenever an annotation/redaction is selected */}
          <AnnotationInspectorTray />

          {/* =================================================================
              TAB 1: DESIGN (Mode Inspectors, Looks, Style Presets, Layout)
             ================================================================= */}
          {leftTab === "design" && (
            <>
              {/* Route specialized modes to dedicated sub-inspectors; otherwise show Screenshot Source & Auto-Beautify */}
              {mode === "appstore" ? (
                <AppStoreInspector />
              ) : mode === "batch" ? (
                <BatchRail />
              ) : mode === "motion" ? (
                <MotionInspector />
              ) : scene.content.kind === "post" ? (
                <PostInspector />
              ) : scene.content.kind === "code" ? (
                <CodeInspector />
              ) : activeLayout(scene) ? (
                <ScreensTray />
              ) : (
                <>
                  <SectionTray
                    title="Screenshot Source"
                    right={
                      <div className="flex items-center gap-2">
                        {hasImage && (
                          <button
                            type="button"
                            className="text-xs font-semibold inline-flex items-center gap-1"
                            style={{ color: "var(--sc-ink-2)" }}
                            onClick={() => setCropOpen(true)}
                            title="Crop screenshot manually"
                          >
                            <Crop size={12} />
                            Crop
                          </button>
                        )}
                        <button
                          type="button"
                          className="text-xs font-semibold inline-flex items-center gap-1"
                          style={{ color: "var(--sc-accent-text)" }}
                          onClick={() => openFilesPicker((files) => void importFiles(files), ACCEPT_ATTRIBUTE)}
                        >
                          <ImagePlus size={13} />
                          {hasImage ? "Replace" : "Upload"}
                        </button>
                      </div>
                    }
                  >
                    <p className="text-xs truncate" style={{ color: "var(--sc-ink-2)" }}>
                      {hasImage
                        ? scene.meta.name
                        : "Drop, paste (⌘/Ctrl+V), or upload any screenshot."}
                    </p>
                  </SectionTray>

                  {/* 1-Click Contrast-Guarded OKLCH Auto-Beautify */}
                  <SectionTray
                    title="Auto-Beautify Looks"
                    right={
                      activePalette && (
                        <span className="flex items-center gap-1" title="Extracted screenshot palette">
                          {[activePalette.vibrant, activePalette.dominant, activePalette.muted].map((hex, i) => (
                            <span
                              key={i}
                              className="w-2.5 h-2.5 rounded-full border"
                              style={{ background: hex, borderColor: "var(--sc-line-strong)" }}
                            />
                          ))}
                        </span>
                      )
                    }
                  >
                    <div className="grid grid-cols-3 gap-1.5">
                      {autoLooks.map((look) => (
                        <button
                          key={look.id}
                          type="button"
                          onClick={() => {
                            applyStyle(look.patch, `auto:${look.id}`);
                            pushToast(`Applied "${look.name}" OKLCH look`, "info");
                          }}
                          className="rounded-lg overflow-hidden text-left transition-transform hover:-translate-y-0.5 border"
                          style={{
                            background: "var(--sc-well)",
                            borderColor:
                              scene.meta.stylePresetId === `auto:${look.id}`
                                ? "var(--sc-accent)"
                                : "var(--sc-line)",
                          }}
                          title={`${look.name} (OKLab contrast-guarded)`}
                        >
                          <div className="h-7 w-full" style={{ background: look.previewCss }} />
                          <div
                            className="px-1.5 py-1 text-[10px] font-semibold truncate"
                            style={{ color: "var(--sc-ink-2)" }}
                          >
                            {look.name}
                          </div>
                        </button>
                      ))}
                    </div>
                  </SectionTray>
                </>
              )}

              {/* Live Asynchronous Worker Style Strip + Candy Jar Trigger */}
              <SectionTray
                title="Style Presets"
                right={
                  <button
                    type="button"
                    onClick={() => setGalleryOpen(true)}
                    className="text-[11px] font-semibold"
                    style={{ color: "var(--sc-accent-text)" }}
                  >
                    All ({STYLE_PRESETS.length}) →
                  </button>
                }
              >
                <div className="grid grid-cols-3 gap-1.5">
                  {quickStyles.map((st, idx) => {
                    const active = scene.meta.stylePresetId === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          const f = st.patch.background?.fill;
                          if (f && f.kind === "image") void preloadBackgroundAsset(f.assetId);
                          const fr = st.patch.card?.frame?.id;
                          if (fr && fr.startsWith("hw:")) void preloadHardwareAssets(fr);
                          applyStyle(st.patch, st.id);
                        }}
                        className="rounded-lg overflow-hidden border transition-all hover:scale-[1.03]"
                        style={{
                          borderColor: active ? "var(--sc-accent)" : "var(--sc-line)",
                          boxShadow: active ? "0 0 0 2px var(--sc-accent-soft)" : "none",
                        }}
                        title={st.description}
                      >
                        <div className="aspect-[4/3] w-full">
                          <StyleThumb
                            styleKey={st.id}
                            patch={st.patch}
                            aspect={[4, 3]}
                            target={96}
                            priority={10 - idx}
                          />
                        </div>
                        <div
                          className="px-1 py-1 text-[9.5px] font-semibold truncate text-center"
                          style={{ background: "var(--sc-surface)", color: "var(--sc-ink-2)" }}
                        >
                          {st.name}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </SectionTray>

              {/* Editorial Headline & Subhead Caption Controls */}
              <CaptionTray />

              {/* Spacing, Corner Radius, Squircle Smoothing & Card Scale */}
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

              {/* Fit Mode, 9-Point Edge Anchor & Bleed Controls */}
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

              {/* Multi-Layer Elevation Shadows */}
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

              {/* Ghost Stack & Floor Reflection Depth Effects */}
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
                      className="accent-indigo-500 w-4 h-4"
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
                      className="accent-indigo-500 w-4 h-4"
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

          {/* =================================================================
              TAB 2: FRAME & 3D (Frames, Device Mockups & Perspective Stage)
             ================================================================= */}
          {leftTab === "frame3d" && (
            <>
              {/* Window Chrome, Vector Device & Photo Hardware Frame Picker */}
              <SectionTray
                title="Frames & Device Mockups"
                right={
                  scene.card.frame.id !== "none" && (
                    <button
                      type="button"
                      className="text-[11px] font-semibold"
                      style={{ color: "var(--sc-ink-3)" }}
                      onClick={() => setSceneField(["card", "frame", "id"], "none")}
                    >
                      Clear
                    </button>
                  )
                }
              >
                {/* Frame Family Sub-Tabs: UI Chrome | Vector Devices | Photo Mockups */}
                <div
                  className="grid grid-cols-3 gap-1 p-0.5 rounded-xl mb-2.5"
                  style={{ background: "var(--sc-well)", boxShadow: "var(--sc-shadow-well)" }}
                >
                  {(
                    [
                      { id: "ui", label: "UI & Chrome", icon: <Monitor size={11} /> },
                      { id: "vector", label: "Vector", icon: <Layers size={11} /> },
                      { id: "hardware", label: "Photo 3D", icon: <Smartphone size={11} /> },
                    ] as const
                  ).map((g) => {
                    const active = frameGroup === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setFrameGroup(g.id)}
                        className="py-1.5 px-1 rounded-lg text-[10.5px] font-semibold flex items-center justify-center gap-1 transition-all"
                        style={{
                          background: active ? "var(--sc-surface)" : "transparent",
                          boxShadow: active ? "var(--sc-shadow-raised)" : "none",
                          color: active ? "var(--sc-ink)" : "var(--sc-ink-3)",
                        }}
                      >
                        {g.icon}
                        <span>{g.label}</span>
                      </button>
                    );
                  })}
                </div>

                {frameGroup === "ui" && (
                  <div className="grid grid-cols-2 gap-1.5 mb-2.5">
                    {UI_FRAME_OPTIONS.map((f) => {
                      const active = scene.card.frame.id === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setSceneField(["card", "frame", "id"], f.id)}
                          className="px-2.5 py-2 rounded-lg text-xs font-semibold transition-all"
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
                )}

                {frameGroup === "vector" && (
                  <div className="grid grid-cols-3 gap-1.5 mb-2.5">
                    {VECTOR_DEVICE_OPTIONS.map((f) => {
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
                )}

                {frameGroup === "hardware" && (
                  <div className="grid grid-cols-2 gap-1.5 mb-2.5">
                    {HARDWARE_MOCKUPS.map((hw) => {
                      const active = scene.card.frame.id === hw.frameId;
                      return (
                        <button
                          key={hw.id}
                          type="button"
                          onClick={() => {
                            void preloadHardwareAssets(hw.frameId);
                            setSceneField(["card", "frame", "id"], hw.frameId);
                          }}
                          className="px-2 py-2 rounded-lg text-[11px] font-semibold text-left flex items-center justify-between gap-1.5 transition-all"
                          style={{
                            background: active ? "var(--sc-ink)" : "var(--sc-well)",
                            color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                            border: active ? "1px solid var(--sc-ink)" : "1px solid var(--sc-line)",
                          }}
                        >
                          <span className="truncate">{hw.shortLabel}</span>
                          <span
                            className="text-[9px] uppercase px-1 py-0.5 rounded opacity-75"
                            style={{
                              background: active ? "rgba(255,255,255,0.16)" : "var(--sc-surface)",
                            }}
                          >
                            {hw.family}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Frame-specific options */}
                {scene.card.frame.id !== "none" && !isHardwareFrameId(scene.card.frame.id) && (
                  <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: "var(--sc-line)" }}>
                    <div className="grid grid-cols-3 gap-1">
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

                    {(scene.card.frame.id === "macos" || scene.card.frame.id === "browser") && (
                      <div className="space-y-2">
                        <label className="flex items-center justify-between text-xs cursor-pointer">
                          <span className="font-semibold" style={{ color: "var(--sc-ink-2)" }}>
                            Monochrome Lights
                          </span>
                          <input
                            type="checkbox"
                            checked={(scene.card.frame.lights ?? (scene.card.frame.monoLights ? "mono" : "color")) === "mono"}
                            onChange={(e) => {
                              const nextMono = e.target.checked;
                              updateScene((s) => ({
                                ...s,
                                card: {
                                  ...s.card,
                                  frame: {
                                    ...s.card.frame,
                                    lights: nextMono ? "mono" : "color",
                                    monoLights: nextMono,
                                  },
                                },
                              }));
                            }}
                            className="accent-indigo-500 w-4 h-4"
                          />
                        </label>

                        {scene.card.frame.id === "browser" && (
                          <Segmented
                            ariaLabel="Browser address bar style"
                            value={scene.card.frame.browserVariant ?? "safari"}
                            onChange={(v) => setSceneField(["card", "frame", "browserVariant"], v)}
                            options={[
                              { id: "safari", label: "Safari Pill" },
                              { id: "chrome", label: "Round Bar" },
                            ]}
                          />
                        )}

                        <div>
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
                            placeholder={scene.card.frame.id === "browser" ? "distridash.com" : "Untitled Window"}
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs outline-none"
                            style={{
                              background: "var(--sc-well)",
                              boxShadow: "var(--sc-shadow-well)",
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {(scene.card.frame.id === "phone" || scene.card.frame.id === "tablet") && (
                      <div className="space-y-2">
                        <Segmented
                          ariaLabel="Device orientation"
                          value={scene.card.frame.orientation ?? "auto"}
                          onChange={(v) =>
                            setSceneField(
                              ["card", "frame", "orientation"],
                              v === "auto" ? undefined : v,
                            )
                          }
                          options={[
                            { id: "auto", label: "Auto" },
                            { id: "portrait", label: "Portrait" },
                            { id: "landscape", label: "Landscape" },
                          ]}
                        />
                        <label className="flex items-center justify-between text-xs cursor-pointer">
                          <span className="font-semibold" style={{ color: "var(--sc-ink-2)" }}>
                            Camera Bezel Lens
                          </span>
                          <input
                            type="checkbox"
                            checked={scene.card.frame.camera !== false}
                            onChange={(e) =>
                              setSceneField(["card", "frame", "camera"], e.target.checked)
                            }
                            className="accent-indigo-500 w-4 h-4"
                          />
                        </label>
                      </div>
                    )}

                    {scene.card.frame.id === "canvas" && (
                      <div className="space-y-2">
                        <div>
                          <label
                            className="block text-[11px] font-semibold mb-1"
                            style={{ color: "var(--sc-ink-2)" }}
                          >
                            Canvas Frame Name
                          </label>
                          <input
                            type="text"
                            value={scene.card.frame.title ?? ""}
                            onChange={(e) =>
                              setSceneField(["card", "frame", "title"], e.target.value, {
                                coalesce: "frame-text",
                              })
                            }
                            placeholder="Frame 1"
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs outline-none"
                            style={{
                              background: "var(--sc-well)",
                              boxShadow: "var(--sc-shadow-well)",
                            }}
                          />
                        </div>
                        <label className="flex items-center justify-between text-xs cursor-pointer">
                          <span className="font-semibold" style={{ color: "var(--sc-ink-2)" }}>
                            Show Dimensions Pill
                          </span>
                          <input
                            type="checkbox"
                            checked={scene.card.frame.sizeTag !== false}
                            onChange={(e) =>
                              setSceneField(["card", "frame", "sizeTag"], e.target.checked)
                            }
                            className="accent-indigo-500 w-4 h-4"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {isHardwareFrameId(scene.card.frame.id) && (
                  <div className="pt-2 border-t space-y-2" style={{ borderColor: "var(--sc-line)" }}>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold" style={{ color: "var(--sc-ink-2)" }}>
                        Screen Fit
                      </span>
                      <div className="w-36">
                        <Segmented
                          ariaLabel="Hardware screen fit"
                          value={scene.card.frame.screenFit ?? "cover"}
                          onChange={(v) => setSceneField(["card", "frame", "screenFit"], v)}
                          options={[
                            { id: "cover", label: "Fill" },
                            { id: "contain", label: "Contain" },
                          ]}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </SectionTray>

              {/* 3D Perspective Tilt Joystick, Live Preview & Rotation Sliders */}
              <SectionTray
                title="Interactive 3D Stage"
                right={
                  (scene.card.tilt.rotateX !== 0 ||
                    scene.card.tilt.rotateY !== 0 ||
                    scene.card.tilt.rotateZ !== 0 ||
                    scene.card.transform.offsetX !== 0 ||
                    scene.card.transform.offsetY !== 0) && (
                    <button
                      type="button"
                      className="text-[11px] font-semibold"
                      style={{ color: "var(--sc-accent-text)" }}
                      onClick={() =>
                        updateScene((s) => ({
                          ...s,
                          card: {
                            ...s.card,
                            tilt: { rotateX: 0, rotateY: 0, rotateZ: 0, perspective: 3 },
                            transform: { scale: 1, offsetX: 0, offsetY: 0 },
                          },
                        }))
                      }
                    >
                      Reset All
                    </button>
                  )
                }
              >
                <div className="flex items-start gap-2.5 mb-2.5">
                  <TiltJoystick
                    size={104}
                    rotateX={scene.card.tilt.rotateX}
                    rotateY={scene.card.tilt.rotateY}
                    onChange={(rx, ry) =>
                      updateScene(
                        (s) => ({
                          ...s,
                          card: { ...s.card, tilt: { ...s.card.tilt, rotateX: rx, rotateY: ry } },
                        }),
                        { coalesce: "tilt-joy" },
                      )
                    }
                    onReset={() =>
                      updateScene((s) => ({
                        ...s,
                        card: { ...s.card, tilt: { ...s.card.tilt, rotateX: 0, rotateY: 0 } },
                      }))
                    }
                  />
                  <TransformPreview
                    rotateX={scene.card.tilt.rotateX}
                    rotateY={scene.card.tilt.rotateY}
                    rotateZ={scene.card.tilt.rotateZ}
                    perspective={scene.card.tilt.perspective}
                    offsetX={scene.card.transform.offsetX}
                    offsetY={scene.card.transform.offsetY}
                    scale={scene.card.transform.scale}
                    onChangeTilt={(rx, ry) =>
                      updateScene(
                        (s) => ({
                          ...s,
                          card: { ...s.card, tilt: { ...s.card.tilt, rotateX: rx, rotateY: ry } },
                        }),
                        { coalesce: "tilt-preview" },
                      )
                    }
                    onChangeOffset={(ox, oy) =>
                      updateScene(
                        (s) => ({
                          ...s,
                          card: {
                            ...s.card,
                            transform: { ...s.card.transform, offsetX: ox, offsetY: oy },
                          },
                        }),
                        { coalesce: "offset-preview" },
                      )
                    }
                  />
                </div>

                <div className="space-y-1 pt-2 border-t" style={{ borderColor: "var(--sc-line)" }}>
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

              {/* Curated One-Click 3D Camera Angle Presets */}
              <SectionTray title="3D Transform Presets">
                <TransformsGallery
                  currentTilt={scene.card.tilt}
                  onApply={(preset) =>
                    updateScene((s) => ({
                      ...s,
                      card: {
                        ...s.card,
                        tilt: { ...preset.tilt },
                        transform: {
                          scale: preset.scale ?? 1,
                          offsetX: preset.offsetX ?? 0,
                          offsetY: preset.offsetY ?? 0,
                        },
                      },
                    }))
                  }
                />
              </SectionTray>
            </>
          )}

          {/* =================================================================
              TAB 3: BACKGROUND (Shot Swatches, Presets, Gradient, Grain, Overlays)
             ================================================================= */}
          {leftTab === "background" && (
            <>
              {/* Shot-Matched OKLCH Palette Swatches */}
              <SectionTray title="Matched to Your Shot">
                <div className="grid grid-cols-6 gap-1.5">
                  {autoPaletteSwatches.map((sw, idx) => {
                    const active = activeBgFillJson === JSON.stringify(sw.fill);
                    const css =
                      sw.fill.kind === "linear"
                        ? `linear-gradient(${sw.fill.angle}deg, ${sw.fill.stops.map((s) => s.color).join(", ")})`
                        : sw.fill.kind === "radial"
                          ? `radial-gradient(${sw.fill.stops.map((s) => s.color).join(", ")})`
                          : sw.fill.kind === "mesh"
                            ? `radial-gradient(at 20% 20%, ${sw.fill.points[0]?.color ?? sw.fill.base}, ${sw.fill.points[1]?.color ?? sw.fill.base})`
                            : "var(--sc-well)";
                    return (
                      <button
                        key={idx}
                        type="button"
                        title={sw.label}
                        onClick={() => setSceneField(["background", "fill"], sw.fill)}
                        className="aspect-square rounded-lg transition-transform hover:scale-105"
                        style={{
                          background: css,
                          boxShadow: active ? "var(--sc-selected-ring)" : "var(--sc-shadow-swatch)",
                        }}
                      />
                    );
                  })}
                </div>
              </SectionTray>

              {/* Categorized Studio Backdrops & Custom Wallpaper Upload */}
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
                    const active = activeBgFillJson === JSON.stringify(bg.fill);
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

                {/* Custom Background Image Wallpaper Upload */}
                <div className="mt-3 pt-2.5 border-t flex items-center justify-between gap-2" style={{ borderColor: "var(--sc-line)" }}>
                  <button
                    type="button"
                    onClick={() =>
                      openFilesPicker(async (files) => {
                        const f = files[0];
                        if (!f) return;
                        try {
                          const loaded = await ingestBlobAsset(f, f.name);
                          setSceneField(["background", "fill"], {
                            kind: "image",
                            assetId: loaded.id,
                            fit: "cover",
                          });
                          useStudioStore.setState((s) => ({ assetsVersion: s.assetsVersion + 1 }));
                          pushToast("Applied custom background image", "success");
                        } catch (err) {
                          pushToast(
                            err instanceof Error ? err.message : "Could not load wallpaper image.",
                            "danger",
                          );
                        }
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors hover:border-indigo-400"
                    style={{
                      background: "var(--sc-well)",
                      borderColor: "var(--sc-line-strong)",
                      color: "var(--sc-ink)",
                    }}
                  >
                    <ImagePlus size={12} />
                    Custom Wallpaper…
                  </button>
                  {scene.background.fill.kind === "image" && (
                    <div className="flex items-center gap-1">
                      {(["cover", "contain"] as const).map((fitMode) => {
                        const curFit =
                          scene.background.fill.kind === "image" ? scene.background.fill.fit ?? "cover" : "cover";
                        return (
                          <button
                            key={fitMode}
                            type="button"
                            onClick={() => setSceneField(["background", "fill", "fit"], fitMode)}
                            className="px-2 py-1 rounded-md text-[10px] font-semibold capitalize"
                            style={{
                              background: curFit === fitMode ? "var(--sc-ink)" : "var(--sc-well)",
                              color: curFit === fitMode ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                            }}
                          >
                            {fitMode}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </SectionTray>

              {/* Custom Multi-Stop Linear/Radial/Conic & Mesh Gradient Builder */}
              <SectionTray title="Custom Gradient & Mesh" defaultOpen={false}>
                <GradientEditor fill={scene.background.fill} palette={activePalette} />
              </SectionTray>

              {/* Film Grain, Background Blur, Geometric Patterns & Surface Textures */}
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

              {/* Optical Leaf / Window / Shadow WebP Overlays */}
              <SectionTray title="Optical Shadow Overlays" defaultOpen={false}>
                <div className="grid grid-cols-4 gap-1.5 max-h-44 overflow-y-auto p-0.5 mb-2.5">
                  <button
                    type="button"
                    onClick={() => setSceneField(["background", "overlay"], null)}
                    className="aspect-[4/3] rounded-lg text-[10px] font-semibold flex items-center justify-center"
                    style={{
                      background: !scene.background.overlay ? "var(--sc-ink)" : "var(--sc-well)",
                      color: !scene.background.overlay ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                    }}
                  >
                    None
                  </button>
                  {OVERLAY_SHADOW_PRESETS.map((ov) => {
                    const active = scene.background.overlay?.id === ov.id;
                    return (
                      <button
                        key={ov.id}
                        type="button"
                        title={ov.label}
                        onClick={() => {
                          void preloadOverlayAsset(ov.id);
                          setSceneField(["background", "overlay"], {
                            id: ov.id,
                            opacity: scene.background.overlay?.opacity ?? 0.45,
                            rotation: scene.background.overlay?.rotation ?? 0,
                            flipX: scene.background.overlay?.flipX ?? false,
                            flipY: scene.background.overlay?.flipY ?? false,
                          });
                        }}
                        className="aspect-[4/3] rounded-lg overflow-hidden relative"
                        style={{
                          background: "#f2ebe2",
                          boxShadow: active ? "var(--sc-selected-ring)" : "var(--sc-shadow-swatch)",
                        }}
                      >
                        <img
                          src={ov.src}
                          alt={ov.label}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>

                {scene.background.overlay && (
                  <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: "var(--sc-line)" }}>
                    <CandySlider
                      label="Strength"
                      value={Math.round(scene.background.overlay.opacity * 100)}
                      min={10}
                      max={95}
                      step={5}
                      unit="%"
                      onChange={(v) =>
                        setSceneField(
                          ["background", "overlay", "opacity"],
                          v / 100,
                          { coalesce: "ov-op" },
                        )
                      }
                    />
                    <CandySlider
                      label="Rotate"
                      value={scene.background.overlay.rotation ?? 0}
                      min={-180}
                      max={180}
                      step={5}
                      unit="°"
                      onChange={(v) =>
                        setSceneField(
                          ["background", "overlay", "rotation"],
                          v,
                          { coalesce: "ov-rot" },
                        )
                      }
                    />
                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setSceneField(
                            ["background", "overlay", "flipX"],
                            !scene.background.overlay?.flipX,
                          )
                        }
                        className="py-1 rounded-md text-[11px] font-semibold"
                        style={{
                          background: scene.background.overlay.flipX ? "var(--sc-ink)" : "var(--sc-well)",
                          color: scene.background.overlay.flipX ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                        }}
                      >
                        Flip Horiz
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSceneField(
                            ["background", "overlay", "flipY"],
                            !scene.background.overlay?.flipY,
                          )
                        }
                        className="py-1 rounded-md text-[11px] font-semibold"
                        style={{
                          background: scene.background.overlay.flipY ? "var(--sc-ink)" : "var(--sc-well)",
                          color: scene.background.overlay.flipY ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                        }}
                      >
                        Flip Vert
                      </button>
                    </div>
                  </div>
                )}
              </SectionTray>

              {/* Outer Output Canvas Corner Rounding */}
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

          {/* =================================================================
              TAB 4: ADJUST / ENHANCE (Image Filters, Border/Inset & Watermark)
             ================================================================= */}
          {leftTab === "enhance" && (
            <>
              {/* Non-Destructive Card Image Filters */}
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

              {/* Card Stroke Border & Edge-Matched Inset Mat */}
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
                {scene.card.inset.width > 0 && (
                  <div className="grid grid-cols-3 gap-1 pt-2">
                    {(
                      [
                        { id: "auto", label: "Auto Edge" },
                        { id: "#ffffff", label: "Pure White" },
                        { id: "#16161a", label: "Ink Black" },
                      ] as const
                    ).map((opt) => {
                      const active = scene.card.inset.color === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSceneField(["card", "inset", "color"], opt.id)}
                          className="py-1 rounded-md text-[10.5px] font-semibold"
                          style={{
                            background: active ? "var(--sc-ink)" : "var(--sc-well)",
                            color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </SectionTray>

              {/* Subtle Corner Attribution Watermark Configuration */}
              <SectionTray title="Export Credit">
                <div className="space-y-2.5">
                  <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                    <span style={{ color: "var(--sc-ink-2)" }}>Show subtle corner link</span>
                    <input
                      type="checkbox"
                      checked={Boolean(scene.canvas.watermark?.enabled)}
                      onChange={(e) =>
                        setSceneField(["canvas", "watermark", "enabled"], e.target.checked)
                      }
                      className="accent-indigo-500 w-4 h-4"
                    />
                  </label>

                  {scene.canvas.watermark?.enabled && (
                    <div className="space-y-2 pt-1.5 border-t" style={{ borderColor: "var(--sc-line)" }}>
                      <label className="block space-y-1">
                        <span className="text-[10px] font-medium" style={{ color: "var(--sc-ink-3)" }}>
                          Corner Label
                        </span>
                        <input
                          type="text"
                          value={scene.canvas.watermark.text ?? "distridash.com/tools"}
                          onChange={(e) =>
                            setSceneField(["canvas", "watermark", "text"], e.target.value, {
                              coalesce: "wm-text",
                            })
                          }
                          placeholder="distridash.com"
                          className="w-full rounded-lg border px-2.5 py-1 text-xs"
                          style={{
                            background: "var(--sc-well)",
                            borderColor: "var(--sc-line)",
                            color: "var(--sc-ink)",
                          }}
                        />
                      </label>

                      <div>
                        <div className="text-[10px] font-medium mb-1" style={{ color: "var(--sc-ink-3)" }}>
                          Corner Position
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {(
                            [
                              { id: "top-left", label: "Top Left" },
                              { id: "top-right", label: "Top Right" },
                              { id: "bottom-left", label: "Bottom Left" },
                              { id: "bottom-right", label: "Bottom Right" },
                            ] as const
                          ).map((pos) => {
                            const active = (scene.canvas.watermark?.position ?? "bottom-right") === pos.id;
                            return (
                              <button
                                key={pos.id}
                                type="button"
                                onClick={() =>
                                  setSceneField(["canvas", "watermark", "position"], pos.id)
                                }
                                className="py-1 px-2 rounded-md text-[10.5px] font-semibold"
                                style={{
                                  background: active ? "var(--sc-ink)" : "var(--sc-well)",
                                  color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                                }}
                              >
                                {pos.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <CandySlider
                        label="Opacity"
                        value={Math.round((scene.canvas.watermark.opacity ?? 0.65) * 100)}
                        min={15}
                        max={100}
                        step={5}
                        unit="%"
                        onChange={(v) =>
                          setSceneField(["canvas", "watermark", "opacity"], v / 100, {
                            coalesce: "wm-opacity",
                          })
                        }
                      />
                    </div>
                  )}
                </div>
              </SectionTray>
            </>
          )}
        </div>
      </div>

      {/* Permanent Left-Rail Footer: DistriDash Attribution Card */}
      <CropModal open={cropOpen} onClose={() => setCropOpen(false)} />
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

/**
 * Structural `<aside>` container for the left inspector rail (`LeftRailContent`).
 */
export function LeftRail() {
  return (
    <aside className="left-rail" aria-label="Studio Controls">
      <LeftRailContent />
    </aside>
  );
}
