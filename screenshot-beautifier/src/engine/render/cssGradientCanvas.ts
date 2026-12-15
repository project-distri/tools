/**
 * @fileoverview Deterministic CSS Gradient & Multi-Layer Stack Painter for Canvas 2D
 *
 * Parses arbitrary CSS `background-image` strings—supporting `linear-gradient`,
 * `repeating-linear-gradient`, `radial-gradient`, `repeating-radial-gradient`,
 * `conic-gradient`, `repeating-conic-gradient`, solid colors, and comma-separated
 * multi-layer gradient stacks—and paints them directly onto a 2D canvas.
 *
 * Architectural role:
 * Called by `src/engine/render/background.ts` when `BackgroundFill.kind === "css"` so
 * multi-layer preset gradients and ambient glow stacks render pixel-identically
 * on the interactive Stage, inside `OffscreenCanvas` thumbnail workers, and during
 * 4K raster/video exports without depending on DOM CSS engine evaluation.
 *
 * Primary export:
 * - {@link drawCssGradientStack}
 */
import { degToRad } from "../math/geometry";
import { toCss, tryParseColor } from "../math/color";
import type { Ctx2D } from "./env";

/**
 * Splits a CSS list on top-level commas while ignoring commas nested inside
 * color functions (`rgb(...)`, `rgba(...)`) or nested gradient argument parentheses.
 *
 * @param input - Raw CSS background stack or gradient argument list.
 * @returns Trimmed top-level segments.
 */
function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = input.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

/** Parsed CSS gradient color stop with optional explicit position (`0..1` fraction or `px`). */
interface ParsedStop {
  color: string;
  pos?: number; // 0..1 or px
  isPx?: boolean;
}

/**
 * Parses gradient stop tokens (e.g. `"#ff4f7b 20%"`, `"rgba(0,0,0,0.4) 12px"`, `"white"`)
 * and interpolates missing stop offsets evenly between defined neighbors per CSS Images Level 3.
 *
 * @param tokens - Raw stop argument strings following any direction/shape preamble.
 * @returns Resolved stops with numeric `pos` populated on every entry.
 */
function parseColorStops(tokens: string[]): ParsedStop[] {
  const rawStops = tokens.map((tok): ParsedStop => {
    const t = tok.trim();
    const match = t.match(/^(.*?)\s+(-?[\d.]+(%|px|deg)?)$/i);
    if (match && tryParseColor(match[1]!.trim())) {
      const val = parseFloat(match[2]!);
      const unit = (match[3] || "%").toLowerCase();
      if (unit === "px") return { color: match[1]!.trim(), pos: val, isPx: true };
      if (unit === "deg") return { color: match[1]!.trim(), pos: val / 360 };
      return { color: match[1]!.trim(), pos: val / 100 };
    }
    return { color: tryParseColor(t) ? t : "#000000" };
  });

  // Fill implicit start/end and linearly interpolate any omitted intermediate stop positions.
  if (rawStops.length > 0) {
    if (rawStops[0]!.pos === undefined) rawStops[0]!.pos = 0;
    if (rawStops[rawStops.length - 1]!.pos === undefined) {
      rawStops[rawStops.length - 1]!.pos = rawStops[0]!.isPx ? 20 : 1;
    }
    for (let i = 0; i < rawStops.length; i++) {
      if (rawStops[i]!.pos !== undefined) continue;
      let nextIdx = i + 1;
      while (nextIdx < rawStops.length && rawStops[nextIdx]!.pos === undefined) nextIdx++;
      const p0 = rawStops[i - 1]!.pos!;
      const p1 = rawStops[nextIdx]!.pos!;
      const span = nextIdx - (i - 1);
      for (let j = i; j < nextIdx; j++) {
        rawStops[j]!.pos = p0 + ((p1 - p0) * (j - (i - 1))) / span;
      }
    }
  }
  return rawStops;
}

/**
 * Computes CSS-spec gradient line endpoints `(x0, y0) -> (x1, y1)` and total length
 * for an `angleDeg` clockwise from 12 o'clock across a `w x h` rectangle.
 */
function linearEndpoints(angleDeg: number, w: number, h: number) {
  const a = degToRad(angleDeg);
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  // Projection of rectangle corners onto the gradient axis gives exact corner-to-corner span.
  const len = Math.abs(w * dx) + Math.abs(h * dy);
  const cx = w / 2;
  const cy = h / 2;
  return {
    x0: cx - (dx * len) / 2,
    y0: cy - (dy * len) / 2,
    x1: cx + (dx * len) / 2,
    y1: cy + (dy * len) / 2,
    len,
  };
}

/** Extracts `"at X% Y%"` center coordinates from a radial or conic preamble, defaulting to center `(0.5w, 0.5h)`. */
function parsePositionCoords(spec: string, w: number, h: number): { cx: number; cy: number } {
  const atMatch = spec.match(/\bat\s+([\d.]+)%\s+([\d.]+)%/i);
  if (atMatch) {
    return {
      cx: (parseFloat(atMatch[1]!) / 100) * w,
      cy: (parseFloat(atMatch[2]!) / 100) * h,
    };
  }
  return { cx: w * 0.5, cy: h * 0.5 };
}

/**
 * Parses and paints a single CSS gradient function or flat fallback color layer across `w x h`.
 */
