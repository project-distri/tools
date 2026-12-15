/**
 * Contrast-Guarded OKLCH Auto-Beautify Looks & Smart Shuffle Engine
 * Synthesizes Screenshot-Studio `auto-beautify/recipes.ts` (`guardContrast` with
 * MIN_EDGE_CONTRAST = 0.15, 6 ranked looks) with ShotCandy `shuffle.ts` (MIT).
 */
import type { EnginePalette } from "../assets/types";
import { colorToOklch, isDark, oklchToHex } from "../math/color";
import { applyStylePatch } from "../scene/patch";
import type { BackgroundFill, Scene, StylePatch } from "../scene/types";
import type { Palette } from "./extract";
import { NEUTRAL_PALETTE, resolveAutoFill } from "./suggest";

export type BeautifyRecipe =
  | "vivid"
  | "curated"
  | "duotone"
  | "pastel"
  | "midnight"
  | "complement";

export const MIN_EDGE_CONTRAST = 0.15;
const CONTRAST_TARGET = 0.18;
const NEUTRAL_ACCENT = { L: 0.6, C: 0.14, h: 265 };

export interface BeautifyLook {
  id: BeautifyRecipe;
  name: string;
  previewCss: string;
  patch: StylePatch;
}

const RECIPE_NAMES: Record<BeautifyRecipe, string> = {
  vivid: "Vivid",
  curated: "Matched Mesh",
  duotone: "Duotone",
  pastel: "Pastel",
  midnight: "Midnight",
  complement: "Complement",
};

