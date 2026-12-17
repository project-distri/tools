/**
 * @module components/CameraEffectsControls
 *
 * Webcam tile styling & opt-in on-device AI segmentation inspector (`Off` / `Soft Bokeh` /
 * `Transparent Cutout` / `Backdrop`), shape/size sliders, blur strength, hairline edge softness,
 * and offline model cache badge.
 */
import { Camera, Sparkles, Upload } from "lucide-react";
import { useRef } from "react";
import type { WebcamEffectStatus } from "../camera-ai/webcamEffectProcessor";
import { WEBCAM_ANCHOR_GRID } from "../compositor/webcamLayout";
import type { CanvasAppearance } from "../schema/project";
import {
  InspectorCard,
  SegmentedPill,
  TactileSlider,
  TactileSwitch,
} from "./ui/StudioControls";

interface CameraEffectsControlsProps {
  appearance: CanvasAppearance;
  effectStatus: WebcamEffectStatus;
  hasWebcam?: boolean;
  onUploadWebcam?: (file: File) => void;
  onRequestRecord?: () => void;
  onPatchAppearance: (patch: Partial<CanvasAppearance>, opts?: { coalesce?: boolean }) => void;
}

const BACKDROP_SWATCHES = [
  "linear-gradient(135deg, #312e81 0%, #0f172a 100%)",
  "linear-gradient(135deg, #09090b 0%, #27272a 100%)",
  "linear-gradient(135deg, #065f46 0%, #0f172a 100%)",
  "linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%)",
] as const;

/** Right-rail inspector card for webcam bubble layout, mirroring, upload, and AI background cutout modes. */
export function CameraEffectsControls({
  appearance,
  effectStatus,
  hasWebcam = false,
  onUploadWebcam,
  onRequestRecord,
  onPatchAppearance,
}: CameraEffectsControlsProps) {
  const mode = appearance.webcamCutoutMode;
  const camInputRef = useRef<HTMLInputElement>(null);
  const posX = appearance.webcamPosX ?? 1;
  const posY = appearance.webcamPosY ?? 1;

  return (
    <div className="space-y-2.5">
      <input
        ref={camInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && onUploadWebcam) onUploadWebcam(file);
          e.currentTarget.value = "";
        }}
      />

      {!hasWebcam && (
        <InspectorCard
          title="No Facecam Track"
          action={
            <span
              className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
              style={{ background: "var(--rs-well)", color: "var(--rs-ink-3)" }}
            >
              Empty
            </span>
          }
        >
          <p className="text-[11px] leading-relaxed" style={{ color: "var(--rs-ink-3)" }}>
            Enable Camera during capture or import an MP4/WebM facecam clip to composite a synchronized Picture-in-Picture bubble.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {onUploadWebcam && (
              <button
                type="button"
                onClick={() => camInputRef.current?.click()}
                className="rs-btn-primary flex-1 justify-center py-1.5 text-[11px]"
              >
                <Upload size={12} />
                <span>Import Facecam</span>
              </button>
            )}
            {onRequestRecord && (
              <button
                type="button"
                onClick={onRequestRecord}
                className="rs-btn-ghost flex-1 justify-center py-1.5 text-[11px]"
              >
                <Camera size={12} />
                <span>Record + Cam</span>
              </button>
            )}
          </div>
        </InspectorCard>
      )}

      <InspectorCard
        title="Webcam Tile &amp; Anchor"
        action={
          hasWebcam ? (
            <span
              className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
              style={{ background: "var(--rs-accent-soft)", color: "var(--rs-accent-text)" }}
            >
              Drag on Stage
            </span>
          ) : undefined
        }
      >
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

        <div className="flex items-center justify-between gap-3 pt-1">
          <div>
            <div className="text-[11px] font-semibold" style={{ color: "var(--rs-ink-2)" }}>
              Anchor Position
            </div>
            <div className="text-[10px]" style={{ color: "var(--rs-ink-3)" }}>
              Snap corner or drag directly
            </div>
          </div>
          <div
            className="rs-well grid grid-cols-3 gap-1 rounded-xl p-1.5"
            role="group"
            aria-label="Webcam anchor grid"
          >
            {WEBCAM_ANCHOR_GRID.map((cell) => {
              const active =
                Math.abs(posX - cell.x) < 0.08 && Math.abs(posY - cell.y) < 0.08;
              return (
                <button
                  key={cell.id}
                  type="button"
                  title={cell.label}
                  aria-label={cell.label}
                  onClick={() =>
                    onPatchAppearance({ webcamPosX: cell.x, webcamPosY: cell.y })
                  }
                  className="h-4 w-4 rounded-[5px] transition"
                  style={{
                    background: active ? "var(--rs-accent)" : "var(--rs-surface)",
                    boxShadow: active
                      ? "0 0 0 2px var(--rs-accent-soft)"
                      : "inset 0 0 0 1px rgba(255,255,255,0.12)",
                  }}
                />
              );
            })}
          </div>
        </div>

        <TactileSlider
          label="Tile Size"
          min={0.1}
          max={0.4}
          step={0.01}
          defaultValue={0.22}
          value={appearance.webcamSize}
          formatValue={(v) => `${Math.round(v * 100)}%`}
          onChange={(val, dragging) =>
            onPatchAppearance({ webcamSize: val }, { coalesce: dragging })
          }
        />

        <TactileSlider
          label="Edge Margin"
          min={0}
          max={64}
          step={2}
          defaultValue={24}
          value={appearance.webcamMarginPx ?? 24}
          formatValue={(v) => `${Math.round(v)}px`}
          onChange={(val, dragging) =>
            onPatchAppearance({ webcamMarginPx: val }, { coalesce: dragging })
          }
        />

        {appearance.webcamShape !== "circle" && (
          <TactileSlider
            label="Corner Curve"
            min={0.08}
            max={0.42}
            step={0.02}
            defaultValue={0.28}
            value={appearance.webcamRoundness ?? 0.28}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(val, dragging) =>
              onPatchAppearance({ webcamRoundness: val }, { coalesce: dragging })
            }
          />
        )}

        <TactileSwitch
          label="Mirror Horizontally"
          checked={appearance.webcamMirror ?? true}
          onChange={(webcamMirror) => onPatchAppearance({ webcamMirror })}
        />
        <TactileSwitch
          label="Shrink During Zooms"
          checked={appearance.webcamReactToZoom ?? true}
          onChange={(webcamReactToZoom) => onPatchAppearance({ webcamReactToZoom })}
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

        {mode !== "off" && (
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
