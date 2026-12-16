/**
 * @module components/CameraEffectsControls
 *
 * Webcam tile styling & opt-in on-device AI segmentation inspector (`Off` / `Soft Bokeh` /
 * `Transparent Cutout` / `Backdrop`), shape/size sliders, blur strength, hairline edge softness,
 * and offline model cache badge.
 */
import { Sparkles } from "lucide-react";
import type { WebcamEffectStatus } from "../camera-ai/webcamEffectProcessor";
import type { CanvasAppearance } from "../schema/project";

interface CameraEffectsControlsProps {
  appearance: CanvasAppearance;
  advanced: boolean;
  effectStatus: WebcamEffectStatus;
  onPatchAppearance: (patch: Partial<CanvasAppearance>, opts?: { coalesce?: boolean }) => void;
}

const BACKDROP_SWATCHES = [
  "linear-gradient(135deg, #312e81 0%, #0f172a 100%)",
  "linear-gradient(135deg, #09090b 0%, #27272a 100%)",
  "linear-gradient(135deg, #065f46 0%, #0f172a 100%)",
  "linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%)",
] as const;

export function CameraEffectsControls({
  appearance,
  advanced,
  effectStatus,
  onPatchAppearance,
}: CameraEffectsControlsProps) {
  const mode = appearance.webcamCutoutMode;

  return (
    <div className="space-y-2.5">
      {/* Frame Shape & Scale */}
      <div className="rs-well rounded-xl p-3 space-y-2.5">
        <div className="font-semibold">Webcam Tile &amp; Auto-Shrink</div>
        <div className="grid grid-cols-3 gap-1.5">
          {(["circle", "squircle", "rect"] as const).map((shape) => (
            <button
              key={shape}
              type="button"
              onClick={() => onPatchAppearance({ webcamShape: shape })}
              className="rounded-lg py-1.5 text-[11px] font-medium capitalize"
              style={{
                background:
                  appearance.webcamShape === shape ? "var(--rs-accent)" : "var(--rs-surface)",
                color: appearance.webcamShape === shape ? "#fff" : "var(--rs-ink-2)",
                border: "1px solid var(--rs-border)",
              }}
            >
              {shape}
            </button>
          ))}
        </div>

        <div>
          <div className="mb-1 flex justify-between text-[11px]">
            <span>Bubble Size (auto-shrinks on zoom)</span>
            <span className="tabular-nums">{Math.round(appearance.webcamSize * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.1}
            max={0.4}
            step={0.01}
            value={appearance.webcamSize}
            onChange={(e) =>
              onPatchAppearance({ webcamSize: Number(e.target.value) }, { coalesce: true })
            }
            className="w-full accent-indigo-500"
          />
        </div>
      </div>

      {/* Opt-In Guided Cutout & Bokeh */}
      <div className="rs-well rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Sparkles size={13} className="text-indigo-400" />
            <span>AI Cutout &amp; Bokeh</span>
          </span>
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
            style={{ background: "var(--rs-surface)", color: "var(--rs-ink-3)" }}
          >
            {mode === "off"
              ? "0% CPU (Idle)"
              : effectStatus.modelCachedOffline
                ? "Offline Ready"
                : "256×144 @ 30Hz"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: "off", label: "Off (Original)" },
              { id: "bokeh", label: "Soft Bokeh" },
              { id: "cutout", label: "Transparent Cutout" },
              { id: "backdrop", label: "Custom Backdrop" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onPatchAppearance({ webcamCutoutMode: item.id })}
              className="rounded-lg px-2 py-1.5 text-[11px] font-medium"
              style={{
                background: mode === item.id ? "var(--rs-accent)" : "var(--rs-surface)",
                color: mode === item.id ? "#fff" : "var(--rs-ink-2)",
                border: "1px solid var(--rs-border)",
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        {mode === "bokeh" && (
          <div>
            <div className="mb-1 flex justify-between text-[11px]">
              <span>Bokeh Lens Blur</span>
              <span className="tabular-nums">{Math.round(appearance.webcamBokehStrength * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.15}
              max={1}
              step={0.05}
              value={appearance.webcamBokehStrength}
              onChange={(e) =>
                onPatchAppearance({ webcamBokehStrength: Number(e.target.value) }, { coalesce: true })
              }
              className="w-full accent-indigo-500"
            />
          </div>
        )}

        {mode === "backdrop" && (
          <div>
            <div className="mb-1 text-[11px] font-medium">Webcam Backdrop</div>
            <div className="grid grid-cols-4 gap-1.5">
              {BACKDROP_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label="Select webcam backdrop"
                  onClick={() => onPatchAppearance({ webcamBackdropColor: swatch })}
                  className="h-7 rounded-md"
                  style={{
                    background: swatch,
                    outline:
                      appearance.webcamBackdropColor === swatch
                        ? "2px solid var(--rs-ink)"
                        : "1px solid rgba(255,255,255,0.15)",
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {(mode !== "off" || advanced) && (
          <div>
            <div className="mb-1 flex justify-between text-[11px]">
              <span>Guided Hairline Softness</span>
              <span className="tabular-nums">{Math.round(appearance.webcamEdgeSoftness * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={appearance.webcamEdgeSoftness}
              onChange={(e) =>
                onPatchAppearance({ webcamEdgeSoftness: Number(e.target.value) }, { coalesce: true })
              }
              className="w-full accent-indigo-500"
            />
          </div>
        )}

        <p className="text-[10.5px] leading-relaxed" style={{ color: "var(--rs-ink-3)" }}>
          No green screen required: union-find speckle cleanup + motion-adaptive EMA (`0.18–0.90`)
          + color-guided hairline filtering caches lazily into offline PWA storage only when enabled.
        </p>
      </div>
    </div>
  );
}