function drawGradientLayer(ctx: Ctx2D, layer: string, w: number, h: number): void {
  const m = layer.trim().match(/^([a-z-]+)\((.*)\)$/i);
  if (!m) {
    const col = tryParseColor(layer.trim());
    if (col) {
      ctx.fillStyle = toCss(col);
      ctx.fillRect(0, 0, w, h);
    }
    return;
  }

  const fn = m[1]!.toLowerCase();
  const args = splitTopLevelCommas(m[2]!);
  if (args.length === 0) return;

  if (fn === "linear-gradient" || fn === "repeating-linear-gradient") {
    let angle = 180;
    let stopStartIdx = 0;
    const first = args[0]!.trim().toLowerCase();
    if (first.endsWith("deg")) {
      angle = parseFloat(first);
      stopStartIdx = 1;
    } else if (first.startsWith("to ")) {
      if (first.includes("right") && first.includes("bottom")) angle = 135;
      else if (first.includes("right") && first.includes("top")) angle = 45;
      else if (first.includes("right")) angle = 90;
      else if (first.includes("left")) angle = 270;
      else if (first.includes("top")) angle = 0;
      stopStartIdx = 1;
    }

    const stops = parseColorStops(args.slice(stopStartIdx));
    const line = linearEndpoints(angle, w, h);
    const grad = ctx.createLinearGradient(line.x0, line.y0, line.x1, line.y1);

    if (fn === "repeating-linear-gradient" && stops.some((s) => s.isPx)) {
      const periodPx = Math.max(2, stops[stops.length - 1]!.pos ?? 10);
      // Cap explicit stop repetition to 200 periods to keep CanvasGradient stop tables bounded.
      const reps = Math.min(200, Math.ceil(line.len / periodPx));
      for (let rep = 0; rep < reps; rep++) {
        for (const st of stops) {
          const offset = Math.min(1, Math.max(0, (rep * periodPx + (st.pos ?? 0)) / line.len));
          grad.addColorStop(offset, toCss(st.color));
        }
      }
    } else {
      for (const st of stops) {
        const offset = st.isPx ? Math.min(1, Math.max(0, (st.pos ?? 0) / Math.max(1, line.len))) : Math.min(1, Math.max(0, st.pos ?? 0));
        grad.addColorStop(offset, toCss(st.color));
      }
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    return;
  }

  if (fn === "radial-gradient" || fn === "repeating-radial-gradient") {
    const first = args[0]!.trim();
    const hasPosOrShape = !tryParseColor(first.split(/\s+/)[0] ?? "");
    const { cx, cy } = hasPosOrShape ? parsePositionCoords(first, w, h) : { cx: w / 2, cy: h / 2 };
    const stops = parseColorStops(args.slice(hasPosOrShape ? 1 : 0));
    const isCircle = first.toLowerCase().includes("circle");
    const maxDist = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
    const radius = isCircle ? Math.max(w, h) * 0.65 : maxDist * 0.85;

    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, radius));
    if (fn === "repeating-radial-gradient" && stops.some((s) => s.isPx)) {
      const periodPx = Math.max(2, stops[stops.length - 1]!.pos ?? 4);
      const reps = Math.min(180, Math.ceil(radius / periodPx));
      for (let rep = 0; rep < reps; rep++) {
        for (const st of stops) {
          const offset = Math.min(1, Math.max(0, (rep * periodPx + (st.pos ?? 0)) / radius));
          grad.addColorStop(offset, toCss(st.color));
        }
      }
    } else {
      for (const st of stops) {
        const offset = st.isPx ? Math.min(1, Math.max(0, (st.pos ?? 0) / radius)) : Math.min(1, Math.max(0, st.pos ?? 0));
        grad.addColorStop(offset, toCss(st.color));
      }
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    return;
  }

  if (fn === "conic-gradient" || fn === "repeating-conic-gradient") {
    const first = args[0]!.trim();
    const hasMeta = !tryParseColor(first.split(/\s+/)[0] ?? "");
    let fromDeg = 0;
    if (hasMeta) {
      const fromMatch = first.match(/from\s+(-?[\d.]+)deg/i);
      if (fromMatch) fromDeg = parseFloat(fromMatch[1]!);
    }
    const { cx, cy } = hasMeta ? parsePositionCoords(first, w, h) : { cx: w / 2, cy: h / 2 };
    const stops = parseColorStops(args.slice(hasMeta ? 1 : 0));

    // CSS `from 0deg` starts at 12 o'clock; Canvas `createConicGradient` 0 rad starts at 3 o'clock (-90deg offset).
    const grad = ctx.createConicGradient(degToRad(fromDeg - 90), cx, cy);
    for (const st of stops) {
      grad.addColorStop(Math.min(1, Math.max(0, st.pos ?? 0)), toCss(st.color));
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
}

/**
 * Paints an arbitrary CSS multi-layer `background-image` gradient stack cleanly bottom-to-top
 * onto Canvas 2D across `[0, w) x [0, h)`.
 *
 * @param ctx - Destination 2D rendering context.
 * @param cssBackground - Comma-separated CSS gradient layers (first layer renders topmost).
 * @param w - Target width in physical pixels.
 * @param h - Target height in physical pixels.
 */
export function drawCssGradientStack(
  ctx: Ctx2D,
  cssBackground: string,
  w: number,
  h: number,
): void {
  const layers = splitTopLevelCommas(cssBackground);
  // CSS background comma lists stack first-on-top -> paint last-to-first.
  for (let i = layers.length - 1; i >= 0; i--) {
    drawGradientLayer(ctx, layers[i]!, w, h);
  }
}
