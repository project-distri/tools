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
import { InspectorCard, SegmentedPill, TactileSlider } from "./ui/StudioControls";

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
      <InspectorCard title="Webcam Tile &amp; Auto-Shrink">
        <SegmentedPill<"circle" | "squircle" | "rect">
          ariaLabel="Webcam shape"
          value={appearance.webcamShape}
          onChange={(webcamShape) => onPatchAppearance({ webcamShape })}
          options={[
            { id: "circle", label: "Circle" },
            { id: "squircle", label: "Squircle" },
            { id: "rect", label: "Rounded" },
          ]}
        />

        <TactileSlider
          label="Tile Size"
          min={0.1}
          max={0.4}
          step={0.01}
          value={appearance.webcamSize}
          formatValue={(v) => `${Math.round(v * 100)}%`}
          onChange={(val, dragging) =>
            onPatchAppearance({ webcamSize: val }, { coalesce: dragging })
          }
        />
      </InspectorCard>

      <InspectorCard
        title="AI Cutout &amp; Bokeh"
        action={
          <span
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
            style={{ background: "var(--rs-well)", color: "var(--rs-ink-3)" }}
          >
            <Sparkles size={10} className="text-indigo-400" />
            {mode === "off"
              ? "0% CPU"
              : effectStatus.modelCachedOffline
                ? "Offline Cached"
                : "30 Hz AI"}
          </span>
        }
      >
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: "off", label: "Off (Original)" },
              { id: "bokeh", label: "Soft Bokeh" },
              { id: "cutout", label: "Transparent" },
              { id: "backdrop", label: "Custom Backdrop" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onPatchAppearance({ webcamCutoutMode: item.id })}
              className="rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition"
              style={{
                background: mode === item.id ? "var(--rs-grad-candy)" : "var(--rs-well)",
                color: mode === item.id ? "#ffffff" : "var(--rs-ink-2)",
                boxShadow:
                  mode === item.id ? "var(--rs-shadow-candy)" : "var(--rs-shadow-well)",
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        {mode === "bokeh" && (
          <TactileSlider
            label="Bokeh Blur"
            min={0.15}
            max={1}
            step={0.05}
            value={appearance.webcamBokehStrength}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(val, dragging) =>
              onPatchAppearance({ webcamBokehStrength: val }, { coalesce: dragging })
            }
          />
        )}

        {mode === "backdrop" && (
          <div>
            <div className="mb-1.5 text-[11px] font-semibold" style={{ color: "var(--rs-ink-2)" }}>
              Webcam Backdrop
            </div>
            <div className="grid grid-cols-4 gap-2">
              {BACKDROP_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label="Select webcam backdrop"
                  onClick={() => onPatchAppearance({ webcamBackdropColor: swatch })}
                  className="h-7 rounded-lg transition-transform hover:scale-105"
                  style={{
                    background: swatch,
                    boxShadow:
                      appearance.webcamBackdropColor === swatch
                        ? "0 0 0 2px var(--rs-surface), 0 0 0 4px var(--rs-accent)"
                        : "inset 0 1px 0 rgba(255,255,255,0.2)",
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {(mode !== "off" || advanced) && (
          <TactileSlider
            label="Edge Softness"
            min={0}
            max={1}
            step={0.05}
            value={appearance.webcamEdgeSoftness}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(val, dragging) =>
              onPatchAppearance({ webcamEdgeSoftness: val }, { coalesce: dragging })
            }
          />
        )}

        <p className="text-[10.5px] leading-relaxed" style={{ color: "var(--rs-ink-3)" }}>
          No green screen needed — guided filter hairline matting caches locally on first enable.
        </p>
      </InspectorCard>
    </div>
  );
}
