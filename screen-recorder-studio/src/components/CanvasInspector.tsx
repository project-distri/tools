/**
 * @module components/CanvasInspector
 *
 * Left-rail tactile inspector controls for `Scene` and `Masks` tabs modeled after
 * DistriDash Screenshot Beautifier: canvas aspect framing, 1-click stage look presets,
 * curated mesh/solid/transparent wallpapers, card padding/squircle corners/shadow/motion-blur,
 * interactive 3D Tilt Joystick + miniature CSS-3D window preview (`TransformPreview`), categorized
 * 3D Transform Presets (`TransformsGallery`), and 4-corner homography privacy masks.
 */
import { EyeOff, Trash2 } from "lucide-react";
import {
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

interface SceneInspectorProps {
  appearance: CanvasAppearance;
  backendKind: string;
  onSetAspectRatio: (ratio: AspectRatio) => void;
  onPatchAppearance: (patch: Partial<CanvasAppearance>, opts?: { coalesce?: boolean }) => void;
}

export function SceneCanvasInspector({
  appearance,
  backendKind,
  onSetAspectRatio,
  onPatchAppearance,
}: SceneInspectorProps) {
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
      </InspectorCard>

      <InspectorCard title="Stage Looks">
        <div className="grid grid-cols-2 gap-1.5">
          {STUDIO_SCENE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onPatchAppearance(preset.patch)}
              className="rs-btn-ghost h-8 justify-start px-2.5 text-[11px] font-semibold"
            >
              {preset.label}
            </button>
          ))}
        </div>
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
      </InspectorCard>

      <InspectorCard title="Padding, Bezel &amp; Window">
        <div className="space-y-1">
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

interface MasksInspectorProps {
  masks: readonly MaskRegion[];
  selectedMaskId: string | null;
  playheadMs: number;
  totalDurationMs: number;
  onAddMask: (mode: MaskRegion["mode"]) => void;
  onSelectMask: (id: string) => void;
  onDeleteMask: (id: string) => void;
}

export function MasksInspectorPanel({
  masks,
  selectedMaskId,
  playheadMs,
  totalDurationMs,
  onAddMask,
  onSelectMask,
  onDeleteMask,
}: MasksInspectorProps) {
  return (
    <InspectorCard title="Privacy Masks &amp; Spotlight">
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
