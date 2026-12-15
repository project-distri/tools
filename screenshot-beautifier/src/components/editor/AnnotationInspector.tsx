/**
 * Left-Rail Contextual Annotation, 5-Mode Privacy Redaction, Local OCR & Editorial Caption Controls
 *
 * Architectural Role:
 * Renders contextual property inspectors in the left control rail (`Design` tab) for the
 * currently selected stage markup or armed annotation tool, plus the `CaptionTray` editorial
 * headline/subhead controls.
 *
 * Supported Annotation Kinds & Behavior:
 * - `text`: Text content, font family (`ANNOTATION_FONTS`), size (`cu` canvas units), color, and pill backdrop.
 * - `arrow`: Head style (`triangle`, `open`, `dot`, `none`), Bezier curvature (`-100%..100%`), stroke width, color.
 * - `rect`: Highlight style (`outline`, `highlight`, `spotlight`, `fill`), corner radius, stroke width, color.
 * - `redact`: Irreversible 5-mode pixel redaction (`mosaic`, `blur`, `frosted`, `box`, `solid`) with
 *   `rectangle`/`ellipse` masks and 1-click local browser OCR secret scanning (`scanScreenshotSecrets`).
 *   Redactions bake directly into card pixels prior to 3D tilt/export so underlying pixels cannot leak.
 * - `step`: Numbered callout badge (`1..99`), diameter (`cu`), and color.
 * - `loupe`: Circular magnification lens (`1.4x..4.0x`), normalized radius (`6%..32%`), and border color.
 *
 * Primary Exports:
 * - `AnnotationInspectorTray`, `CaptionTray`
 */
import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CopyPlus,
  EyeOff,
  Loader2,
  ScanSearch,
  Sparkles,
  Trash2,
} from "lucide-react";
import { scanScreenshotSecrets } from "../../engine/input/ocrRedact";
import { DEFAULT_CAPTION } from "../../engine/layout/caption";
import { effectiveCrop } from "../../engine/layout/layout";
import { ANNOTATION_FONTS } from "../../engine/render/fonts";
import type { RedactStyle } from "../../engine/scene/types";
import { getLoadedAsset } from "../../state/assets";
import { useStudioStore } from "../../state/store";
import { CandySlider, SectionTray, Segmented } from "../ui/Controls";

/** Curated color swatches shared across text, arrow, highlight, solid redaction, step, and loupe inspectors. */
const ANN_SWATCHES = ["#ff4f7b", "#ffb020", "#10b981", "#3b82f6", "#8b5cf6", "#18181b", "#ffffff"];

/** Five irreversible pixel redaction algorithms evaluated on card pixels prior to 3D tilt. */
const REDACT_MODES: readonly { id: RedactStyle; label: string }[] = [
  { id: "mosaic", label: "Mosaic" },
  { id: "blur", label: "Blur" },
  { id: "frosted", label: "Frost" },
  { id: "box", label: "Avg Box" },
  { id: "solid", label: "Solid" },
];

/**
 * Contextual left-rail tray for editing selected annotations, running local OCR secret scanning,
 * and managing z-order/deletion across all markups on the active scene.
 * Renders `null` when no annotation is selected, `activeTool === "select"`, and no annotations exist.
 */
