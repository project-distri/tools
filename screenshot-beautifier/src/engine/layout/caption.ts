/**
 * @fileoverview Editorial Caption Layout and Canvas Renderer for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Computes wrapped headline + subhead metrics inside `1x` canvas pixel space (used by `withCaption`
 *   in `src/engine/layout/layout.ts` and `group.ts` to reserve headroom above the card), extracts an
 *   effective backdrop tone (`fillTone`), and draws scaled typography onto Canvas 2D in `render.ts`.
 *
 * Coordinate systems & invariants:
 * - {@link captionLayout} works in `1x` canvas pixels (`W × H`), sizing margins and font px values
 *   proportionally to `min(W, H)` so captions scale smoothly from social cards to 4K exports.
 * - Both headline and subhead wrap greedily via `wrapText` and clamp to at most 3 lines each.
 * - {@link drawCaption} wraps all Canvas 2D state mutations inside `ctx.save()` / `ctx.restore()`,
 *   multiplying `1x` font pixel sizes and line baselines by the render `scale` factor.
 *
 * Primary exports:
 * - Types: {@link CaptionLine}, {@link CaptionBlock}, {@link CaptionLayout}
 * - Constants & functions: {@link DEFAULT_CAPTION}, {@link captionActive}, {@link captionLayout},
 *   {@link fillTone}, {@link drawCaption}
 */
import type { AssetResolver, EnginePalette } from "../assets/types";
import { isDark, mixColors } from "../math/color";
import { resolveAutoFill } from "../palette/suggest";
import { fontStack } from "../render/fonts";
import { measureText, wrapText } from "../render/measure";
import type { BackgroundFill, CaptionSpec, Scene } from "../scene/types";

/** Single wrapped line of caption text positioned at its middle vertical baseline `y`. */
export interface CaptionLine {
  text: string;
  /** Vertical center (`textBaseline = "middle"`) in `1x` canvas pixels. */
  y: number;
}

/** Positioned headline or subhead typography block within {@link CaptionLayout}. */
export interface CaptionBlock {
  /** CSS font declaration at `1x` scale (later scaled by `drawCaption`). */
  font: string;
  /** Base font size in `1x` canvas pixels. */
  px: number;
  weight: number;
  lines: CaptionLine[];
  role: "headline" | "subhead";
  /** Bounding box of the wrapped block in `1x` canvas pixels. */
  box: { x: number; y: number; width: number; height: number };
}

/** Computed editorial caption header metrics in `1x` canvas coordinates. */
export interface CaptionLayout {
  /** Total vertical space reserved at the top of the canvas (`0` when empty). */
  height: number;
  /** Horizontal left margin in `1x` canvas pixels. */
  x: number;
  /** Maximum line wrapping width in `1x` canvas pixels. */
  width: number;
  align: CaptionSpec["align"];
  blocks: CaptionBlock[];
}

/** Baseline editorial caption configuration seeded when enabling Launch Captions. */
export const DEFAULT_CAPTION: CaptionSpec = {
  enabled: false,
  headline: "Ship faster with confidence",
  subhead: "Clean visual launches without watermarks or accounts",
  align: "center",
  color: "auto",
  font: "display",
  size: 1,
};

/**
 * Determine whether `scene` has an enabled caption with at least one non-whitespace line.
 *
 * @param scene Scene graph to check.
 * @returns `true` if caption layout space should be reserved and rendered.
 */
export function captionActive(scene: Scene): boolean {
  const c = scene.caption;
  return Boolean(c && c.enabled && (c.headline.trim().length > 0 || c.subhead.trim().length > 0));
}

/**
 * Measure and wrap headline and subhead blocks for a `W × H` (`1x`) canvas.
 *
 * @param c Caption specification.
 * @param W Canvas width in `1x` pixels.
 * @param H Canvas height in `1x` pixels.
 * @returns Laid-out {@link CaptionLayout} with wrapped line positions and total reserved height.
 */
