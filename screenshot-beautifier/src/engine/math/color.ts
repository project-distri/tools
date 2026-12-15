/**
 * @fileoverview Perceptual OKLab / OKLCH Color Math and CSS Parsing for DistriDash Screenshot Beautifier.
 *
 * Architectural position:
 *   Shared color foundation consumed across palette quantization & extraction (`src/engine/palette/*`),
 *   auto background synthesis (`suggest.ts`), tone lightness heuristics (`src/engine/analysis/tone.ts`),
 *   caption contrast switching (`src/engine/layout/caption.ts`), and Canvas 2D backdrop/shadow rendering.
 *
 * Coordinate spaces & invariants:
 * - {@link RGBA}: 8-bit sRGB channels `r, g, b ∈ [0..255]` and normalized linear alpha `a ∈ [0..1]`.
 * - Linear RGB: un-gamma-encoded `[0..1]` intensities converted via IEC 61966-2-1 sRGB transfer LUT.
 * - {@link OKLab}: perceptually uniform lightness `L ∈ [0..1]` and opponent axes `a` (green–red), `b` (blue–yellow).
 * - {@link OKLCH}: cylindrical form `{ L, C, h }` with chroma `C >= 0` and hue `h ∈ [0, 360)`.
 * - Out-of-gamut OKLCH colors are mapped back into the sRGB gamut via a 20-step chroma binary search
 *   preserving perceptual lightness `L` and hue `h`.
 *
 * Primary exports:
 * - Types: {@link RGBA}, {@link OKLab}, {@link OKLCH}
 * - Parsing & formatting: {@link isColor}, {@link parseColor}, {@link tryParseColor}, {@link toHex},
 *   {@link normalizeColor}, {@link toCss}, {@link withAlpha}
 * - Color-space math: {@link srgbByteToLinear}, {@link linearToSrgbByte}, {@link rgbToOklab},
 *   {@link linearRgbToOklab}, {@link oklabToLinearRgb}, {@link oklabToRgb}, {@link oklabToOklch},
 *   {@link oklchToOklab}, {@link colorToOklch}, {@link deltaE}, {@link oklchToHex}, {@link mixColors}, {@link isDark}
 */

/** Parsed color with 8-bit sRGB channels (`0..255`) and unit alpha (`0..1`). */
export interface RGBA {
  /** Red channel in `[0..255]`. */
  r: number;
  /** Green channel in `[0..255]`. */
  g: number;
  /** Blue channel in `[0..255]`. */
  b: number;
  /** Opacity in `[0..1]`. */
  a: number;
}

/** Perceptually uniform OKLab color coordinates. */
export interface OKLab {
  /** Perceptual lightness in `[0..1]`. */
  L: number;
  /** Green-to-red opponent axis. */
  a: number;
  /** Blue-to-yellow opponent axis. */
  b: number;
}

/** Cylindrical representation of OKLab (Lightness, Chroma, Hue angle in degrees). */
export interface OKLCH {
  /** Perceptual lightness in `[0..1]`. */
  L: number;
  /** Chroma (radial saturation magnitude `>= 0`). */
  C: number;
  /** Hue angle in degrees `[0, 360)`. */
  h: number;
}

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_RE =
  /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/i;

const NAMED_COLORS: Record<string, RGBA> = {
  black: { r: 0, g: 0, b: 0, a: 1 },
  white: { r: 255, g: 255, b: 255, a: 1 },
  transparent: { r: 0, g: 0, b: 0, a: 0 },
};

/**
 * Type guard verifying whether `value` is a supported CSS hex, `rgb()`/`rgba()`, or named color literal.
 *
 * @param value Unknown candidate value.
 * @returns `true` if `value` is a parseable color string.
 */
export function isColor(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const s = value.trim().toLowerCase();
  return s in NAMED_COLORS || HEX_RE.test(s) || RGB_RE.test(s);
}

/**
 * Parse a CSS hex (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`), `rgb(...)`, `rgba(...)`, or named color string.
 *
 * @param input CSS color literal string.
 * @returns Parsed {@link RGBA} object.
 * @throws Error when `input` does not match any supported format.
 */
export function parseColor(input: string): RGBA {
  const s = input.trim();
  const named = NAMED_COLORS[s.toLowerCase()];
  if (named) return { ...named };

  const hex = HEX_RE.exec(s);
  if (hex) {
    let h = hex[1]!;
    if (h.length <= 4) {
      // Expand shorthand `#rgb` / `#rgba` nibbles to 8-bit channels.
      h = h
        .split("")
        .map((c) => c + c)
        .join("");
    }
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }

  const rgb = RGB_RE.exec(s);
  if (rgb) {
    const alphaRaw = rgb[4];
    let a = 1;
    if (alphaRaw !== undefined) {
      a = alphaRaw.endsWith("%") ? parseFloat(alphaRaw) / 100 : parseFloat(alphaRaw);
    }
    return {
      r: clamp255(parseFloat(rgb[1]!)),
      g: clamp255(parseFloat(rgb[2]!)),
      b: clamp255(parseFloat(rgb[3]!)),
      a: clamp01(a),
    };
  }

  throw new Error(`Invalid colour: ${input}`);
}

