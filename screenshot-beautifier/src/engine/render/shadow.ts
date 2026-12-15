/**
 * Layered Off-Canvas Silhouette Drop Shadows
 * Ported from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import type { Point } from "../math/geometry";
import { type Path, tracePath } from "../math/path";
import { parseColor } from "../math/color";
import type { ShadowLayer } from "../scene/types";
import { type Ctx2D, type ImageLike, type RenderEnvironment, get2d } from "./env";

export interface ShadowDrawInput {
  layers: ShadowLayer[];
  color: string;
  unit: number;
  silhouette: (spreadCu: number) => Path;
  canvasWidth: number;
  canvasHeight: number;
}

export function drawShadows(ctx: Ctx2D, input: ShadowDrawInput): void {
  const { layers, unit } = input;
  if (layers.length === 0) return;
  const c = parseColor(input.color);
  const off = Math.ceil(input.canvasWidth + input.canvasHeight + 10000);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const l of layers) {
    const path = input.silhouette(l.spread);
    ctx.shadowColor = `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.min(1, l.opacity * c.a)})`;
    ctx.shadowBlur = l.blur * unit;
    ctx.shadowOffsetX = l.x * unit + off;
    ctx.shadowOffsetY = l.y * unit;
    ctx.beginPath();
    tracePath(ctx, translatePath(path, -off, 0));
    ctx.fillStyle = "#000";
    ctx.fill();
  }
  ctx.restore();
}

function translatePath(path: Path, dx: number, dy: number): Path {
  return path.map((c) => {
    switch (c.op) {
      case "M":
      case "L":
        return { ...c, x: c.x + dx, y: c.y + dy };
      case "C":
        return {
          ...c,
          x1: c.x1 + dx,
          y1: c.y1 + dy,
          x2: c.x2 + dx,
          y2: c.y2 + dy,
          x: c.x + dx,
          y: c.y + dy,
        };
      case "A":
        return { ...c, cx: c.cx + dx, cy: c.cy + dy };
      default:
        return c;
    }
  });
}

export function affinePath(
  path: Path,
  m: { a: number; b: number; c: number; d: number; e: number; f: number },
): Path {
  const tp = (x: number, y: number): Point => ({
    x: m.a * x + m.c * y + m.e,
    y: m.b * x + m.d * y + m.f,
  });
  const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
  const rot = Math.atan2(m.b, m.a);
  return path.map((cmd) => {
    switch (cmd.op) {
      case "M":
      case "L": {
        const p = tp(cmd.x, cmd.y);
        return { ...cmd, x: p.x, y: p.y };
      }
      case "C": {
        const p1 = tp(cmd.x1, cmd.y1);
        const p2 = tp(cmd.x2, cmd.y2);
        const p = tp(cmd.x, cmd.y);
        return { op: "C", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, x: p.x, y: p.y };
      }
      case "A": {
        const p = tp(cmd.cx, cmd.cy);
        return { op: "A", cx: p.x, cy: p.y, r: cmd.r * scale, a0: cmd.a0 + rot, a1: cmd.a1 + rot };
      }
      default:
        return cmd;
    }
  });
}

/**
 * Alpha-silhouette drop shadow pass for photo hardware PNGs whose alpha boundary
 * is irregular (angled phones, laptops with decks, Apple Watch bands).
 * Casts all shadow layers into an isolated tight buffer cleanly underneath the device.
 */
export function drawAlphaShadows(
  ctx: Ctx2D,
  input: {
    env: RenderEnvironment;
    source: ImageLike;
    drawX: number;
    drawY: number;
    drawW: number;
    drawH: number;
    layers: ShadowLayer[];
    color: string;
    unit: number;
    canvasWidth: number;
    canvasHeight: number;
  },
): void {
  const { env, source, drawX, drawY, drawW, drawH, layers, color, unit, canvasWidth, canvasHeight } = input;
  if (layers.length === 0) return;

  let maxPad = 0;
  for (const l of layers) {
    maxPad = Math.max(maxPad, l.blur * unit * 2 + (Math.abs(l.x) + Math.abs(l.y)) * unit + 8);
  }

  const bx = Math.max(0, Math.floor(drawX - maxPad));
  const by = Math.max(0, Math.floor(drawY - maxPad));
  const ex = Math.min(canvasWidth, Math.ceil(drawX + drawW + maxPad));
  const ey = Math.min(canvasHeight, Math.ceil(drawY + drawH + maxPad));
  const bw = ex - bx;
  const bh = ey - by;
  if (bw <= 0 || bh <= 0) return;

  const c = parseColor(color);
  const shBuf = env.createCanvas(bw, bh);
  const shCtx = get2d(shBuf);

  for (const l of layers) {
    shCtx.save();
    shCtx.shadowColor = `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.min(1, l.opacity * c.a)})`;
    shCtx.shadowBlur = l.blur * unit;
    shCtx.shadowOffsetX = l.x * unit;
    shCtx.shadowOffsetY = l.y * unit;
    shCtx.drawImage(source, drawX - bx, drawY - by, drawW, drawH);
    shCtx.restore();
  }

  shCtx.save();
  shCtx.globalCompositeOperation = "destination-out";
  shCtx.drawImage(source, drawX - bx, drawY - by, drawW, drawH);
  shCtx.restore();

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(shBuf, bx, by);
  ctx.restore();
}
