/**
 * @module components/CanvasInspector
 *
 * Left-rail tactile inspector controls for `Scene` and `Masks` tabs modeled after
 * DistriDash Screenshot Beautifier: canvas aspect framing, 1-click stage look presets,
 * curated mesh/solid/transparent wallpapers, card padding/squircle corners/shadow/motion-blur,
 * interactive 3D Tilt Joystick + miniature CSS-3D window preview (`TransformPreview`), categorized
 * 3D Transform Presets (`TransformsGallery`), and 4-corner homography privacy masks.
 *
 * Continuous scrubbers forward `dragging` into `onPatchAppearance(..., { coalesce: dragging })`
 * so live drags update the GPU canvas at 60fps while folding into a single undo entry on release.
 *
 * Exports: `SceneCanvasInspector`, `MasksInspectorPanel`.
 */
import { Crop, EyeOff, ImagePlus, SquareDashedMousePointer, Trash2 } from "lucide-react";
import { useRef } from "react";
import { isFullCropRect } from "../compositor/cropMath";
import {
  parseCssStopsForShader,
  STUDIO_BACKGROUND_PRESETS,
  STUDIO_SCENE_PRESETS,
} from "../compositor/presets";
import type { AspectRatio, CanvasAppearance, MaskRegion } from "../schema/project";
import {
  InspectorCard,
  SegmentedPill,
  TactileSlider,
  TactileSwitch,
} from "./ui/StudioControls";
import { TiltJoystick, TiltStagePreview } from "./ui/TiltJoystick";
import { TransformsGallery } from "./ui/TransformsGallery";

/** Props for {@link SceneCanvasInspector}. */
interface SceneInspectorProps {
  /** Current stage appearance settings stored in the project timeline. */
  appearance: CanvasAppearance;
  /** Active compositor backend label (`"webgpu"` | `"webgl2"` | `"canvas2d"`) shown as a badge. */
  backendKind: string;
  /** Whether the interactive full-frame crop overlay is active on stage. */
  cropEditingActive?: boolean;
  /** Toggles stage crop overlay mode. */
  onToggleCropEditing?: () => void;
  /** Updates the project's output aspect ratio and viewport framing. */
  onSetAspectRatio: (ratio: AspectRatio) => void;
  /** Applies a partial appearance update; `coalesce: true` folds drag frames into one undo step. */
  onPatchAppearance: (patch: Partial<CanvasAppearance>, opts?: { coalesce?: boolean }) => void;
}

/**
 * Left-rail inspector for the `"scene"` tab, organizing frame aspect ratio, stage look presets,
 * backdrop wallpapers, bezel/motion-blur sliders, window chrome, interactive 3D orbit controls,
 * and categorized 3D angle presets.
 */
