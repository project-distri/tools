/**
 * Categorized 3D Transform Presets Gallery
 *
 * Architectural Role:
 * Renders curated 3D projective tilt, scale, and offset presets organized by category
 * (`Popular`, `Basic`, `Dramatic`, `Iso`, `Float`) for the Frame & 3D left-rail inspector.
 * Selecting a preset maps directly to `CardStyle.tilt` (`Tilt3D`) and optional `CardStyle.transform`
 * (`scale`, `offsetX`, `offsetY`) coordinates evaluated by the scene homography layout engine.
 *
 * Primary Exports:
 * - `TransformCategoryId`, `TransformPresetItem`
 * - `TRANSFORM_CATEGORIES`, `TRANSFORM_PRESETS`
 * - `TransformsGalleryProps`, `TransformsGallery`
 */
import { useState } from "react";
import type { Tilt3D } from "../../engine/scene/types";

/** Tab identifiers partitioning curated 3D transform presets. */
export type TransformCategoryId = "popular" | "basic" | "dramatic" | "perspective" | "float";

/**
 * Single 3D perspective & offset preset definition shown in `TransformsGallery`.
 */
export interface TransformPresetItem {
  /** Unique preset key. */
  id: string;
  /** Short user-facing badge title. */
  label: string;
  /** Category tab membership. */
  category: TransformCategoryId;
  /** Target 3D Euler tilt angles and perspective intensity. */
  tilt: Tilt3D;
  /** Optional 2D uniform scale override (defaults to preserving or resetting scale). */
  scale?: number;
  /** Optional normalized horizontal card offset. */
  offsetX?: number;
  /** Optional normalized vertical card offset. */
  offsetY?: number;
}

/** Ordered category tabs displayed at the top of `TransformsGallery`. */
export const TRANSFORM_CATEGORIES: readonly { id: TransformCategoryId; label: string }[] = [
  { id: "popular", label: "Popular" },
  { id: "basic", label: "Basic" },
  { id: "dramatic", label: "Dramatic" },
  { id: "perspective", label: "Iso" },
  { id: "float", label: "Float" },
];

/** Curated catalog of 3D tilt, isometric, and floating offset presets. */
export const TRANSFORM_PRESETS: readonly TransformPresetItem[] = [
  // Popular
  {
    id: "flat",
    label: "Flat",
    category: "popular",
    tilt: { rotateX: 0, rotateY: 0, rotateZ: 0, perspective: 3 },
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },
  {
    id: "saas-hero",
    label: "SaaS Hero",
    category: "popular",
    tilt: { rotateX: 8, rotateY: -14, rotateZ: 2, perspective: 2.5 },
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },
  {
    id: "product-shot",
    label: "Product Shot",
    category: "popular",
    tilt: { rotateX: 10, rotateY: -18, rotateZ: -3, perspective: 2.4 },
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },
  {
    id: "app-preview",
    label: "App Preview",
    category: "popular",
    tilt: { rotateX: 6, rotateY: 16, rotateZ: 2, perspective: 2.5 },
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },
  {
    id: "clean-angle",
    label: "Clean Angle",
    category: "popular",
    tilt: { rotateX: 11, rotateY: -9, rotateZ: 0, perspective: 2.8 },
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },
  {
    id: "landing-page",
    label: "Landing Tilt",
    category: "popular",
    tilt: { rotateX: 14, rotateY: 0, rotateZ: 0, perspective: 2.2 },
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },

  // Basic
  {
    id: "tilt-left",
    label: "Tilt Left",
    category: "basic",
    tilt: { rotateX: 0, rotateY: -16, rotateZ: 0, perspective: 2.6 },
  },
  {
    id: "tilt-right",
    label: "Tilt Right",
    category: "basic",
    tilt: { rotateX: 0, rotateY: 16, rotateZ: 0, perspective: 2.6 },
  },
  {
    id: "lean-back",
    label: "Lean Back",
    category: "basic",
    tilt: { rotateX: -14, rotateY: 0, rotateZ: 0, perspective: 2.5 },
  },
  {
    id: "lean-forward",
    label: "Lean Forward",
    category: "basic",
    tilt: { rotateX: 14, rotateY: 0, rotateZ: 0, perspective: 2.5 },
  },

  // Dramatic
  {
    id: "dramatic-left",
    label: "Dramatic L",
    category: "dramatic",
    tilt: { rotateX: 8, rotateY: -28, rotateZ: 3, perspective: 1.9 },
    scale: 0.96,
  },
  {
    id: "dramatic-right",
    label: "Dramatic R",
    category: "dramatic",
    tilt: { rotateX: 8, rotateY: 28, rotateZ: -3, perspective: 1.9 },
    scale: 0.96,
  },
  {
    id: "hero-left",
    label: "Hero Left",
    category: "dramatic",
    tilt: { rotateX: 17, rotateY: -22, rotateZ: -5, perspective: 1.85 },
    scale: 0.95,
  },
  {
    id: "hero-right",
    label: "Hero Right",
    category: "dramatic",
    tilt: { rotateX: 17, rotateY: 22, rotateZ: 5, perspective: 1.85 },
    scale: 0.95,
  },

  // Perspective / Iso
  {
    id: "isometric-left",
    label: "Iso Left",
    category: "perspective",
    tilt: { rotateX: 28, rotateY: -24, rotateZ: 12, perspective: 1.85 },
    scale: 0.92,
  },
  {
    id: "isometric-right",
    label: "Iso Right",
    category: "perspective",
    tilt: { rotateX: 28, rotateY: 24, rotateZ: -12, perspective: 1.85 },
    scale: 0.92,
  },
  {
    id: "lay-flat",
    label: "Table Top",
    category: "perspective",
    tilt: { rotateX: 33, rotateY: 0, rotateZ: -14, perspective: 1.8 },
    scale: 0.94,
  },
  {
    id: "magazine",
    label: "Magazine",
    category: "perspective",
    tilt: { rotateX: 22, rotateY: -12, rotateZ: 8, perspective: 2.0 },
  },

  // Float
  {
    id: "float-right",
    label: "Float Right",
    category: "float",
    tilt: { rotateX: 10, rotateY: -18, rotateZ: 4, perspective: 2.3 },
    scale: 1.05,
    offsetX: 0.14,
    offsetY: 0.08,
  },
  {
    id: "float-left",
    label: "Float Left",
    category: "float",
    tilt: { rotateX: 10, rotateY: 18, rotateZ: -4, perspective: 2.3 },
    scale: 1.05,
    offsetX: -0.14,
    offsetY: 0.08,
  },
  {
    id: "peek-bottom",
    label: "Bottom Peek",
    category: "float",
    tilt: { rotateX: 14, rotateY: 0, rotateZ: 0, perspective: 2.2 },
    scale: 1.08,
    offsetX: 0,
    offsetY: 0.16,
  },
  {
    id: "top-corner",
    label: "Top Corner",
    category: "float",
    tilt: { rotateX: -12, rotateY: 16, rotateZ: -3, perspective: 2.3 },
    scale: 1.06,
    offsetX: 0.12,
    offsetY: -0.14,
  },
];

