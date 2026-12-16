/**
 * @module components/ui/TransformsGallery
 *
 * Categorized 3D Orbit Angle Gallery (`Popular`, `Basic`, `Dramatic`, `Iso`) inspired directly
 * by DistriDash Screenshot Beautifier's `TransformsGallery`. Renders crisp 2-column CSS-3D
 * miniature window cards showing exact pitch/yaw angles synced 1:1 with the GPU compositor.
 */
import { useState } from "react";

export type TransformCategoryId = "popular" | "basic" | "dramatic" | "iso";

export interface VideoTransformPreset {
  id: string;
  label: string;
  category: TransformCategoryId;
  tiltXDeg: number;
  tiltYDeg: number;
}

const CATEGORIES: readonly { id: TransformCategoryId; label: string }[] = [
  { id: "popular", label: "Popular" },
  { id: "basic", label: "Basic" },
  { id: "dramatic", label: "Dramatic" },
  { id: "iso", label: "Iso" },
];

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

export function TransformsGallery({
  tiltXDeg,
  tiltYDeg,
  onApply,
}: {
  tiltXDeg: number;
  tiltYDeg: number;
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
                  transform: `rotateX(${-preset.tiltXDeg}deg) rotateY(${-preset.tiltYDeg}deg)`,
                }}
              >
                <div className="flex gap-0.5">
                  <span className="h-1 w-1 rounded-full bg-indigo-400" />
                  <span className="h-1 w-1 rounded-full bg-amber-400" />
                  <span className="h-1 w-1 rounded-full bg-emerald-400" />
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