export function SceneCanvasInspector({
  appearance,
  backendKind,
  cropEditingActive = false,
  onToggleCropEditing,
  onSetAspectRatio,
  onPatchAppearance,
}: SceneInspectorProps) {
  const bgFileRef = useRef<HTMLInputElement>(null);
  const [gradStart, gradEnd] = parseCssStopsForShader(appearance.backgroundValue);
  const solidHex = /^#[0-9a-fA-F]{6}$/.test(appearance.backgroundValue)
    ? appearance.backgroundValue
    : gradStart;

  const handleUploadBackdropImage = (file: File | undefined) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const maxDim = 1920;
      const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = c.toDataURL("image/jpeg", 0.86);
        onPatchAppearance({ backgroundType: "image", backgroundValue: dataUrl });
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  const isTilted =
    Math.round(appearance.tilt3dDeg.x) !== 0 || Math.round(appearance.tilt3dDeg.y) !== 0;

  return (
    <div className="space-y-3">
      <InspectorCard
        title="Canvas Frame"
        action={
          <span
            className="rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wide uppercase"
            style={{ background: "var(--rs-well)", color: "var(--rs-accent-text)" }}
          >
            {backendKind}
          </span>
        }
      >
        <SegmentedPill<AspectRatio>
          ariaLabel="Aspect ratio"
          value={appearance.aspectRatio}
          onChange={onSetAspectRatio}
          options={[
            { id: "16:9", label: "16:9" },
            { id: "9:16", label: "9:16" },
            { id: "1:1", label: "1:1" },
            { id: "4:5", label: "4:5" },
            { id: "21:9", label: "21:9" },
          ]}
        />
        {onToggleCropEditing && (
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleCropEditing}
              className={
                cropEditingActive
                  ? "rs-btn-primary flex-1 justify-center py-1.5 text-[11px]"
                  : "rs-btn-ghost flex-1 justify-center py-1.5 text-[11px]"
              }
            >
              <Crop size={12} />
              <span>
                {cropEditingActive
                  ? "Editing Source Crop..."
                  : isFullCropRect(appearance.cropRect)
                    ? "Crop Video Frame"
                    : `Cropped (${Math.round((appearance.cropRect?.w ?? 1) * 100)}% × ${Math.round((appearance.cropRect?.h ?? 1) * 100)}%)`}
              </span>
            </button>
            {!isFullCropRect(appearance.cropRect) && (
              <button
                type="button"
                onClick={() => onPatchAppearance({ cropRect: { x: 0, y: 0, w: 1, h: 1 } })}
                className="rs-btn-ghost px-2 py-1.5 text-[10.5px]"
                title="Reset source crop to full frame"
              >
                Reset
              </button>
            )}
          </div>
        )}
      </InspectorCard>

      <InspectorCard title="Stage Looks">
        <div className="grid grid-cols-3 gap-1.5">
          {STUDIO_SCENE_PRESETS.map((preset) => {
            const p = preset.patch;
            // Presets may omit fields they leave untouched; fall back to current values (or 0° tilt) when matching.
            const active =
              appearance.padding === (p.padding ?? appearance.padding) &&
              appearance.deviceFrame === (p.deviceFrame ?? appearance.deviceFrame) &&
              appearance.liquidGlassRim === (p.liquidGlassRim ?? appearance.liquidGlassRim) &&
              Math.round(appearance.tilt3dDeg.x) === Math.round(p.tilt3dDeg?.x ?? 0) &&
              Math.round(appearance.tilt3dDeg.y) === Math.round(p.tilt3dDeg?.y ?? 0);
            const rawBleed = p.padding === 0;
            const tx = p.tilt3dDeg?.x ?? 0;
            const ty = p.tilt3dDeg?.y ?? 0;

            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onPatchAppearance(preset.patch)}
                className="group overflow-hidden rounded-xl text-left transition-all"
                style={{
                  background: "var(--rs-well)",
                  border: active ? "1.5px solid var(--rs-accent)" : "1px solid var(--rs-border)",
                  boxShadow: active ? "0 0 0 2px var(--rs-accent-soft)" : "var(--rs-shadow-well)",
                }}
              >
                <div
                  className="flex h-11 w-full items-center justify-center overflow-hidden"
                  style={{ background: preset.previewBg, perspective: "180px" }}
                >
                  <div
                    className={
                      rawBleed
                        ? "h-full w-full flex flex-col justify-between p-1.5"
                        : "h-7 w-12 rounded-[5px] flex flex-col justify-between p-1"
                    }
                    style={{
                      background: "rgba(18, 20, 28, 0.92)",
                      border: p.liquidGlassRim
                        ? "1px solid rgba(255,255,255,0.45)"
                        : "1px solid rgba(255,255,255,0.16)",
                      boxShadow: "0 4px 10px rgba(0,0,0,0.42)",
                      // Negate tilt angles so CSS 3D (+Z toward viewer) matches GPU homography (+Z into screen).
                      transform: `rotateX(${-tx}deg) rotateY(${-ty}deg)`,
                    }}
                  >
                    <div className="flex gap-0.5">
                      <span className="h-1 w-1 rounded-full bg-[#ff5f57]" />
                      <span className="h-1 w-1 rounded-full bg-[#febc2e]" />
                      <span className="h-1 w-1 rounded-full bg-[#28c840]" />
                    </div>
                    <div className="h-1.5 w-full rounded-[2px] bg-white/15" />
                  </div>
                </div>
                <div
                  className="truncate px-1.5 py-1 text-center text-[10px] font-semibold"
                  style={{ color: active ? "var(--rs-accent-text)" : "var(--rs-ink-2)" }}
                >
                  {preset.label}
                </div>
              </button>
            );
          })}
        </div>

        <input
          ref={bgFileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            handleUploadBackdropImage(e.target.files?.[0]);
            e.currentTarget.value = "";
          }}
        />

        <div className="mt-2 grid grid-cols-3 gap-1.5">
          <label
            className="rs-well flex cursor-pointer items-center justify-between rounded-xl px-2 py-1.5 text-[10.5px] font-semibold"
            style={{ color: "var(--rs-ink-2)" }}
            title="Pick any solid background color"
          >
            <span>Solid</span>
            <input
              type="color"
              aria-label="Custom solid backdrop color"
              value={solidHex}
              onChange={(e) =>
                onPatchAppearance({
                  backgroundType: "solid",
                  backgroundValue: e.target.value,
                })
              }
              className="h-4 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
            />
          </label>

          <div
            className="rs-well flex items-center justify-between rounded-xl px-2 py-1.5 text-[10.5px] font-semibold"
            style={{ color: "var(--rs-ink-2)" }}
            title="Pick custom dual-stop gradient"
          >
            <span>Grad</span>
            <span className="inline-flex items-center gap-0.5">
              <input
                type="color"
                aria-label="Gradient start color"
                value={gradStart}
                onChange={(e) =>
                  onPatchAppearance({
                    backgroundType: "gradient",
                    backgroundValue: `linear-gradient(135deg, ${e.target.value} 0%, ${gradEnd} 100%)`,
                  })
                }
                className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <input
                type="color"
                aria-label="Gradient end color"
                value={gradEnd}
                onChange={(e) =>
                  onPatchAppearance({
                    backgroundType: "gradient",
                    backgroundValue: `linear-gradient(135deg, ${gradStart} 0%, ${e.target.value} 100%)`,
                  })
                }
                className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
              />
            </span>
          </div>

          <button
            type="button"
            onClick={() => bgFileRef.current?.click()}
            className="rs-btn-ghost justify-center py-1 text-[10.5px]"
            title="Upload a custom wallpaper image"
          >
            <ImagePlus size={12} />
            <span>Image</span>
          </button>
        </div>

        {appearance.backgroundType === "image" && appearance.backgroundValue && (
          <div className="mt-1.5">
            <TactileSlider
              label="Backdrop Blur"
              min={0}
              max={1}
              step={0.05}
              defaultValue={0}
              value={appearance.backgroundBlur ?? 0}
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onChange={(val, dragging) =>
                onPatchAppearance({ backgroundBlur: val }, { coalesce: dragging })
              }
            />
          </div>
        )}
      </InspectorCard>

      <InspectorCard
        title="Wallpaper &amp; Backdrop"
        action={
          <button
            type="button"
            onClick={() =>
              onPatchAppearance({ backgroundType: "transparent", backgroundValue: "transparent" })
            }
            className="text-[11px] font-semibold hover:underline"
            style={{ color: "var(--rs-ink-3)" }}
          >
            Transparent
          </button>
        }
      >
        <div className="grid grid-cols-4 gap-2">
          {STUDIO_BACKGROUND_PRESETS.map((bg) => {
            const active =
              appearance.backgroundType === bg.type && appearance.backgroundValue === bg.value;
            return (
              <button
                key={bg.id}
                type="button"
                title={bg.label}
                aria-label={bg.label}
                onClick={() =>
                  onPatchAppearance({
                    backgroundType: bg.type,
                    backgroundValue: bg.value,
                  })
                }
                className="h-8 rounded-xl transition-shadow"
                style={{
                  background: bg.value,
                  boxShadow: active
                    ? "0 0 0 2px var(--rs-surface), 0 0 0 4px var(--rs-accent)"
                    : "inset 0 0 0 1px rgba(255,255,255,0.16), 0 1px 3px rgba(0,0,0,0.25)",
                }}
              />
            );
          })}
        </div>

        <input
          ref={bgFileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            handleUploadBackdropImage(e.target.files?.[0]);
            e.currentTarget.value = "";
          }}
        />

        <div className="mt-2 grid grid-cols-3 gap-1.5">
          <label
            className="rs-well flex cursor-pointer items-center justify-between rounded-xl px-2 py-1.5 text-[10.5px] font-semibold"
            style={{ color: "var(--rs-ink-2)" }}
            title="Pick any solid background color"
          >
            <span>Solid</span>
            <input
              type="color"
              aria-label="Custom solid backdrop color"
              value={solidHex}
              onChange={(e) =>
                onPatchAppearance({
                  backgroundType: "solid",
                  backgroundValue: e.target.value,
                })
              }
              className="h-4 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
            />
          </label>

          <div
            className="rs-well flex items-center justify-between rounded-xl px-2 py-1.5 text-[10.5px] font-semibold"
            style={{ color: "var(--rs-ink-2)" }}
            title="Pick custom dual-stop gradient"
          >
            <span>Grad</span>
            <span className="inline-flex items-center gap-0.5">
              <input
                type="color"
                aria-label="Gradient start color"
                value={gradStart}
                onChange={(e) =>
                  onPatchAppearance({
                    backgroundType: "gradient",
                    backgroundValue: `linear-gradient(135deg, ${e.target.value} 0%, ${gradEnd} 100%)`,
                  })
                }
                className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <input
                type="color"
                aria-label="Gradient end color"
                value={gradEnd}
                onChange={(e) =>
                  onPatchAppearance({
                    backgroundType: "gradient",
                    backgroundValue: `linear-gradient(135deg, ${gradStart} 0%, ${e.target.value} 100%)`,
                  })
                }
                className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
              />
            </span>
          </div>

          <button
            type="button"
            onClick={() => bgFileRef.current?.click()}
            className="rs-btn-ghost justify-center py-1 text-[10.5px]"
            title="Upload a custom wallpaper image"
          >
            <ImagePlus size={12} />
            <span>Image</span>
          </button>
        </div>

        {appearance.backgroundType === "image" && appearance.backgroundValue && (
          <div className="mt-1.5">
            <TactileSlider
              label="Backdrop Blur"
              min={0}
              max={1}
              step={0.05}
              defaultValue={0}
              value={appearance.backgroundBlur ?? 0}
              formatValue={(v) => `${Math.round(v * 100)}%`}
              onChange={(val, dragging) =>
                onPatchAppearance({ backgroundBlur: val }, { coalesce: dragging })
              }
            />
          </div>
        )}
      </InspectorCard>

      <InspectorCard title="Padding, Bezel &amp; Window">
        <div className="space-y-1">
          {/* Forward `dragging` as `coalesce` so scrubbing doesn't flood the 3,000-entry undo stack. */}
          <TactileSlider
            label="Padding"
            min={0}
            max={0.22}
            step={0.01}
            value={appearance.padding}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(val, dragging) =>
              onPatchAppearance({ padding: val }, { coalesce: dragging })
            }
          />
          <TactileSlider
            label="Corners"
            min={0}
            max={40}
            step={1}
            value={appearance.cornerRadius}
            formatValue={(v) => `${Math.round(v)}px`}
            onChange={(val, dragging) =>
              onPatchAppearance({ cornerRadius: val }, { coalesce: dragging })
            }
          />
          <TactileSlider
            label="Shadow"
            min={0}
            max={1}
            step={0.05}
            value={appearance.shadowIntensity}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(val, dragging) =>
              onPatchAppearance({ shadowIntensity: val }, { coalesce: dragging })
            }
          />
          <TactileSlider
            label="Motion Blur"
            min={0}
            max={1}
            step={0.05}
            value={appearance.motionBlurAmount}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(val, dragging) =>
              onPatchAppearance({ motionBlurAmount: val }, { coalesce: dragging })
            }
          />
        </div>

        <div className="border-t pt-2" style={{ borderColor: "var(--rs-border)" }}>
          <TactileSwitch
            label="Liquid-Glass Rim"
            checked={appearance.liquidGlassRim}
            onChange={(checked) => onPatchAppearance({ liquidGlassRim: checked })}
          />
        </div>

        <SegmentedPill<"none" | "macos" | "browser">
          ariaLabel="Device window frame"
          value={appearance.deviceFrame}
          onChange={(deviceFrame) => onPatchAppearance({ deviceFrame })}
          options={[
            { id: "none", label: "No Frame" },
            { id: "macos", label: "macOS" },
            { id: "browser", label: "Browser" },
          ]}
        />
      </InspectorCard>

      <InspectorCard
        title="Interactive 3D Stage"
        action={
          isTilted ? (
            <button
              type="button"
              onClick={() => onPatchAppearance({ tilt3dDeg: { x: 0, y: 0 } })}
              className="text-[11px] font-semibold hover:underline"
              style={{ color: "var(--rs-accent-text)" }}
            >
              Reset
            </button>
          ) : undefined
        }
      >
        <div className="flex items-start gap-2.5 pb-1">
          <TiltJoystick
            size={104}
            tiltXDeg={appearance.tilt3dDeg.x}
            tiltYDeg={appearance.tilt3dDeg.y}
            maxAngle={25}
            onChange={(x, y, dragging) =>
              onPatchAppearance({ tilt3dDeg: { x, y } }, { coalesce: dragging })
            }
            onReset={() => onPatchAppearance({ tilt3dDeg: { x: 0, y: 0 } })}
          />
          <TiltStagePreview
            tiltXDeg={appearance.tilt3dDeg.x}
            tiltYDeg={appearance.tilt3dDeg.y}
            maxAngle={25}
            onChange={(x, y, dragging) =>
              onPatchAppearance({ tilt3dDeg: { x, y } }, { coalesce: dragging })
            }
            onReset={() => onPatchAppearance({ tilt3dDeg: { x: 0, y: 0 } })}
          />
        </div>

        <div className="space-y-1 border-t pt-2" style={{ borderColor: "var(--rs-border)" }}>
          <TactileSlider
            label="Pitch X"
            min={-25}
            max={25}
            step={1}
            value={appearance.tilt3dDeg.x}
            formatValue={(v) => `${Math.round(v)}°`}
            onChange={(val, dragging) =>
              onPatchAppearance(
                { tilt3dDeg: { ...appearance.tilt3dDeg, x: val } },
                { coalesce: dragging }
              )
            }
          />
          <TactileSlider
            label="Yaw Y"
            min={-25}
            max={25}
            step={1}
            value={appearance.tilt3dDeg.y}
            formatValue={(v) => `${Math.round(v)}°`}
            onChange={(val, dragging) =>
              onPatchAppearance(
                { tilt3dDeg: { ...appearance.tilt3dDeg, y: val } },
                { coalesce: dragging }
              )
            }
          />
        </div>
      </InspectorCard>

      <InspectorCard title="3D Transform Presets">
        <TransformsGallery
          tiltXDeg={appearance.tilt3dDeg.x}
          tiltYDeg={appearance.tilt3dDeg.y}
          onApply={(x, y) => onPatchAppearance({ tilt3dDeg: { x, y } })}
        />
      </InspectorCard>
    </div>
  );
}

