/**
 * Post & Testimonial Card Themes & Surface Presets
 * Adapted cleanly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import type { StylePatch } from "../scene/types";

export interface PostTheme {
  id: string;
  name: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
  rule: string;
  quote: string;
  star: string;
  starOff: string;
  pillBg: string;
  pillFg: string;
  avatarBg: string;
  avatarFg: string;
  dark: boolean;
}

export const POST_THEMES: readonly PostTheme[] = [
  {
    id: "light",
    name: "Paper White",
    surface: "#ffffff",
    text: "#18181b",
    muted: "#71717a",
    border: "#e4e4e7",
    rule: "#f1f1f4",
    quote: "#e4e4e7",
    star: "#f59e0b",
    starOff: "#e4e4e7",
    pillBg: "#f4f4f5",
    pillFg: "#3f3f46",
    avatarBg: "#f4f4f5",
    avatarFg: "#18181b",
    dark: false,
  },
  {
    id: "cream",
    name: "Warm Editorial",
    surface: "#fdf8f2",
    text: "#231914",
    muted: "#7c675b",
    border: "#ecdfd0",
    rule: "#f2e6d8",
    quote: "#e7d5c2",
    star: "#f59e0b",
    starOff: "#e7d5c2",
    pillBg: "#f5eae0",
    pillFg: "#5c493e",
    avatarBg: "#f3e2d3",
    avatarFg: "#231914",
    dark: false,
  },
  {
    id: "candy",
    name: "Studio Candy",
    surface: "#fff9fb",
    text: "#22131a",
    muted: "#826270",
    border: "#f7d9e4",
    rule: "#f9e3ec",
    quote: "#f5bfd3",
    star: "#ff5c8a",
    starOff: "#f3d8e3",
    pillBg: "#ffeaf2",
    pillFg: "#8a294d",
    avatarBg: "#ffe0ec",
    avatarFg: "#8a294d",
    dark: false,
  },
  {
    id: "dark",
    name: "Charcoal",
    surface: "#18181b",
    text: "#f4f4f5",
    muted: "#a1a1aa",
    border: "#2e2e36",
    rule: "#27272e",
    quote: "#31313a",
    star: "#fbbf24",
    starOff: "#33333c",
    pillBg: "#27272e",
    pillFg: "#e4e4e7",
    avatarBg: "#27272e",
    avatarFg: "#fafafa",
    dark: true,
  },
  {
    id: "midnight",
    name: "Midnight Obsidian",
    surface: "#0d111a",
    text: "#edf2ff",
    muted: "#91a0be",
    border: "#222b3e",
    rule: "#1a2234",
    quote: "#222b3e",
    star: "#fbbf24",
    starOff: "#232c3f",
    pillBg: "#171f30",
    pillFg: "#cbd5e1",
    avatarBg: "#1b253a",
    avatarFg: "#f8fafc",
    dark: true,
  },
];

export const POST_ACCENTS: readonly string[] = [
  "#ff5c8a",
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
];

export function getPostTheme(id: string): PostTheme {
  return POST_THEMES.find((t) => t.id === id) ?? POST_THEMES[0]!;
}

export interface PostStylePreset {
  id: string;
  label: string;
  themeId: string;
  accent: string;
  swatch: string;
  patch: StylePatch;
}

export const POST_STYLE_PRESETS: readonly PostStylePreset[] = [
  {
    id: "post-sherbet",
    label: "Sherbet",
    themeId: "candy",
    accent: "#ff5c8a",
    swatch: "linear-gradient(135deg, #ffb38a, #ff6f91)",
    patch: {
      canvas: { padding: 84 },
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
        radius: 26,
        smoothing: 0.65,
        shadow: { preset: "soft", strength: 1.05, color: "#2a1408" },
        border: { width: 1.5, color: "#ffffff99" },
      },
    },
  },
  {
    id: "post-cream",
    label: "Cream",
    themeId: "cream",
    accent: "#d97706",
    swatch: "linear-gradient(135deg, #f6e7d8, #ead2bc)",
    patch: {
      canvas: { padding: 84 },
      background: {
        fill: {
          kind: "linear",
          angle: 135,
          stops: [
            { offset: 0, color: "#f6e7d8" },
            { offset: 1, color: "#ead2bc" },
          ],
        },
        pattern: { kind: "dots", spacing: 26, opacity: 0.12, color: "#5c493e" },
      },
      card: {
        frame: { id: "none" },
        radius: 24,
        smoothing: 0.6,
        shadow: { preset: "soft", strength: 0.9, color: "#3d2616" },
        border: { width: 1, color: "#ffffffb3" },
      },
    },
  },
  {
    id: "post-indigo",
    label: "Indigo Mesh",
    themeId: "light",
    accent: "#4f46e5",
    swatch: "linear-gradient(135deg, #a5b4fc, #818cf8)",
    patch: {
      canvas: { padding: 84 },
      background: {
        fill: {
          kind: "mesh",
          base: "#eef2ff",
          points: [
            { x: 0.2, y: 0.25, color: "#c7d2fe", radius: 0.85 },
            { x: 0.85, y: 0.8, color: "#a5f3fc", radius: 0.78 },
            { x: 0.75, y: 0.15, color: "#fbcfe8", radius: 0.65 },
          ],
        },
        pattern: { kind: "none", spacing: 28, opacity: 0.14, color: "#ffffff" },
      },
      card: {
        frame: { id: "none" },
        radius: 24,
        smoothing: 0.65,
        shadow: { preset: "ambient", strength: 1, color: "#1e1b4b" },
        border: { width: 1.5, color: "#ffffffcc" },
      },
    },
  },
  {
    id: "post-midnight",
    label: "Obsidian",
    themeId: "midnight",
    accent: "#38bdf8",
    swatch: "linear-gradient(135deg, #111827, #1e1b4b)",
    patch: {
      canvas: { padding: 84 },
      background: {
        fill: {
          kind: "linear",
          angle: 145,
          stops: [
            { offset: 0, color: "#0f172a" },
            { offset: 0.55, color: "#1e1b4b" },
            { offset: 1, color: "#090d16" },
          ],
        },
        pattern: { kind: "grid", spacing: 36, opacity: 0.12, color: "#94a3b8" },
      },
      card: {
        frame: { id: "none" },
        radius: 26,
        smoothing: 0.65,
        shadow: { preset: "ambient", strength: 1.15, color: "#000000" },
        border: { width: 1.5, color: "#38bdf844" },
      },
    },
  },
];