export function captionLayout(c: CaptionSpec, W: number, H: number): CaptionLayout {
  const short = Math.min(W, H);
  const margin = short * 0.085;
  // Support legacy `fontSize` field (baseline 48px) when `size` multiplier is absent.
  const scaleFactor = c.size ?? (c.fontSize ? c.fontSize / 48 : 1);
  const hp = Math.max(16, Math.round(short * 0.072 * scaleFactor));
  const sp = Math.max(11, Math.round(short * 0.036 * scaleFactor));
  const maxW = Math.max(80, W - margin * 2);
  const hFont = `800 ${hp}px ${fontStack(c.font ?? "display")}`;
  const sFont = `500 ${sp}px ${fontStack("sans")}`;
  // Cap headline and subhead at 3 wrapped lines so captions cannot crowd out the screenshot card.
  const head = c.headline.trim() ? wrapText(hFont, c.headline.trim(), maxW).slice(0, 3) : [];
  const sub = c.subhead.trim() ? wrapText(sFont, c.subhead.trim(), maxW).slice(0, 3) : [];
  const hLh = hp * 1.15;
  const sLh = sp * 1.35;
  const gap = head.length && sub.length ? sp * 0.72 : 0;
  let y = margin * 1.1;
  const blocks: CaptionBlock[] = [];
  const widest = (font: string, lines: string[]) =>
    Math.max(0, ...lines.map((l) => measureText(font, l)));

  if (head.length) {
    const h = head.length * hLh;
    const w = Math.min(maxW, widest(hFont, head));
    blocks.push({
      role: "headline",
      font: hFont,
      px: hp,
      weight: 800,
      lines: head.map((text, i) => ({ text, y: y + (i + 0.5) * hLh })),
      box: { x: c.align === "center" ? (W - w) / 2 : margin, y, width: w, height: h },
    });
    y += h + gap;
  }
  if (sub.length) {
    const h = sub.length * sLh;
    const w = Math.min(maxW, widest(sFont, sub));
    blocks.push({
      role: "subhead",
      font: sFont,
      px: sp,
      weight: 500,
      lines: sub.map((text, i) => ({ text, y: y + (i + 0.5) * sLh })),
      box: { x: c.align === "center" ? (W - w) / 2 : margin, y, width: w, height: h },
    });
    y += h;
  }
  return {
    height: blocks.length ? y + margin * 0.15 : 0,
    x: margin,
    width: maxW,
    align: c.align,
    blocks,
  };
}

/**
 * Estimate a single representative background color for contrast-aware `"auto"` caption ink selection
 * (and watermark tinting) by perceptually averaging stops/mesh lobes in OKLab space.
 *
 * @param fill Background fill specification.
 * @param palette Optional extracted content palette used when `fill.kind === "auto"`.
 * @param assets Optional asset resolver used to inspect wallpaper image palettes.
 * @returns Representative CSS/hex color string (`"#ffffff"` for empty/transparent fills).
 */
export function fillTone(
  fill: BackgroundFill,
  palette: EnginePalette | null,
  assets?: AssetResolver,
): string {
  const f = fill.kind === "auto" ? resolveAutoFill(fill, palette) : fill;
  // Equal-weight sequential OKLab blend across `cs`: step `i` mixes at weight `1 / (i + 1)`.
  const avg = (cs: string[]) =>
    cs.reduce((acc, c, i) => (i === 0 ? c : mixColors(acc, c, 1 / (i + 1))), cs[0] ?? "#ffffff");
  switch (f.kind) {
    case "solid":
      return f.color;
    case "linear":
    case "radial":
    case "conic":
      return avg(f.stops.map((s) => s.color));
    case "mesh":
      return mixColors(f.base, avg(f.points.map((p) => p.color)), 0.5);
    case "image": {
      const p = assets?.get(f.assetId)?.palette;
      return p ? p.dominant : "#808080";
    }
    case "css": {
      const match = f.value.match(/#[0-9a-f]{3,8}|rgb\([^)]+\)/gi);
      if (match?.length) {
        try {
          return avg(match.slice(0, 3));
        } catch {
          return "#808080";
        }
      }
      return "#808080";
    }
    default:
      return "#ffffff";
  }
}

interface CaptionCtx {
  font: string;
  fillStyle: unknown;
  globalAlpha: number;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  fillText(text: string, x: number, y: number): void;
  save(): void;
  restore(): void;
}

/**
 * Paint a precomputed {@link CaptionLayout} onto a Canvas 2D context at `scale` DPI multiplier.
 *
 * @param ctx Target 2D drawing context (isolated via `save()`/`restore()`).
 * @param spec Caption color/alignment specification (`"auto"` switches ink based on `isDark(tone)`).
 * @param cap Precomputed `1x` caption layout blocks.
 * @param scale Output pixel scale multiplier.
 * @param canvasW `1x` canvas width in pixels.
 * @param tone Representative background tone returned by {@link fillTone}.
 */
export function drawCaption(
  ctx: CaptionCtx,
  spec: CaptionSpec,
  cap: CaptionLayout,
  scale: number,
  canvasW: number,
  tone: string,
): void {
  if (!cap.blocks.length) return;
  let color: string;
  let subAlpha = 0.78;
  if (spec.color === "auto") {
    const darkBg = isDark(tone);
    color = darkBg ? "#ffffff" : "#2a1f1a";
    subAlpha = darkBg ? 0.86 : 0.72;
  } else {
    color = spec.color;
  }
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign = cap.align === "center" ? "center" : "left";
  ctx.fillStyle = color;
  const x = cap.align === "center" ? (canvasW * scale) / 2 : cap.x * scale;
  for (const b of cap.blocks) {
    // Scale the embedded px literal directly inside the CSS font string rather than applying ctx.scale,
    // keeping subpixel font hinting crisp at arbitrary export scales.
    ctx.font = b.font.replace(/(\d+(?:\.\d+)?)px/, (_, v: string) => `${Number(v) * scale}px`);
    ctx.globalAlpha = b.role === "subhead" ? subAlpha : 1;
    for (const l of b.lines) ctx.fillText(l.text, x, l.y * scale);
  }
  ctx.restore();
}
