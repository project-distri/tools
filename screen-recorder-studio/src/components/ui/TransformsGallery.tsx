/**
 * @module components/ui/TransformsGallery
 *
 * Categorized 3D Orbit Angle Gallery (`Popular`, `Basic`, `Dramatic`, `Iso`) inspired directly
 * by DistriDash Screenshot Beautifier's `TransformsGallery`. Renders crisp 2-column CSS-3D
 * miniature window cards showing exact pitch/yaw angles synced 1:1 with `computeProjectedFootageQuad`
 * in the WebGPU / WebGL2 GPU compositor.
 *
 * Exports: `TransformCategoryId`, `VideoTransformPreset`, `VIDEO_TRANSFORM_PRESETS`, `TransformsGallery`.
 */
import { useState } from "react";

/** Filter tab identifiers organizing {@link VIDEO_TRANSFORM_PRESETS}. */
export type TransformCategoryId = "popular" | "basic" | "dramatic" | "iso";

/** Single 3D perspective orbit angle preset for the studio stage card. */
export interface VideoTransformPreset {
  /** Stable unique preset identifier. */
  id: string;
  /** Short card label displayed on the preset tile. */
  label: string;
  /** Category tab under which this preset appears. */
  category: TransformCategoryId;
  /** X-axis pitch angle in degrees (`[-25, 25]`; negative leans top back). */
  tiltXDeg: number;
  /** Y-axis yaw angle in degrees (`[-25, 25]`; negative turns card right). */
  tiltYDeg: number;
}

const CATEGORIES: readonly { id: TransformCategoryId; label: string }[] = [
  { id: "popular", label: "Popular" },
  { id: "basic", label: "Basic" },
  { id: "dramatic", label: "Dramatic" },
  { id: "iso", label: "Iso" },
];

/** Curated 3D pitch/yaw presets across `popular`, `basic`, `dramatic`, and `iso` categories. */
export const VIDEO_TRANSFORM_PRESETS: readonly VideoTransformPreset[] = [
  // Popular
  { id: "flat", label: "Flat", category: "popular", tiltXDeg: 0, tiltYDeg: 0 },
  { id: "saas-hero", label: "SaaS Hero", category: "popular", tiltXDeg: -8, tiltYDeg: -14 },
  { id: "product-shot", label: "Product Shot", category: "popular", tiltXDeg: -10, tiltYDeg: 14 },
  { id: "app-preview", label: "App Preview", category: "popular", tiltXDeg: -6, tiltYDeg: -18 },
  { id: "clean-desk", label: "Desk View", category: "popular", tiltXDeg: -13, tiltYDeg: 0 },
  { id: "launch-clip", label: "Launch Tilt", category: "popular", tiltXDeg: 10, tiltYDeg: -12 },

  // Basic
  { id: "yaw-left", label: "Turn Left", category: "basic", tiltXDeg: 0, tiltYDeg: 15 },
  { id: "yaw-right", label: "Turn Right", category: "basic", tiltXDeg: 0, tiltYDeg: -15 },
  { id: "pitch-back", label: "Lean Back", category: "basic", tiltXDeg: -14, tiltYDeg: 0 },
  { id: "pitch-fwd", label: "Lean Forward", category: "basic", tiltXDeg: 14, tiltYDeg: 0 },

  // Dramatic
  { id: "hero-right", label: "Hero Right", category: "dramatic", tiltXDeg: -14, tiltYDeg: -22 },
  { id: "hero-left", label: "Hero Left", category: "dramatic", tiltXDeg: -14, tiltYDeg: 22 },
  { id: "low-angle", label: "Low Stage", category: "dramatic", tiltXDeg: 18, tiltYDeg: -16 },
  { id: "deep-yaw", label: "Cinema Yaw", category: "dramatic", tiltXDeg: -8, tiltYDeg: -25 },

  // Iso
  { id: "iso-left", label: "Iso Left", category: "iso", tiltXDeg: -20, tiltYDeg: 22 },
  { id: "iso-right", label: "Iso Right", category: "iso", tiltXDeg: -20, tiltYDeg: -22 },
  { id: "table-top", label: "Table Top", category: "iso", tiltXDeg: -24, tiltYDeg: 0 },
  { id: "angled-deck", label: "Deck Shot", category: "iso", tiltXDeg: -17, tiltYDeg: -19 },
];

/**
 * Tabbed 2-column gallery of 3D tilt presets with live CSS-3D miniature window thumbnails.
 */
export function TransformsGallery({
  tiltXDeg,
  tiltYDeg,
  onApply,
}: {
  /** Current stage X-axis pitch angle in degrees for active-preset highlighting. */
  tiltXDeg: number;
  /** Current stage Y-axis yaw angle in degrees for active-preset highlighting. */
  tiltYDeg: number;
  /** Called with `(tiltXDeg, tiltYDeg)` when a preset card is clicked. */
  onApply: (tiltXDeg: number, tiltYDeg: number) => void;
}) {
  const [cat, setCat] = useState<TransformCategoryId>("popular");
  const visible = VIDEO_TRANSFORM_PRESETS.filter((p) => p.category === cat);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-4 gap-1">
        {CATEGORIES.map((c) => {
          const active = cat === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setCat(c.id)}
              className="rounded-md py-1 text-[10px] font-semibold transition-all"
              style={{
                background: active ? "var(--rs-ink)" : "var(--rs-well)",
                color: active ? "var(--rs-on-ink)" : "var(--rs-ink-3)",
              }}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {visible.map((preset) => {
          // Round current angles so continuous slider/joystick adjustments match integer presets cleanly.
          const active =
            Math.round(tiltXDeg) === preset.tiltXDeg &&
            Math.round(tiltYDeg) === preset.tiltYDeg;

          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApply(preset.tiltXDeg, preset.tiltYDeg)}
              className="group relative flex h-[58px] items-center justify-center overflow-hidden rounded-xl transition-all"
              style={{
                background: "var(--rs-well)",
                border: active ? "1.5px solid var(--rs-accent)" : "1px solid var(--rs-border)",
                boxShadow: active ? "0 0 0 2px var(--rs-accent-soft)" : "var(--rs-shadow-well)",
                perspective: "230px",
              }}
              title={`${preset.label} (X:${preset.tiltXDeg}° Y:${preset.tiltYDeg}°)`}
            >
              <div
                className="flex h-7 w-11 flex-col justify-between rounded-[4px] p-1 transition-transform"
                style={{
                  background: "var(--rs-surface)",
                  border: active
                    ? "1px solid var(--rs-accent)"
                    : "1px solid var(--rs-border-strong)",
                  boxShadow: "var(--rs-shadow-card-sm)",
                  // Negate angles because CSS +Z faces toward the viewer while GPU homography +Z points into the scene.
                  transform: `rotateX(${-preset.tiltXDeg}deg) rotateY(${-preset.tiltYDeg}deg)`,
                }}
              >
                <div className="flex gap-0.5">
                  <span className="h-1 w-1 rounded-full bg-[#ff5f57]" />
                  <span className="h-1 w-1 rounded-full bg-[#febc2e]" />
                  <span className="h-1 w-1 rounded-full bg-[#28c840]" />
                </div>
                <div
                  className="h-1.5 w-full rounded-[2px]"
                  style={{
                    background: active ? "var(--rs-accent-soft)" : "var(--rs-well)",
                  }}
                />
              </div>

              <span
                className="pointer-events-none absolute right-1.5 bottom-1 left-1.5 truncate text-center text-[9.5px] font-semibold"
                style={{
                  color: active ? "var(--rs-accent-text)" : "var(--rs-ink-3)",
                }}
              >
                {preset.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