/** Props for {@link MasksInspectorPanel}. */
interface MasksInspectorProps {
  /** Timeline privacy/spotlight mask regions currently in the project. */
  masks: readonly MaskRegion[];
  /** Currently selected mask ID (highlighted in both the inspector list and stage gimbal). */
  selectedMaskId: string | null;
  /** Current timeline playhead in milliseconds, shown for temporal context. */
  playheadMs: number;
  /** Total project timeline duration in milliseconds. */
  totalDurationMs: number;
  /** When non-null, dragging directly on stage creates a new mask of that mode. */
  drawMaskMode?: MaskRegion["mode"] | null;
  /** Arms or cancels drag-to-draw mask mode on stage. */
  onToggleDrawMaskMode?: (mode: MaskRegion["mode"] | null) => void;
  /** Inserts a new mask region anchored around the current playhead. */
  onAddMask: (mode: MaskRegion["mode"]) => void;
  /** Selects a mask region for editing on the stage gimbal overlay. */
  onSelectMask: (id: string) => void;
  /** Deletes a mask region by ID. */
  onDeleteMask: (id: string) => void;
}

/**
 * Left-rail inspector for the `"masks"` tab, providing 1-click or drag-to-draw mask creation
 * (`blur`, `pixelate`, `solid`, `highlight`) and a selectable list of active homography-locked masks.
 */