const RANKING: Record<"light" | "dark", BeautifyRecipe[]> = {
  light: ["vivid", "curated", "duotone", "midnight", "pastel", "complement"],
  dark: ["vivid", "pastel", "curated", "duotone", "complement", "midnight"],
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const normHue = (h: number) => ((h % 360) + 360) % 360;

interface LchGradientSpec {
  angle: number;
  stops: { L: number; C: number; h: number }[];
}

function averageL(stops: { L: number }[]): number {
  return stops.reduce((sum, s) => sum + s.L, 0) / Math.max(1, stops.length);
}

/**
 * Shift every gradient stop's OKLab lightness away from `referenceL` when the
 * backdrop would visually melt into the screenshot's border (`|bgL - refL| < 0.15`).
 */
export function guardContrast(spec: LchGradientSpec, referenceL: number): LchGradientSpec {
  const bgL = averageL(spec.stops);
  if (Math.abs(bgL - referenceL) >= MIN_EDGE_CONTRAST) return spec;
  const target = referenceL >= 0.5 ? referenceL - CONTRAST_TARGET : referenceL + CONTRAST_TARGET;
  const shift = target - bgL;
  return {
    ...spec,
    stops: spec.stops.map((st) => ({ ...st, L: clamp(st.L + shift, 0.08, 0.97) })),
  };
}

function buildRecipeSpec(
  recipe: Exclude<BeautifyRecipe, "curated">,
  accent: { L: number; C: number; h: number },
  darkShot: boolean,
): LchGradientSpec {
  const h = accent.h;
  const vividC = clamp(Math.max(accent.C, 0.12), 0.12, 0.21);
  const light = !darkShot;
  switch (recipe) {
    case "vivid":
      return {
        angle: 135,
        stops: light
          ? [
              { L: 0.62, C: vividC, h: h - 20 },
              { L: 0.5, C: vividC, h: h + 25 },
            ]
          : [
              { L: 0.76, C: vividC, h: h - 20 },
              { L: 0.62, C: vividC, h: h + 25 },
            ],
      };
    case "duotone":
      return {
        angle: 120,
        stops: light
          ? [
              { L: 0.68, C: 0.18, h: h - 45 },
              { L: 0.57, C: 0.19, h },
              { L: 0.48, C: 0.17, h: h + 45 },
            ]
          : [
              { L: 0.78, C: 0.16, h: h - 45 },
              { L: 0.68, C: 0.17, h },
              { L: 0.6, C: 0.16, h: h + 45 },
            ],
      };
    case "pastel":
      return {
        angle: 160,
        stops: light
          ? [
              { L: 0.88, C: 0.07, h: h - 20 },
              { L: 0.8, C: 0.08, h: h + 20 },
            ]
          : [
              { L: 0.94, C: 0.05, h: h - 20 },
              { L: 0.86, C: 0.07, h: h + 20 },
            ],
      };
    case "midnight":
      return {
        angle: 160,
        stops: [
          { L: 0.3, C: 0.07, h },
          { L: 0.17, C: 0.04, h: h + 20 },
        ],
      };
    case "complement":
      return {
        angle: 135,
        stops: light
          ? [
              { L: 0.64, C: 0.14, h },
              { L: 0.52, C: 0.14, h: h + 150 },
            ]
          : [
              { L: 0.74, C: 0.13, h },
              { L: 0.63, C: 0.13, h: h + 150 },
            ],
      };
  }
}

export function generateBeautifyLooks(
  palette: Palette | EnginePalette | null | undefined,
  shotAspect = 1.6,
): BeautifyLook[] {
  const p = palette ?? NEUTRAL_PALETTE;
  const full = p as Palette;
  const edgeL = full.edgeLightness ?? colorToOklch(p.edge).L;
  const meanL = full.meanLightness ?? colorToOklch(p.dominant).L;
  const darkShot = meanL < 0.55;
  const referenceL = edgeL;
  const vibLch = colorToOklch(p.vibrant);
  const accent = p.achromatic ? NEUTRAL_ACCENT : vibLch;
  const cutout = (full.transparency ?? 0) > 0.2;
  const tall = shotAspect < 0.75;
  const radius = cutout ? 0 : tall ? 22 : 14;
  const padding = cutout ? 112 : tall ? 84 : 88;
  const order = RANKING[darkShot ? "dark" : "light"];

  return order.map((recipe) => {
    if (recipe === "curated") {
      const resolved = resolveAutoFill({ kind: "auto", style: "mesh", variant: 0 }, p);
      const css =
        resolved.kind === "mesh"
          ? [
              ...resolved.points.map(
                (pt) =>
                  `radial-gradient(circle at ${Math.round(pt.x * 100)}% ${Math.round(pt.y * 100)}%, ${pt.color} 0%, transparent 72%)`,
              ),
              resolved.base,
            ].join(", ")
          : "#ffb38a";
      return {
        id: recipe,
        name: RECIPE_NAMES[recipe],
        previewCss: css,
        patch: {
          canvas: { padding, anchor: "center", bleed: 0 },
          background: { fill: { kind: "auto", style: "mesh", variant: 0 } },
          card: {
            radius,
            shadow: { preset: darkShot ? "soft" : "float", strength: 1, color: "#000000" },
          },
        },
      };
    }

    const guarded = guardContrast(buildRecipeSpec(recipe, accent, darkShot), referenceL);
    const last = Math.max(1, guarded.stops.length - 1);
    const stops = guarded.stops.map((st, idx) => ({
      offset: idx / last,
      color: oklchToHex({ L: st.L, C: st.C, h: normHue(st.h) }),
    }));
    const bgDark = averageL(guarded.stops) < 0.42;
    const previewCss = `linear-gradient(${guarded.angle}deg, ${stops.map((s) => `${s.color} ${Math.round(s.offset * 100)}%`).join(", ")})`;

    return {
      id: recipe,
      name: RECIPE_NAMES[recipe],
      previewCss,
      patch: {
        canvas: { padding, anchor: "center", bleed: 0 },
        background: {
          fill: { kind: "linear", angle: guarded.angle, stops },
        },
        card: {
          radius,
          shadow: {
            preset: bgDark ? "deep" : "float",
            strength: 1,
            color: "#000000",
          },
        },
      },
    };
  });
}

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(r: () => number, items: readonly (readonly [T, number])[]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let x = r() * total;
  for (const [v, w] of items) {
    if ((x -= w) <= 0) return v;
  }
  return items[items.length - 1]![0];
}

export function paletteIsLively(p: EnginePalette | null | undefined): boolean {
  if (!p || p.achromatic) return false;
  const v = colorToOklch(p.vibrant);
  return v.C >= 0.1 && v.L >= 0.45 && v.L <= 0.9;
}

export function fillDominantColor(
  fill: BackgroundFill,
  palette: EnginePalette | null | undefined = null,
): string | null {
  switch (fill.kind) {
    case "solid":
      return fill.color;
    case "linear":
    case "radial":
    case "conic":
      return fill.stops[Math.floor(fill.stops.length / 2)]?.color ?? null;
    case "mesh":
      return fill.points[0]?.color ?? fill.base;
    case "auto":
      return fillDominantColor(resolveAutoFill(fill, palette), palette);
    default:
      return null;
  }
}

export interface ShuffleOptions {
  seed: number;
  size: { width: number; height: number } | null;
  palette: EnginePalette | null | undefined;
  curatedFills: readonly { label: string; fill: BackgroundFill }[];
  presets: readonly { id: string; name: string; suits?: string; patch: StylePatch }[];
  currentStyleId?: string | null;
}

export function shuffleScene(
  scene: Scene,
  opts: ShuffleOptions,
): { scene: Scene; styleId: string; summary: string } {
  const r = rng(opts.seed);
  const ratio = opts.size ? opts.size.height / Math.max(1, opts.size.width) : 0.625;
  const orientation = ratio >= 1.6 ? "portrait" : ratio >= 1.15 ? "tablet" : "landscape";

  let pool = opts.presets.filter((p) => {
    if (p.id === opts.currentStyleId) return false;
    const s = p.suits ?? "any";
    if (orientation === "portrait") return s !== "landscape" && s !== "tablet";
    if (orientation === "tablet") return s !== "landscape" && s !== "portrait";
    return s !== "portrait" && s !== "tablet";
  });
  if (pool.length === 0) pool = [...opts.presets];

  const chosen = pool[Math.floor(r() * pool.length)]!;
  let next = chosen
    ? applyStylePatch(scene, chosen.patch, chosen.id)
    : scene;
  const summaryParts: string[] = chosen ? [chosen.name] : [];

  const isDevice = ["phone", "tablet", "laptop"].includes(next.card.frame.id) || next.card.frame.id.startsWith("hw:");
  const hasWallpaper = next.background.fill.kind === "image";

  if (!hasWallpaper && opts.curatedFills.length > 0) {
    const mode = pick(r, [
      ["keep", 4],
      ["auto", paletteIsLively(opts.palette) ? 3 : 0],
      ["curated", 3],
    ] as const);
    if (mode === "auto") {
      const style = pick(r, [
        ["mesh", 3],
        ["linear", 2],
        ["soft", 1],
      ] as const);
      next = {
        ...next,
        background: { ...next.background, fill: { kind: "auto", style, variant: Math.floor(r() * 6) } },
      };
      summaryParts.push("matched palette");
    } else if (mode === "curated") {
      const bg = opts.curatedFills[Math.floor(r() * opts.curatedFills.length)]!;
      next = { ...next, background: { ...next.background, fill: bg.fill } };
      summaryParts.push(bg.label);
    }
  }

  const alreadyTilted =
    next.card.tilt.rotateX !== 0 ||
    next.card.tilt.rotateY !== 0 ||
    (next.canvas.bleed ?? 0) > 0;

  if (!alreadyTilted && !isDevice) {
    const pose = pick(r, [
      ["flat", 4],
      ["left", 1.8],
      ["right", 1.8],
      ["lean", 0.9],
      ["peek", orientation === "landscape" ? 1.1 : 0],
    ] as const);
    if (pose === "left") {
      next = { ...next, card: { ...next.card, tilt: { rotateX: 6, rotateY: -16, rotateZ: 1, perspective: 2.7 } } };
      summaryParts.push("tilted left");
    } else if (pose === "right") {
      next = { ...next, card: { ...next.card, tilt: { rotateX: 6, rotateY: 16, rotateZ: -1, perspective: 2.7 } } };
      summaryParts.push("tilted right");
    } else if (pose === "lean") {
      next = { ...next, card: { ...next.card, tilt: { rotateX: 18, rotateY: 0, rotateZ: 0, perspective: 2.4 } } };
      summaryParts.push("hero tilt");
    } else if (pose === "peek") {
      next = { ...next, canvas: { ...next.canvas, anchor: "bottom-right", bleed: 0.22, padding: 84 } };
      summaryParts.push("edge peek");
    }
  }

  if (!isDevice && next.card.frame.id === "none") {
    const fId = pick(r, [
      ["macos", 4],
      ["browser", 2.5],
      ["none", 3.5],
    ] as const);
    next = { ...next, card: { ...next.card, frame: { ...next.card.frame, id: fId, theme: "auto" } } };
  }

  const dom = fillDominantColor(next.background.fill, opts.palette);
  const darkBg = dom ? isDark(dom) : false;
  const shPreset = darkBg
    ? pick(r, [
        ["deep", 3],
        ["glow", 2],
      ] as const)
    : pick(r, [
        ["float", 3],
        ["soft", 2],
      ] as const);
  if (!isDevice) {
    next = {
      ...next,
      card: { ...next.card, shadow: { ...next.card.shadow, preset: shPreset, strength: 1 } },
    };
  }

  return {
    scene: next,
    styleId: chosen?.id ?? scene.meta.stylePresetId ?? "custom",
    summary: summaryParts.join(" · "),
  };
}
