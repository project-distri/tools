/**
 * Editorial Caption Layout & Canvas Renderer
 * Adapted directly from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 * Places optional headline + subhead cleanly above the card on tall or launch graphics.
 */
import type { AssetResolver, EnginePalette } from "../assets/types";
import { isDark, mixColors } from "../math/color";
import { resolveAutoFill } from "../palette/suggest";
import { fontStack } from "../render/fonts";
import { measureText, wrapText } from "../render/measure";
import type { BackgroundFill, CaptionSpec, Scene } from "../scene/types";

export interface CaptionLine {
  text: string;
  y: number;
}

export interface CaptionBlock {
  font: string;
  px: number;
  weight: number;
  lines: CaptionLine[];
  role: "headline" | "subhead";
  box: { x: number; y: number; width: number; height: number };
}

export interface CaptionLayout {
  height: number;
  x: number;
  width: number;
  align: CaptionSpec["align"];
  blocks: CaptionBlock[];
}

export const DEFAULT_CAPTION: CaptionSpec = {
  enabled: false,
  headline: "Ship faster with confidence",
  subhead: "Clean visual launches without watermarks or accounts",
  align: "center",
  color: "auto",
  font: "display",
  size: 1,
};

export function captionActive(scene: Scene): boolean {
  const c = scene.caption;
  return Boolean(c && c.enabled && (c.headline.trim().length > 0 || c.subhead.trim().length > 0));
}

export function captionLayout(c: CaptionSpec, W: number, H: number): CaptionLayout {
  const short = Math.min(W, H);
  const margin = short * 0.085;
  const scaleFactor = c.size ?? (c.fontSize ? c.fontSize / 48 : 1);
  const hp = Math.max(16, Math.round(short * 0.072 * scaleFactor));
  const sp = Math.max(11, Math.round(short * 0.036 * scaleFactor));
  const maxW = Math.max(80, W - margin * 2);
  const hFont = `800 ${hp}px ${fontStack(c.font ?? "display")}`;
  const sFont = `500 ${sp}px ${fontStack("sans")}`;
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

export function fillTone(
  fill: BackgroundFill,
  palette: EnginePalette | null,
  assets?: AssetResolver,
): string {
  const f = fill.kind === "auto" ? resolveAutoFill(fill, palette) : fill;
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
    ctx.font = b.font.replace(/(\d+(?:\.\d+)?)px/, (_, v: string) => `${Number(v) * scale}px`);
    ctx.globalAlpha = b.role === "subhead" ? subAlpha : 1;
    for (const l of b.lines) ctx.fillText(l.text, x, l.y * scale);
  }
  ctx.restore();
}
