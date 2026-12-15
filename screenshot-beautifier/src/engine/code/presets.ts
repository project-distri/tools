/**
 * Code Studio Backdrop & Chrome Presets
 */
import type { StylePatch } from "../scene/types";

export interface CodeStylePreset {
  id: string;
  label: string;
  themeId: string;
  swatch: string;
  patch: StylePatch;
}

export const CODE_STYLE_PRESETS: readonly CodeStylePreset[] = [
  {
    id: "code-candy",
    label: "Candy Dusk",
    themeId: "midnight-candy",
    swatch: "linear-gradient(135deg, #ff7eb3, #8f5cff)",
    patch: {
      canvas: { padding: 80 },
      background: {
        fill: {
          kind: "linear",
          angle: 135,
          stops: [
            { offset: 0, color: "#ff7eb3" },
            { offset: 0.55, color: "#9c6bff" },
            { offset: 1, color: "#4f46e5" },
          ],
        },
        pattern: { kind: "none", spacing: 28, opacity: 0.14, color: "#ffffff" },
      },
      card: {
        frame: { id: "none" },
        radius: 18,
        smoothing: 0.6,
        shadow: { preset: "ambient", strength: 1.15, color: "#14092a" },
        border: { width: 1.5, color: "#ffffff38" },
      },
    },
  },
  {
    id: "code-sherbet",
    label: "Warm Glow",
    themeId: "sherbet",
    swatch: "linear-gradient(135deg, #ffb38a, #ff6f91)",
    patch: {
      canvas: { padding: 80 },
      background: {
        fill: {
          kind: "linear",
          angle: 135,
          stops: [
            { offset: 0, color: "#ffb38a" },
            { offset: 1, color: "#ff6f91" },
          ],
        },
        pattern: { kind: "none", spacing: 28, opacity: 0.14, color: "#ffffff" },
      },
      card: {
        frame: { id: "none" },
        radius: 18,
        smoothing: 0.6,
        shadow: { preset: "soft", strength: 1.1, color: "#2b1218" },
        border: { width: 1.5, color: "#ffffff44" },
      },
    },
  },
  {
    id: "code-blueberry",
    label: "Ocean Night",
    themeId: "blueberry",
    swatch: "linear-gradient(135deg, #38bdf8, #3b82f6)",
    patch: {
      canvas: { padding: 80 },
      background: {
        fill: {
          kind: "mesh",
          base: "#0f172a",
          points: [
            { x: 0.2, y: 0.2, color: "#2563eb", radius: 0.85 },
            { x: 0.85, y: 0.78, color: "#0ea5e9", radius: 0.8 },
            { x: 0.6, y: 0.1, color: "#818cf8", radius: 0.65 },
          ],
        },
        pattern: { kind: "grid", spacing: 36, opacity: 0.1, color: "#93c5fd" },
      },
      card: {
        frame: { id: "none" },
        radius: 18,
        smoothing: 0.6,
        shadow: { preset: "ambient", strength: 1.2, color: "#020617" },
        border: { width: 1.5, color: "#60a5fa44" },
      },
    },
  },
  {
    id: "code-paper",
    label: "Editorial",
    themeId: "paper",
    swatch: "linear-gradient(135deg, #f3efe9, #e5ddd3)",
    patch: {
      canvas: { padding: 80 },
      background: {
        fill: {
          kind: "linear",
          angle: 135,
          stops: [
            { offset: 0, color: "#f6f2eb" },
            { offset: 1, color: "#e8e0d5" },
          ],
        },
        pattern: { kind: "dots", spacing: 26, opacity: 0.12, color: "#574e47" },
      },
      card: {
        frame: { id: "none" },
        radius: 16,
        smoothing: 0.6,
        shadow: { preset: "soft", strength: 0.9, color: "#2d241e" },
        border: { width: 1, color: "#00000014" },
      },
    },
  },
];
