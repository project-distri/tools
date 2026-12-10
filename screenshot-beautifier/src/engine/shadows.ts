import type { ShadowConfig } from '../types/studio';
import { hexToRgb, rgbToHsl } from './analysis';
import { traceSquircleRect } from './geometry';

export interface ShadowStep {
  dx: number;
  dy: number;
  blur: number;
  alpha: number;
}

/**
 * Computes tinted shadow RGB (preserve H, cap S at 45%, drop L to 12-18%) per Section 5.2
 */
export function computeTintedShadowRgb(hex: string): { r: number; g: number; b: number } {
  const { r, g, b } = hexToRgb(hex);
  const { h, s } = rgbToHsl(r, g, b);
  const sat = Math.min(45, s) / 100;
  const lig = 0.14;

  // HSL -> RGB
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0, g1 = 0, b1 = 0;
  if (hp < 1) [r1, g1, b1] = [c, x, 0];
  else if (hp < 2) [r1, g1, b1] = [x, c, 0];
  else if (hp < 3) [r1, g1, b1] = [0, c, x];
  else if (hp < 4) [r1, g1, b1] = [0, x, c];
  else if (hp < 5) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  const m = lig - c / 2;
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

export function buildSixShadowSteps(shadow: ShadowConfig, fastMode = false): ShadowStep[] {
  if (shadow.preset === 'none' || shadow.elevation <= 0 || shadow.opacity <= 0) {
    return [];
  }

  const rad = (shadow.angleDeg * Math.PI) / 180;
  const presetMult =
    shadow.preset === 'hug' ? 0.55 : shadow.preset === 'glow' ? 1.45 : 1;
  const elevFactor = (shadow.elevation / 50) * presetMult;

  const indices = fastMode ? [1, 4] : [0, 1, 2, 3, 4, 5];
  return indices.map((k) => {
    const m = Math.pow(2, k) * elevFactor;
    return {
      dx: shadow.preset === 'glow' ? 0 : Math.cos(rad) * m * 0.5,
      dy: shadow.preset === 'glow' ? 0 : Math.sin(rad) * m,
      blur: m * 1.18,
      alpha: Math.min(0.82, shadow.opacity * (0.21 - 0.024 * k)),
    };
  });
}

export function computeGlowShadowRgb(hex: string): { r: number; g: number; b: number } {
  const { r, g, b } = hexToRgb(hex);
  const { h, s } = rgbToHsl(r, g, b);
  const sat = Math.min(85, Math.max(45, s)) / 100;
  const lig = 0.52;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0, g1 = 0, b1 = 0;
  if (hp < 1) [r1, g1, b1] = [c, x, 0];
  else if (hp < 2) [r1, g1, b1] = [x, c, 0];
  else if (hp < 3) [r1, g1, b1] = [0, c, x];
  else if (hp < 4) [r1, g1, b1] = [0, x, c];
  else if (hp < 5) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  const m = lig - c / 2;
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

/**
 * Renders 6-layer directional shadow with glass-safe offscreen interior cutout
 * (`destination-out`) so translucent glass borders never darken (Section 5.2 #3).
 */
export function drawSixLayerShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  smoothing: number,
  shadow: ShadowConfig,
  backdropTintHex: string,
  glassSafeCutout: boolean,
  canvasW: number,
  canvasH: number,
  fastMode = false
): void {
  const steps = buildSixShadowSteps(shadow, fastMode);
  if (steps.length === 0) return;

  const baseRgb =
    shadow.preset === 'glow'
      ? computeGlowShadowRgb(backdropTintHex)
      : shadow.tintFromBackdrop
        ? computeTintedShadowRgb(backdropTintHex)
        : hexToRgb(shadow.customColor || '#090D16');

  // Anchor spread/hug shadows deeper toward ambient black so depth stays crisp on dark backdrops
  const tintRgb =
    shadow.preset === 'glow'
      ? baseRgb
      : {
          r: Math.round(baseRgb.r * 0.32),
          g: Math.round(baseRgb.g * 0.32),
          b: Math.round(baseRgb.b * 0.32),
        };

  if (glassSafeCutout && typeof document !== 'undefined') {
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.round(canvasW));
    off.height = Math.max(1, Math.round(canvasH));
    const oCtx = off.getContext('2d');
    if (oCtx) {
      for (const s of steps) {
        oCtx.save();
        oCtx.shadowColor = `rgba(${tintRgb.r}, ${tintRgb.g}, ${tintRgb.b}, ${s.alpha})`;
        oCtx.shadowOffsetX = s.dx;
        oCtx.shadowOffsetY = s.dy;
        oCtx.shadowBlur = s.blur;
        oCtx.fillStyle = `rgba(${tintRgb.r}, ${tintRgb.g}, ${tintRgb.b}, 0.9)`;
        oCtx.beginPath();
        traceSquircleRect(oCtx, x, y, w, h, radius, smoothing);
        oCtx.fill();
        oCtx.restore();
      }
      oCtx.save();
      oCtx.globalCompositeOperation = 'destination-out';
      oCtx.fillStyle = '#000000';
      oCtx.beginPath();
      traceSquircleRect(oCtx, x, y, w, h, radius, smoothing);
      oCtx.fill();
      oCtx.restore();

      ctx.drawImage(off, 0, 0, canvasW, canvasH);
      return;
    }
  }

  for (const s of steps) {
    ctx.save();
    ctx.shadowColor = `rgba(${tintRgb.r}, ${tintRgb.g}, ${tintRgb.b}, ${s.alpha})`;
    ctx.shadowOffsetX = s.dx;
    ctx.shadowOffsetY = s.dy;
    ctx.shadowBlur = s.blur;
    ctx.fillStyle = `rgba(${tintRgb.r}, ${tintRgb.g}, ${tintRgb.b}, ${Math.min(0.85, s.alpha + 0.1)})`;
    ctx.beginPath();
    traceSquircleRect(ctx, x, y, w, h, radius, smoothing);
    ctx.fill();
    ctx.restore();
  }
}
