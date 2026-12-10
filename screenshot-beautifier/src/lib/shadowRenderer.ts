import { hexToRgb } from './colorAnalysis';

export interface ShadowLayerSpec {
  offsetX: number;
  offsetY: number;
  blur: number;
  alpha: number;
}

const FULL_LAYERS: ShadowLayerSpec[] = [
  { offsetX: 0.5, offsetY: 1, blur: 2, alpha: 0.14 },
  { offsetX: 1, offsetY: 2, blur: 4, alpha: 0.12 },
  { offsetX: 2, offsetY: 5, blur: 10, alpha: 0.11 },
  { offsetX: 4, offsetY: 12, blur: 24, alpha: 0.12 },
  { offsetX: 7, offsetY: 22, blur: 44, alpha: 0.14 },
];

const FAST_LAYERS: ShadowLayerSpec[] = [
  { offsetX: 1, offsetY: 3, blur: 6, alpha: 0.18 },
  { offsetX: 5, offsetY: 16, blur: 32, alpha: 0.22 },
];

export function getShadowLayers(shadowPercent: number, fastMode = false): ShadowLayerSpec[] {
  const intensity = Math.max(0, Math.min(100, shadowPercent)) / 100;
  if (intensity <= 0) {
    return [];
  }
  const scale = 0.25 + intensity * 1.15;
  const source = fastMode ? FAST_LAYERS : FULL_LAYERS;
  return source.map((layer) => ({
    offsetX: layer.offsetX * scale,
    offsetY: layer.offsetY * scale,
    blur: layer.blur * scale,
    alpha: Math.min(0.42, layer.alpha * (0.4 + intensity * 0.9)),
  }));
}

export function traceRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radii: number | [number, number, number, number]
): void {
  const [tl, tr, br, bl] =
    typeof radii === 'number' ? [radii, radii, radii, radii] : radii;

  const maxR = Math.min(width, height) / 2;
  const rTL = Math.max(0, Math.min(maxR, tl));
  const rTR = Math.max(0, Math.min(maxR, tr));
  const rBR = Math.max(0, Math.min(maxR, br));
  const rBL = Math.max(0, Math.min(maxR, bl));

  ctx.beginPath();
  ctx.moveTo(x + rTL, y);
  ctx.lineTo(x + width - rTR, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + rTR);
  ctx.lineTo(x + width, y + height - rBR);
  ctx.quadraticCurveTo(x + width, y + height, x + width - rBR, y + height);
  ctx.lineTo(x + rBL, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - rBL);
  ctx.lineTo(x, y + rTL);
  ctx.quadraticCurveTo(x, y, x + rTL, y);
  ctx.closePath();
}

export function drawLayeredFrameShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  shadowPercent: number,
  tintHex: string,
  fastMode = false
): void {
  const layers = getShadowLayers(shadowPercent, fastMode);
  if (layers.length === 0) {
    return;
  }

  const { r, g, b } = hexToRgb(tintHex);
  const darkR = Math.round(r * 0.35);
  const darkG = Math.round(g * 0.35);
  const darkB = Math.round(b * 0.35);

  for (const layer of layers) {
    ctx.save();
    ctx.shadowColor = `rgba(${darkR}, ${darkG}, ${darkB}, ${layer.alpha})`;
    ctx.shadowOffsetX = layer.offsetX;
    ctx.shadowOffsetY = layer.offsetY;
    ctx.shadowBlur = layer.blur;
    ctx.fillStyle = `rgba(${darkR}, ${darkG}, ${darkB}, ${Math.min(0.9, layer.alpha + 0.15)})`;
    traceRoundedRectPath(ctx, x, y, width, height, radius);
    ctx.fill();
    ctx.restore();
  }
}