export function AnnotationInspectorTray() {
  const scene = useStudioStore((s) => s.scene);
  const selection = useStudioStore((s) => s.selection);
  const activeTool = useStudioStore((s) => s.activeTool);
  const setSelection = useStudioStore((s) => s.setSelection);
  const updateAnnotation = useStudioStore((s) => s.updateAnnotation);
  const deleteAnnotation = useStudioStore((s) => s.deleteAnnotation);
  const duplicateAnnotation = useStudioStore((s) => s.duplicateAnnotation);
  const reorderAnnotation = useStudioStore((s) => s.reorderAnnotation);
  const updateScene = useStudioStore((s) => s.updateScene);
  const pushToast = useStudioStore((s) => s.pushToast);

  const [scanningOcr, setScanningOcr] = useState(false);

  const selected = scene.annotations.find((a) => a.id === selection) ?? null;

  /**
   * Scan the active screenshot locally in a Web Worker for sensitive text (emails, IPs,
   * phone numbers, API tokens) and append mosaic `RedactAnnotation` overlays aligned to `effectiveCrop`.
   */
  const handleOcrScan = async () => {
    const c = scene.content;
    if (c.kind !== "image" || !c.assetId || scanningOcr) return;
    const loaded = getLoadedAsset(c.assetId);
    const img = loaded?.bitmap ?? loaded?.imgElement;
    if (!loaded || !img) {
      pushToast("Upload or select a screenshot first", "info");
      return;
    }

    setScanningOcr(true);
    pushToast("Scanning screenshot text privately via local OCR...", "info");
    try {
      // Map OCR bounding boxes against the currently visible crop rectangle so redactions align inside frames.
      const { crop } = effectiveCrop(c, { width: loaded.width, height: loaded.height }, scene.card.frame.id);
      const { annotations: found } = await scanScreenshotSecrets(
        img,
        loaded.width,
        loaded.height,
        crop,
        "mosaic",
      );
      if (found.length === 0) {
        pushToast("No emails, IPs, phones, or API tokens detected", "info");
      } else {
        updateScene((prev) => ({
          ...prev,
          annotations: [...prev.annotations, ...found],
        }));
        setSelection(found[0]!.id);
        pushToast(`Auto-redacted ${found.length} sensitive item${found.length > 1 ? "s" : ""}`, "success");
      }
    } catch {
      pushToast("OCR worker could not initialize in this browser context", "danger");
    } finally {
      setScanningOcr(false);
    }
  };

  if (!selected && activeTool === "select" && scene.annotations.length === 0) {
    return null;
  }

  return (
    <SectionTray
      title={
        selected
          ? `Selected ${selected.kind.charAt(0).toUpperCase() + selected.kind.slice(1)}`
          : activeTool !== "select"
            ? `${activeTool.charAt(0).toUpperCase() + activeTool.slice(1)} Tool Active`
            : `Markups (${scene.annotations.length})`
      }
      right={
        selected && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => reorderAnnotation(selected.id, "front")}
              className="p-1 rounded hover:bg-black/5"
              title="Bring forward"
              style={{ color: "var(--sc-ink-3)" }}
            >
              <ArrowUp size={12} />
            </button>
            <button
              type="button"
              onClick={() => reorderAnnotation(selected.id, "back")}
              className="p-1 rounded hover:bg-black/5"
              title="Send backward"
              style={{ color: "var(--sc-ink-3)" }}
            >
              <ArrowDown size={12} />
            </button>
            <button
              type="button"
              onClick={() => duplicateAnnotation(selected.id)}
              className="p-1 rounded hover:bg-black/5"
              title="Duplicate"
              style={{ color: "var(--sc-ink-2)" }}
            >
              <CopyPlus size={12} />
            </button>
            <button
              type="button"
              onClick={() => deleteAnnotation(selected.id)}
              className="p-1 rounded hover:bg-black/5 text-indigo-500"
              title="Delete (Del)"
            >
              <Trash2 size={12} />
            </button>
          </div>
        )
      }
    >
      {selected ? (
        <div className="space-y-2.5">
          {/* Anchor Binding (Card vs Full Canvas) for non-redact items */}
          {selected.kind !== "redact" && selected.kind !== "loupe" && (
            <Segmented
              ariaLabel="Annotation anchor"
              value={selected.anchor}
              onChange={(v) => updateAnnotation(selected.id, { anchor: v })}
              options={[
                { id: "content", label: "Pin to Card (3D)" },
                { id: "canvas", label: "Pin to Canvas" },
              ]}
            />
          )}

          {/* TEXT INSPECTOR */}
          {selected.kind === "text" && (
            <div className="space-y-2">
              <textarea
                rows={2}
                value={selected.text}
                onChange={(e) =>
                  updateAnnotation(selected.id, { text: e.target.value }, `txt:${selected.id}`)
                }
                className="w-full px-2.5 py-1.5 rounded-lg text-xs outline-none resize-none"
                style={{ background: "var(--sc-well)", boxShadow: "var(--sc-shadow-well)" }}
              />
              <div className="grid grid-cols-4 gap-1">
                {ANNOTATION_FONTS.map((f) => {
                  const active = selected.font === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => updateAnnotation(selected.id, { font: f.id })}
                      className="py-1 rounded-md text-[10.5px] font-semibold"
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
              <CandySlider
                label="Size"
                value={selected.size}
                min={14}
                max={120}
                step={2}
                unit="cu"
                onChange={(v) => updateAnnotation(selected.id, { size: v }, `sz:${selected.id}`)}
              />
              <ColorRow
                value={selected.color}
                onPick={(color) => updateAnnotation(selected.id, { color })}
              />
              <div className="flex items-center justify-between text-xs pt-0.5">
                <span style={{ color: "var(--sc-ink-2)" }}>Background Pill</span>
                <div className="flex gap-1">
                  {[
                    { id: null, label: "None" },
                    { id: "#fffcf7", label: "Cream" },
                    { id: "#1a1411", label: "Dark" },
                  ].map((b) => {
                    const on = (selected.background ?? null) === b.id;
                    return (
                      <button
                        key={b.label}
                        type="button"
                        onClick={() =>
                          updateAnnotation(selected.id, {
                            background: b.id,
                            color: b.id === "#1a1411" ? "#ffffff" : b.id === "#fffcf7" ? "#1a1411" : selected.color,
                          })
                        }
                        className="px-2 py-0.5 rounded text-[10.5px] font-semibold"
                        style={{
                          background: on ? "var(--sc-ink)" : "var(--sc-well)",
                          color: on ? "var(--sc-on-ink)" : "var(--sc-ink-3)",
                        }}
                      >
                        {b.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ARROW INSPECTOR */}
          {selected.kind === "arrow" && (
            <div className="space-y-2">
              <Segmented
                ariaLabel="Arrow tip"
                value={selected.head}
                onChange={(head) => updateAnnotation(selected.id, { head })}
                options={[
                  { id: "triangle", label: "Triangle" },
                  { id: "open", label: "Open" },
                  { id: "dot", label: "Dot" },
                  { id: "none", label: "Line" },
                ]}
              />
              <CandySlider
                label="Curve"
                value={Math.round(selected.curve * 100)}
                min={-100}
                max={100}
                step={5}
                unit="%"
                onChange={(v) =>
                  updateAnnotation(selected.id, { curve: v / 100 }, `crv:${selected.id}`)
                }
              />
              <CandySlider
                label="Width"
                value={selected.width}
                min={2}
                max={20}
                step={1}
                unit="cu"
                onChange={(v) => updateAnnotation(selected.id, { width: v }, `aw:${selected.id}`)}
              />
              <ColorRow
                value={selected.color}
                onPick={(color) => updateAnnotation(selected.id, { color })}
              />
            </div>
          )}

          {/* RECT / HIGHLIGHT / SPOTLIGHT INSPECTOR */}
          {selected.kind === "rect" && (
            <div className="space-y-2">
              <Segmented
                ariaLabel="Highlight style"
                value={selected.style}
                onChange={(style) => updateAnnotation(selected.id, { style })}
                options={[
                  { id: "outline", label: "Frame" },
                  { id: "highlight", label: "Marker" },
                  { id: "spotlight", label: "Spotlight" },
                  { id: "fill", label: "Fill" },
                ]}
              />
              <CandySlider
                label="Corner"
                value={selected.radius}
                min={0}
                max={40}
                step={2}
                unit="cu"
                onChange={(v) => updateAnnotation(selected.id, { radius: v }, `rr:${selected.id}`)}
              />
              {selected.style !== "spotlight" && (
                <>
                  <CandySlider
                    label="Stroke"
                    value={selected.width}
                    min={1}
                    max={18}
                    step={1}
                    unit="cu"
                    onChange={(v) => updateAnnotation(selected.id, { width: v }, `rw:${selected.id}`)}
                  />
                  <ColorRow
                    value={selected.color}
                    onPick={(color) => updateAnnotation(selected.id, { color })}
                  />
                </>
              )}
            </div>
          )}

          {/* 5-MODE IRREVERSIBLE REDACT INSPECTOR */}
          {selected.kind === "redact" && (
            <div className="space-y-2">
              <div className="grid grid-cols-5 gap-1">
                {REDACT_MODES.map((m) => {
                  const active = selected.mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => updateAnnotation(selected.id, { mode: m.id })}
                      className="py-1.5 rounded-md text-[10px] font-semibold"
                      style={{
                        background: active ? "var(--sc-ink)" : "var(--sc-well)",
                        color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                      }}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
              <Segmented
                ariaLabel="Redaction mask shape"
                value={selected.shape}
                onChange={(shape) => updateAnnotation(selected.id, { shape })}
                options={[
                  { id: "rectangle", label: "Rectangle" },
                  { id: "ellipse", label: "Ellipse" },
                ]}
              />
              {(selected.mode === "blur" || selected.mode === "mosaic" || selected.mode === "frosted") && (
                <CandySlider
                  label={selected.mode === "mosaic" ? "Block Size" : "Blur"}
                  value={selected.strength}
                  min={4}
                  max={44}
                  step={2}
                  unit="px"
                  onChange={(v) =>
                    updateAnnotation(selected.id, { strength: v }, `red:${selected.id}`)
                  }
                />
              )}
              {selected.mode === "solid" && (
                <ColorRow
                  value={selected.color ?? "#18181b"}
                  onPick={(color) => updateAnnotation(selected.id, { color })}
                />
              )}
              <p className="text-[10.5px]" style={{ color: "var(--sc-ink-3)" }}>
                Baked permanently into pixels before export &amp; 3D tilt — zero hidden text remains.
              </p>
            </div>
          )}

          {/* STEP BADGE INSPECTOR */}
          {selected.kind === "step" && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold" style={{ color: "var(--sc-ink-2)" }}>
                  Step #
                </span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={selected.number}
                  onChange={(e) =>
                    updateAnnotation(selected.id, { number: Math.max(1, Number(e.target.value) || 1) })
                  }
                  className="w-16 px-2 py-1 rounded-md text-xs font-mono outline-none"
                  style={{ background: "var(--sc-well)", boxShadow: "var(--sc-shadow-well)" }}
                />
              </div>
              <CandySlider
                label="Badge Size"
                value={selected.size}
                min={20}
                max={80}
                step={2}
                unit="cu"
                onChange={(v) => updateAnnotation(selected.id, { size: v }, `st:${selected.id}`)}
              />
              <ColorRow
                value={selected.color}
                onPick={(color) => updateAnnotation(selected.id, { color })}
              />
            </div>
          )}

          {/* ZOOM LOUPE INSPECTOR */}
          {selected.kind === "loupe" && (
            <div className="space-y-2">
              <CandySlider
                label="Zoom"
                value={selected.zoom}
                min={1.4}
                max={4.0}
                step={0.1}
                unit="×"
                onChange={(v) => updateAnnotation(selected.id, { zoom: v }, `lz:${selected.id}`)}
              />
              <CandySlider
                label="Radius"
                value={Math.round(selected.radius * 100)}
                min={6}
                max={32}
                step={1}
                unit="%"
                onChange={(v) =>
                  updateAnnotation(selected.id, { radius: v / 100 }, `lr:${selected.id}`)
                }
              />
              <ColorRow
                value={selected.borderColor}
                onPick={(borderColor) => updateAnnotation(selected.id, { borderColor })}
              />
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-[11px]" style={{ color: "var(--sc-ink-2)" }}>
            Click or drag directly on the canvas stage to place your{" "}
            <strong>{activeTool === "rect" ? "highlight" : activeTool}</strong>.
          </p>
          {activeTool === "redact" && (
            <button
              type="button"
              disabled={scanningOcr}
              onClick={() => void handleOcrScan()}
              className="btn btn-secondary w-full text-xs flex items-center justify-center gap-1.5"
            >
              {scanningOcr ? <Loader2 size={13} className="animate-spin" /> : <ScanSearch size={13} />}
              <span>{scanningOcr ? "Scanning Locally..." : "Auto-Redact Secrets (OCR)"}</span>
            </button>
          )}
        </div>
      )}

      {/* Annotations Layer Quick List */}
      {scene.annotations.length > 0 && (
        <div className="mt-2.5 pt-2 border-t space-y-1 max-h-36 overflow-y-auto" style={{ borderColor: "var(--sc-line)" }}>
          {scene.annotations.map((ann) => {
            const active = selection === ann.id;
            return (
              <div
                key={ann.id}
                onClick={() => setSelection(ann.id)}
                className="flex items-center justify-between px-2 py-1 rounded-lg text-[11px] cursor-pointer"
                style={{
                  background: active ? "var(--sc-ink)" : "var(--sc-well)",
                  color: active ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                }}
              >
                <span className="font-semibold truncate capitalize">
                  {ann.kind === "text"
                    ? `Text: ${ann.text.slice(0, 14) || "Empty"}`
                    : ann.kind === "step"
                      ? `Step #${ann.number}`
                      : ann.kind === "redact"
                        ? `Redact (${ann.mode})`
                        : ann.kind}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteAnnotation(ann.id);
                  }}
                  className="opacity-70 hover:opacity-100 p-0.5"
                  aria-label="Remove annotation"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Always expose quick 1-click OCR Secret Scan when working inside markups */}
      {selected?.kind === "redact" && (
        <button
          type="button"
          disabled={scanningOcr}
          onClick={() => void handleOcrScan()}
          className="btn btn-secondary w-full text-xs mt-2 flex items-center justify-center gap-1.5"
        >
          {scanningOcr ? <Loader2 size={13} className="animate-spin" /> : <EyeOff size={13} />}
          <span>{scanningOcr ? "Scanning Locally..." : "Auto-Scan Secrets (OCR)"}</span>
        </button>
      )}
    </SectionTray>
  );
}

/**
 * Editorial Headline & Subhead Block Tray positioned inside the Design tab.
 * Controls `scene.caption` (`enabled`, `headline`, `subhead`, `align`, `color`, `size`).
 */
export function CaptionTray() {
  const caption = useStudioStore((s) => s.scene.caption);
  const updateScene = useStudioStore((s) => s.updateScene);
  const active = caption ?? DEFAULT_CAPTION;
  const isOn = Boolean(caption?.enabled);

  const patchCaption = (partial: Partial<typeof active>, coalesce?: string) => {
    updateScene(
      (prev) => ({
        ...prev,
        caption: { ...(prev.caption ?? DEFAULT_CAPTION), ...partial },
      }),
      coalesce ? { coalesce } : undefined,
    );
  };

  return (
    <SectionTray
      title="Editorial Caption"
      defaultOpen={isOn}
      right={
        <input
          type="checkbox"
          checked={isOn}
          onChange={(e) => patchCaption({ enabled: e.target.checked })}
          aria-label="Toggle caption above screenshot"
          className="accent-indigo-500 w-4 h-4 cursor-pointer"
        />
      }
    >
      {isOn ? (
        <div className="space-y-2">
          <input
            type="text"
            value={active.headline}
            onChange={(e) => patchCaption({ headline: e.target.value }, "cap-h")}
            placeholder="Headline..."
            className="w-full px-2.5 py-1.5 rounded-lg text-xs font-semibold outline-none"
            style={{ background: "var(--sc-well)", boxShadow: "var(--sc-shadow-well)" }}
          />
          <input
            type="text"
            value={active.subhead}
            onChange={(e) => patchCaption({ subhead: e.target.value }, "cap-s")}
            placeholder="Subhead..."
            className="w-full px-2.5 py-1.5 rounded-lg text-xs outline-none"
            style={{ background: "var(--sc-well)", boxShadow: "var(--sc-shadow-well)" }}
          />
          <div className="grid grid-cols-2 gap-1.5">
            <Segmented
              ariaLabel="Caption alignment"
              value={active.align}
              onChange={(align) => patchCaption({ align })}
              options={[
                { id: "center", label: "Center" },
                { id: "left", label: "Left" },
              ]}
            />
            <Segmented
              ariaLabel="Caption color"
              value={active.color === "auto" ? "auto" : active.color === "#ffffff" ? "white" : "dark"}
              onChange={(v) =>
                patchCaption({ color: v === "auto" ? "auto" : v === "white" ? "#ffffff" : "#1a1411" })
              }
              options={[
                { id: "auto", label: "Auto" },
                { id: "white", label: "Light" },
                { id: "dark", label: "Dark" },
              ]}
            />
          </div>
          <CandySlider
            label="Text Scale"
            value={Math.round((active.size ?? 1) * 100)}
            min={65}
            max={145}
            step={5}
            unit="%"
            onChange={(v) => patchCaption({ size: v / 100 }, "cap-sz")}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => patchCaption({ enabled: true })}
          className="btn btn-secondary w-full text-xs flex items-center justify-center gap-1.5"
        >
          <Sparkles size={13} />
          <span>Add Launch Headline</span>
        </button>
      )}
    </SectionTray>
  );
}

/** Compact circular color swatch row shared across annotation property inspectors. */
function ColorRow({ value, onPick }: { value: string; onPick: (hex: string) => void }) {
  return (
    <div className="flex items-center gap-1.5 pt-0.5">
      {ANN_SWATCHES.map((hex) => {
        const active = value.toLowerCase() === hex.toLowerCase();
        return (
          <button
            key={hex}
            type="button"
            onClick={() => onPick(hex)}
            className="w-5 h-5 rounded-full border transition-transform hover:scale-110"
            style={{
              background: hex,
              borderColor: active ? "var(--sc-ink)" : "var(--sc-line-strong)",
              boxShadow: active ? "0 0 0 2px var(--sc-accent)" : "none",
            }}
            aria-label={`Color ${hex}`}
          />
        );
      })}
    </div>
  );
}