/**
 * Non-throwing wrapper around {@link parseColor}.
 *
 * @param input CSS color string.
 * @returns Parsed {@link RGBA}, or `null` when malformed.
 */
export function tryParseColor(input: string): RGBA | null {
  try {
    return parseColor(input);
  } catch {
    return null;
  }
}

/**
 * Serialize an {@link RGBA} struct as a lowercase `#rrggbb` (when opaque) or `#rrggbbaa` hex string.
 *
 * @param c Source {@link RGBA} color.
 * @returns Normalized 6- or 8-digit hex string.
 */
export function toHex(c: RGBA): string {
  const h = (n: number) => Math.round(clamp255(n)).toString(16).padStart(2, "0");
  const base = `#${h(c.r)}${h(c.g)}${h(c.b)}`;
  const a = Math.round(clamp01(c.a) * 255);
  return a === 255 ? base : `${base}${a.toString(16).padStart(2, "0")}`;
}

/**
 * Parse and re-serialize any supported CSS color string into canonical hex format.
 *
 * @param input CSS color string.
 * @returns Canonical `#rrggbb` or `#rrggbbaa` hex string.
 */
export function normalizeColor(input: string): string {
  return toHex(parseColor(input));
}

/**
 * Format a color string or {@link RGBA} into a Canvas 2D compatible `rgba(r, g, b, a)` string.
 *
 * @param color Source CSS color string or {@link RGBA}.
 * @param alpha Extra opacity multiplier combined multiplicatively with the color's alpha (`1` by default).
 * @returns Formatted `rgba(...)` string with alpha rounded to 4 decimal places.
 */
export function toCss(color: string | RGBA, alpha = 1): string {
  const c = typeof color === "string" ? parseColor(color) : color;
  const a = clamp01(c.a * alpha);
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${roundTo(a, 4)})`;
}

/**
 * Replace the alpha channel of `color` and return canonical hex (`#rrggbb` or `#rrggbbaa`).
 *
 * @param color Source CSS color string.
 * @param alpha Replacement opacity in `[0..1]`.
 * @returns Hex color string with updated alpha.
 */
export function withAlpha(color: string, alpha: number): string {
  const c = parseColor(color);
  return toHex({ ...c, a: clamp01(alpha) });
}

// Precomputed 256-entry IEC 61966-2-1 sRGB-to-linear transfer lookup table to avoid Math.pow in pixel loops.
const SRGB_TO_LINEAR = /* @__PURE__ */ (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    t[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return t;
})();

/**
 * Convert an 8-bit sRGB channel value (`0..255`) to linear light `[0..1]` via lookup table.
 *
 * @param v Channel value in `[0..255]`.
 * @returns Linear light intensity in `[0..1]`.
 */
export function srgbByteToLinear(v: number): number {
  return SRGB_TO_LINEAR[Math.max(0, Math.min(255, Math.round(v)))]!;
}

/**
 * Convert a linear light intensity `[0..1]` back to clamped 8-bit sRGB `[0..255]` (unrounded float).
 *
 * @param v Linear RGB channel intensity.
 * @returns sRGB channel value clamped to `[0..255]`.
 */
export function linearToSrgbByte(v: number): number {
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.max(v, 0), 1 / 2.4) - 0.055;
  return clamp255(c * 255);
}

/**
 * Convert 8-bit sRGB channels `[0..255]` to perceptual {@link OKLab}.
 *
 * @param r Red channel `[0..255]`.
 * @param g Green channel `[0..255]`.
 * @param b Blue channel `[0..255]`.
 * @returns Perceptual {@link OKLab} color.
 */
export function rgbToOklab(r: number, g: number, b: number): OKLab {
  return linearRgbToOklab(srgbByteToLinear(r), srgbByteToLinear(g), srgbByteToLinear(b));
}

/**
 * Convert linear sRGB `[0..1]` components to {@link OKLab} via LMS cone response and cube-root compression.
 *
 * @param lr Linear red `[0..1]`.
 * @param lg Linear green `[0..1]`.
 * @param lb Linear blue `[0..1]`.
 * @returns Perceptual {@link OKLab} tuple.
 */
