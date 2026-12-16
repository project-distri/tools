/**
 * @module components/CanvasInspector
 *
 * Interactive inspector controls for the `Scene` and `Masks` rail panels covering aspect
 * ratio presets, 1-click compositor look presets, curated mesh/solid/transparent backdrops +
 * custom hex/image backgrounds, L^4 squircle corners, drop shadow, motion blur, liquid-glass
 * rim, 3D orbit tilt, macOS/Browser chrome, and privacy mask creation/mode controls.
 */
import { EyeOff, Trash2 } from "lucide-react";
import {
  STUDIO_BACKGROUND_PRESETS,
  STUDIO_SCENE_PRESETS,
} from "../compositor/presets";
import type { AspectRatio, CanvasAppearance, MaskRegion } from "../schema/project";

interface SceneInspectorProps {
  appearance: CanvasAppearance;
  advanced: boolean;
  backendKind: string;
  onSetAspectRatio: (ratio: AspectRatio) => void;
  onPatchAppearance: (patch: Partial<CanvasAppearance>, opts?: { coalesce?: boolean }) => void;
}

export function SceneCanvasInspector({
  appearance,
  advanced,
  backendKind,
  onSetAspectRatio,
  onPatchAppearance,
}: SceneInspectorProps) {
  return (
    <div className="space-y-2.5">
      {/* Aspect Ratio */}
      <div className="rs-well rounded-xl p-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold">Frame &amp; Aspect Ratio</span>
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
            style={{ background: "var(--rs-surface)", color: "var(--rs-accent-text)" }}
          >
            {backendKind}
          </span>
        </div>
        <div className="mt-2 grid grid-cols-5 gap-1">
          {(["16:9", "9:16", "1:1", "4:5", "21:9"] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onSetAspectRatio(r)}
              className="rounded-lg py-1.5 text-[10.5px] font-semibold transition"
              style={{
                background: appearance.aspectRatio === r ? "var(--rs-accent)" : "var(--rs-surface)",
                color: appearance.aspectRatio === r ? "#ffffff" : "var(--rs-ink-2)",
                border: "1px solid var(--rs-border)",
              }}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Curated Scene Looks */}
      <div className="rs-well rounded-xl p-3 space-y-2">
        <div className="font-semibold">Quick Stage Looks</div>
        <div className="grid grid-cols-2 gap-1.5">
          {STUDIO_SCENE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onPatchAppearance(preset.patch)}
              className="rounded-lg px-2 py-1.5 text-[11px] font-medium transition hover:border-indigo-400"
              style={{
                background: "var(--rs-surface)",
                border: "1px solid var(--rs-border)",
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Backgrounds */}
      <div className="rs-well rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold">Backdrop Palette</span>
          <button
            type="button"
            onClick={() =>
              onPatchAppearance({ backgroundType: "transparent", backgroundValue: "transparent" })
            }
            className="text-[10.5px] underline"
            style={{ color: "var(--rs-ink-3)" }}
          >
            Transparent
          </button>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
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
                className="h-8 rounded-lg transition"
                style={{
                  background: bg.value,
                  outline: active ? "2px solid var(--rs-ink)" : "1px solid rgba(255,255,255,0.14)",
                }}
              />
            );
          })}
        </div>
      </div>

      {/* Padding, Squircle & Shadow Sliders */}
      <div className="rs-well rounded-xl p-3 space-y-2.5">
        <div>
          <div className="mb-1 flex justify-between text-[11px]">
            <span>Stage Padding</span>
            <span className="tabular-nums">{Math.round(appearance.padding * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={0.22}
            step={0.01}
            value={appearance.padding}
            onChange={(e) =>
              onPatchAppearance({ padding: Number(e.target.value) }, { coalesce: true })
            }
            className="w-full accent-indigo-500"
          />
        </div>

        <div>
          <div className="mb-1 flex justify-between text-[11px]">
            <span>L⁴ Squircle Corners</span>
            <span className="tabular-nums">{Math.round(appearance.cornerRadius)} px</span>
          </div>
          <input
            type="range"
            min={0}
            max={40}
            step={1}
            value={appearance.cornerRadius}
            onChange={(e) =>
              onPatchAppearance({ cornerRadius: Number(e.target.value) }, { coalesce: true })
            }
            className="w-full accent-indigo-500"
          />
        </div>

        <div>
          <div className="mb-1 flex justify-between text-[11px]">
            <span>Ambient Shadow</span>
            <span className="tabular-nums">{Math.round(appearance.shadowIntensity * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={appearance.shadowIntensity}
            onChange={(e) =>
              onPatchAppearance({ shadowIntensity: Number(e.target.value) }, { coalesce: true })
            }
            className="w-full accent-indigo-500"
          />
        </div>

        <div className="flex items-center justify-between pt-0.5">
          <span className="text-[11px] font-medium">Liquid-Glass Rim</span>
          <button
            type="button"
            role="switch"
            aria-checked={appearance.liquidGlassRim}
            onClick={() => onPatchAppearance({ liquidGlassRim: !appearance.liquidGlassRim })}
            className="rs-rec-toggle"
          >
            {appearance.liquidGlassRim ? "On" : "Off"}
          </button>
        </div>

        <div>
          <div className="mb-1 text-[11px] font-medium">Device Chrome</div>
          <div className="grid grid-cols-3 gap-1">
            {(["none", "macos", "browser"] as const).map((frame) => (
              <button
                key={frame}
                type="button"
                onClick={() => onPatchAppearance({ deviceFrame: frame })}
                className="rounded-lg py-1 text-[11px] capitalize"
                style={{
                  background:
                    appearance.deviceFrame === frame ? "var(--rs-accent)" : "var(--rs-surface)",
                  color: appearance.deviceFrame === frame ? "#fff" : "var(--rs-ink-2)",
                  border: "1px solid var(--rs-border)",
                }}
              >
                {frame}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 3D Orbit Tilt & Motion Blur */}
      <div className="rs-well rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold">3D Orbit Perspective</span>
          <button
            type="button"
            onClick={() => onPatchAppearance({ tilt3dDeg: { x: 0, y: 0 } })}
            className="text-[10.5px] underline"
            style={{ color: "var(--rs-ink-3)" }}
          >
            Reset
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[10.5px]">
            Tilt Y ({appearance.tilt3dDeg.y}°)
            <input
              type="range"
              min={-25}
              max={25}
              step={1}
              value={appearance.tilt3dDeg.y}
              onChange={(e) =>
                onPatchAppearance(
                  { tilt3dDeg: { ...appearance.tilt3dDeg, y: Number(e.target.value) } },
                  { coalesce: true }
                )
              }
              className="mt-1 w-full accent-indigo-500"
            />
          </label>
          <label className="text-[10.5px]">
            Tilt X ({appearance.tilt3dDeg.x}°)
            <input
              type="range"
              min={-25}
              max={25}
              step={1}
              value={appearance.tilt3dDeg.x}
              onChange={(e) =>
                onPatchAppearance(
                  { tilt3dDeg: { ...appearance.tilt3dDeg, x: Number(e.target.value) } },
                  { coalesce: true }
                )
              }
              className="mt-1 w-full accent-indigo-500"
            />
          </label>
        </div>
        {advanced && (
          <div className="pt-1">
            <div className="mb-1 flex justify-between text-[11px]">
              <span>Zoom/Pan Motion Blur</span>
              <span className="tabular-nums">{Math.round(appearance.motionBlurAmount * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={appearance.motionBlurAmount}
              onChange={(e) =>
                onPatchAppearance({ motionBlurAmount: Number(e.target.value) }, { coalesce: true })
              }
              className="w-full accent-indigo-500"
            />
          </div>
        )}
      </div>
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
    <div className="rs-well rounded-xl p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Privacy Masks &amp; Spotlight</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {(["blur", "pixelate", "solid", "highlight"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => onAddMask(mode)}
            className="rs-btn-ghost justify-center py-1.5 text-[11px] capitalize"
          >
            + {mode}
          </button>
        ))}
      </div>
      <p className="text-[10.5px] leading-relaxed" style={{ color: "var(--rs-ink-3)" }}>
        Drag mask boxes &amp; 4 corners directly on stage — Heckbert projective homography keeps
        masks pinned under zoom and 3D tilt (playhead {Math.round(playheadMs / 1000)}s /{" "}
        {Math.round(totalDurationMs / 1000)}s).
      </p>

      {masks.length > 0 && (
        <div className="space-y-1 pt-1">
          {masks.map((m) => (
            <div
              key={m.id}
              onClick={() => onSelectMask(m.id)}
              className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px]"
              style={{
                background: "var(--rs-surface)",
                border: `1px solid ${
                  selectedMaskId === m.id ? "var(--rs-accent)" : "var(--rs-border)"
                }`,
              }}
            >
              <span className="inline-flex items-center gap-1.5 capitalize">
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
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
