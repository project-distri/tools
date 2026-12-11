/**
 * @module engine/shadows
 *
 * Physically inspired 6-layer exponential elevation shadow and tinted ambient glow
 * synthesizer for Canvas 2D and WebGL2 floor shadow compositing.
 *
 * Role in app pipeline:
 * - Called by `drawSingleFramedSubject` (`engine/renderer2d.ts`) prior to painting
 *   each window/device shell to cast crisp contact + diffuse umbra shadows.
 * - Exports `computeTintedShadowRgb` and `computeGlowShadowRgb` for reuse by
 *   `engine/webglTilt.ts` when casting 3D tilted floor shadows.
 *
 * Inputs / Outputs:
 * - Accepts squircle geometry, `ShadowConfig`, backdrop tint hex, and glass-cutout flag.
 * - Mutates `ctx` (or a temporary offscreen `<canvas>` for glass cutouts).
 *
 * Critical Invariants & Gotchas:
 * - Exponential `2^k` step spacing (`k = 0..5`) mimics smooth multi-octave Gaussian
 *   falloff without banding, while `fastMode` reduces to `[1, 4]` for interactive scrubs.
 * - Translucent glass borders (`light-glass`, `dark-glass`, `liquid`) require rendering
 *   all 6 shadow fills onto an offscreen buffer and punching out the frame interior via
 *   `globalCompositeOperation = 'destination-out'`, otherwise the opaque caster fills
 *   darken behind the translucent bezel.
 */
import type { ShadowConfig } from '../types/studio';
import { hexToRgb, rgbToHsl } from './analysis';
import { traceSquircleRect } from './geometry';

/** Single offset/blur/opacity octave in the 6-layer exponential shadow stack. */
export interface ShadowStep {
  /** Horizontal shadow offset in logical `px`. */
  dx: number;
  /** Vertical shadow offset in logical `px`. */
  dy: number;
  /** Gaussian shadow blur radius in logical `px`. */
  blur: number;
  /** Layer alpha in `(0, 0.82]`. */
  alpha: number;
}

/**
 * Computes tinted shadow RGB (preserve H, cap S at 45%, drop L to 12-18%) per Section 5.2.
 * Converts the backdrop hex to HSL, clamps saturation and sets lightness to `14%`, then
 * converts back to RGB via standard HSL sextant chroma decomposition.
 */
export function computeTintedShadowRgb(hex: string): { r: number; g: number; b: number } {
  const { r, g, b } = hexToRgb(hex);
  const { h, s } = rgbToHsl(r, g, b);
  const sat = Math.min(45, s) / 100;
  const lig = 0.14;

  // HSL -> RGB sextant projection (C = chroma, X = secondary component, m = floor lightness)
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
 * Builds up to 6 exponentially spaced shadow layers (`2^0..2^5`) scaled by `elevation`
 * and `preset` (`'hug'`, `'spread'`, `'glow'`). When `fastMode` is true, returns only
 * 2 representative octaves (`[1, 4]`) for real-time drag responsiveness.
 */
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
      // Glow emits omnidirectionally (zero offset); directional presets bias Y 2x over X for natural overhead light
      dx: shadow.preset === 'glow' ? 0 : Math.cos(rad) * m * 0.5,
      dy: shadow.preset === 'glow' ? 0 : Math.sin(rad) * m,
      blur: m * 1.18,
      // Tight contact layers carry highest alpha, decaying linearly across wider diffuse layers
      alpha: Math.min(0.82, shadow.opacity * (0.21 - 0.024 * k)),
    };
  });
}

/**
 * Computes vibrant mid-lightness (`L = 52%`, `S` clamped `[45%, 85%]`) RGB aura color
 * from the backdrop hue for the `'glow'` shadow preset.
 */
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
    // Paint shadow steps onto an isolated canvas, punch out frame silhouette, then blit onto main canvas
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
      // Erase interior under translucent glass frame so only exterior shadow halo remains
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

  // Opaque-frame fast path: cast each shadow layer directly onto `ctx` (covered subsequently by frame fill)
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