/**
 * Props accepted by `TransformsGallery`.
 */
export interface TransformsGalleryProps {
  /** Current scene card `Tilt3D` angles used to highlight matching preset tiles. */
  currentTilt: Tilt3D;
  /** Handler called when the user clicks a preset card. */
  onApply: (preset: TransformPresetItem) => void;
}

/**
 * Categorized grid of miniature CSS-3D preview buttons that apply 3D tilt/offset presets on click.
 */
export function TransformsGallery({ currentTilt, onApply }: TransformsGalleryProps) {
  const [cat, setCat] = useState<TransformCategoryId>("popular");
  const visible = TRANSFORM_PRESETS.filter((p) => p.category === cat);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-5 gap-1">
        {TRANSFORM_CATEGORIES.map((c) => {
          const active = cat === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setCat(c.id)}
              className="py-1 rounded-md text-[10px] font-semibold transition-all"
              style={{
                background: active ? "var(--sc-ink)" : "var(--sc-well)",
                color: active ? "var(--sc-on-ink)" : "var(--sc-ink-3)",
              }}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {visible.map((preset) => {
          const { tilt, offsetX = 0, offsetY = 0, scale = 1 } = preset;
          const active =
            currentTilt.rotateX === tilt.rotateX &&
            currentTilt.rotateY === tilt.rotateY &&
            currentTilt.rotateZ === tilt.rotateZ;

          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApply(preset)}
              className="group relative h-[60px] rounded-xl overflow-hidden flex items-center justify-center transition-all"
              style={{
                background: "var(--sc-well)",
                border: active ? "1.5px solid var(--sc-accent)" : "1px solid var(--sc-line)",
                boxShadow: active ? "0 0 0 2px var(--sc-accent-soft)" : "var(--sc-shadow-well)",
                perspective: `${Math.round(tilt.perspective * 95)}px`,
              }}
              title={`${preset.label} (X:${tilt.rotateX}° Y:${tilt.rotateY}° Z:${tilt.rotateZ}°)`}
            >
              <div
                className="w-11 h-7 rounded-[4px] flex flex-col justify-between p-1 transition-transform"
                style={{
                  background: "var(--sc-surface)",
                  border: active ? "1px solid var(--sc-accent)" : "1px solid var(--sc-line-strong)",
                  boxShadow: "var(--sc-shadow-card-sm)",
                  transform: `translate(${offsetX * 26}px, ${offsetY * 18}px) rotateX(${tilt.rotateX}deg) rotateY(${tilt.rotateY}deg) rotateZ(${tilt.rotateZ}deg) scale(${scale})`,
                }}
              >
                <div className="flex gap-0.5">
                  <span className="w-1 h-1 rounded-full bg-indigo-400" />
                  <span className="w-1 h-1 rounded-full bg-amber-400" />
                  <span className="w-1 h-1 rounded-full bg-emerald-400" />
                </div>
                <div
                  className="h-1.5 w-full rounded-[2px]"
                  style={{
                    background: active ? "var(--sc-accent-soft)" : "var(--sc-well)",
                  }}
                />
              </div>

              <span
                className="absolute bottom-1 right-1.5 text-[9.5px] font-semibold px-1.5 py-0.5 rounded-md backdrop-blur-sm"
                style={{
                  background: active ? "var(--sc-accent)" : "var(--sc-surface)",
                  color: active ? "#ffffff" : "var(--sc-ink-2)",
                  boxShadow: "var(--sc-shadow-raised)",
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