export function MasksInspectorPanel({
  masks,
  selectedMaskId,
  playheadMs,
  totalDurationMs,
  drawMaskMode = null,
  onToggleDrawMaskMode,
  onAddMask,
  onSelectMask,
  onDeleteMask,
}: MasksInspectorProps) {
  return (
    <InspectorCard title="Privacy Masks &amp; Spotlight">
      {onToggleDrawMaskMode && (
        <div className="mb-1.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onToggleDrawMaskMode(drawMaskMode ? null : "blur")}
            className={
              drawMaskMode
                ? "rs-btn-primary flex-1 justify-center py-1.5 text-[11px]"
                : "rs-btn-ghost flex-1 justify-center py-1.5 text-[11px]"
            }
          >
            <SquareDashedMousePointer size={12} />
            <span>
              {drawMaskMode ? `Drag Box on Stage (${drawMaskMode})...` : "Draw Mask Box on Video"}
            </span>
          </button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        {(["blur", "pixelate", "solid", "highlight"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => onAddMask(mode)}
            className="rs-btn-ghost h-8 justify-center text-[11px] capitalize"
          >
            + {mode}
          </button>
        ))}
      </div>
      <p className="text-[11px] leading-relaxed" style={{ color: "var(--rs-ink-3)" }}>
        Drag mask boxes &amp; corners directly on stage — homography locks masks to screen coordinates
        under zoom &amp; 3D tilt ({Math.round(playheadMs / 1000)}s /{" "}
        {Math.round(totalDurationMs / 1000)}s).
      </p>

      {masks.length > 0 && (
        <div className="space-y-1.5 pt-1">
          {masks.map((m) => (
            <div
              key={m.id}
              onClick={() => onSelectMask(m.id)}
              className="flex cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-[11px] transition"
              style={{
                background: selectedMaskId === m.id ? "var(--rs-accent-soft)" : "var(--rs-well)",
                boxShadow:
                  selectedMaskId === m.id
                    ? "inset 0 0 0 1px var(--rs-accent-border)"
                    : "var(--rs-shadow-well)",
              }}
            >
              <span className="inline-flex items-center gap-1.5 font-semibold capitalize">
                <EyeOff size={12} />
                {m.mode}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  // Prevent bubbling to the row click handler, which would select a mask as it's deleted.
                  e.stopPropagation();
                  onDeleteMask(m.id);
                }}
                title="Delete mask"
                className="opacity-70 hover:text-rose-400 hover:opacity-100"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </InspectorCard>
  );
}