export function linearRgbToOklab(lr: number, lg: number, lb: number): OKLab {
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/**
 * Convert {@link OKLab} coordinates back to unclamped linear sRGB `[r, g, b]`.
 * Out-of-gamut inputs may produce values slightly outside `[0..1]`.
 *
 * @param lab Input {@link OKLab} color.
 * @returns Unclamped `[lr, lg, lb]` linear RGB triple.
 */
export function oklabToLinearRgb(lab: OKLab): [number, number, number] {
  const l_ = lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m_ = lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s_ = lab.L - 0.0894841775 * lab.a - 1.291485548 * lab.b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/**
 * Convert {@link OKLab} to clamped sRGB {@link RGBA} with optional alpha.
 *
 * @param lab Input {@link OKLab} color.
 * @param alpha Output opacity in `[0..1]` (defaults to `1`).
 * @returns Clamped {@link RGBA} value.
 */
export function oklabToRgb(lab: OKLab, alpha = 1): RGBA {
  const [r, g, b] = oklabToLinearRgb(lab);
  return { r: linearToSrgbByte(r), g: linearToSrgbByte(g), b: linearToSrgbByte(b), a: alpha };
}

/**
 * Convert Cartesian {@link OKLab} coordinates to cylindrical {@link OKLCH}.
 *
 * @param lab Input {@link OKLab} color.
 * @returns Cylindrical {@link OKLCH} with hue wrapped to `[0, 360)`.
 */
export function oklabToOklch(lab: OKLab): OKLCH {
  const C = Math.hypot(lab.a, lab.b);
  let h = (Math.atan2(lab.b, lab.a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { L: lab.L, C, h };
}

/**
 * Convert cylindrical {@link OKLCH} coordinates to Cartesian {@link OKLab}.
 *
 * @param lch Input {@link OKLCH} color.
 * @returns Cartesian {@link OKLab} color.
 */
export function oklchToOklab(lch: OKLCH): OKLab {
  const rad = (lch.h * Math.PI) / 180;
  return { L: lch.L, a: lch.C * Math.cos(rad), b: lch.C * Math.sin(rad) };
}

/**
 * Parse a CSS color string directly into perceptual {@link OKLCH} coordinates.
 *
 * @param color CSS color string.
 * @returns Cylindrical {@link OKLCH} representation.
 */
export function colorToOklch(color: string): OKLCH {
  const c = parseColor(color);
  return oklabToOklch(rgbToOklab(c.r, c.g, c.b));
}

/**
 * Compute Euclidean perceptual distance between two {@link OKLab} colors.
 *
 * @param a First {@link OKLab} color.
 * @param b Second {@link OKLab} color.
 * @returns Non-negative perceptual distance.
 */
export function deltaE(a: OKLab, b: OKLab): number {
  return Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b);
}

// Allow tiny floating-point tolerance (`1e-4`) so boundary grays/primaries do not trigger unnecessary clipping.
function inGamut([r, g, b]: [number, number, number], eps = 1e-4): boolean {
  return r >= -eps && r <= 1 + eps && g >= -eps && g <= 1 + eps && b >= -eps && b <= 1 + eps;
}

/**
 * Convert an {@link OKLCH} color to an in-gamut hex string, clamping chroma via binary search
 * when the target chromaticity exceeds the sRGB gamut boundary (preserving `L` and `h`).
 *
 * @param lch Desired {@link OKLCH} color.
 * @param alpha Output opacity in `[0..1]` (defaults to `1`).
 * @returns Gamut-mapped hex color string.
 */
export function oklchToHex(lch: OKLCH, alpha = 1): string {
  let lo = 0;
  let hi = lch.C;
  let lab = oklchToOklab(lch);
  if (!inGamut(oklabToLinearRgb(lab))) {
    // 20 iterations converge chroma error below ~1e-6 while holding lightness L and hue h constant.
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      lab = oklchToOklab({ ...lch, C: mid });
      if (inGamut(oklabToLinearRgb(lab))) lo = mid;
      else hi = mid;
    }
    lab = oklchToOklab({ ...lch, C: lo });
  }
  return toHex(oklabToRgb(lab, alpha));
}

/**
 * Perceptually interpolate between two CSS colors in {@link OKLab} space (avoiding muddy sRGB midpoints).
 *
 * @param a Start CSS color string (`t = 0`).
 * @param b End CSS color string (`t = 1`).
 * @param t Interpolation factor in `[0..1]`.
 * @returns Interpolated hex color string with linearly blended alpha.
 */
export function mixColors(a: string, b: string, t: number): string {
  const ca = parseColor(a);
  const cb = parseColor(b);
  const la = rgbToOklab(ca.r, ca.g, ca.b);
  const lb = rgbToOklab(cb.r, cb.g, cb.b);
  const lab = {
    L: la.L + (lb.L - la.L) * t,
    a: la.a + (lb.a - la.a) * t,
    b: la.b + (lb.b - la.b) * t,
  };
  return toHex(oklabToRgb(lab, ca.a + (cb.a - ca.a) * t));
}

/**
 * Heuristic darkness test using OKLab perceptual lightness (`L < 0.6`).
 *
 * @param color CSS color string.
 * @returns `true` when light foreground text should be paired against `color`.
 */
export function isDark(color: string): boolean {
  return colorToOklch(color).L < 0.6;
}

function clamp255(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function roundTo(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
