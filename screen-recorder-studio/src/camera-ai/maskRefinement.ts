/**
 * @module camera-ai/maskRefinement
 *
 * Morphological & temporal webcam segmentation mask refinement pipeline:
 * - 4-connected run-length union-find component labeling removing weak speckle islands while
 *   keeping the largest foreground subject + detached hands (`>= 8` high-confidence samples)
 *   and preserving a 2-sample soft transition skirt around hair and shoulders.
 * - Border-preserving enclosed hole filling (`fillHoles`) so glasses glare or logos don't
 *   punch background pockets inside the presenter.
 * - Motion-adaptive exponential moving average (`0.18` static flicker damping up to `0.90` on
 *   rapid movement) across separable `3x3` max-dilated motion history (`0.75x` decay).
 */

export const EMA_ALPHA_MIN = 0.18;
export const EMA_ALPHA_RANGE = 0.72; // 0.18 + 0.72 = 0.90 max responsiveness
export const MOTION_DEADZONE = 0.01;
export const MOTION_SATURATION = 0.06;
export const SOLID_CONFIDENCE_THRESHOLD = 0.9;
export const MIN_DETACHED_CONFIDENT_SAMPLES = 8;

/**
 * Computes motion-adaptive temporal blend between `previous` and `next` mask confidence
 * values (`0.18` when stationary to kill neural shimmer, rising smoothly to `0.90` on motion).
 */
export function smoothMaskValue(previous: number, next: number, imageMotion: number): number {
  const motion = Math.max(
    0,
    Math.min(1, (imageMotion - MOTION_DEADZONE) / MOTION_SATURATION)
  );
  const alpha = EMA_ALPHA_MIN + motion * EMA_ALPHA_RANGE;
  return Math.max(0, Math.min(1, previous + (next - previous) * alpha));
}

interface Run {
  start: number;
  end: number;
}

class ConnectedComponents {
  runs: Run[] = [];
  rowStarts: number[] = [];
  roots: number[] = [];
  sizes: number[] = [];
  confident: number[] = [];
  flags: boolean[] = [];

  private find(idx: number): number {
    let cur = idx;
    while (this.roots[cur] !== cur) {
      const parent = this.roots[cur]!;
      this.roots[cur] = this.roots[parent]!;
      cur = parent;
    }
    return cur;
  }

  private union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (ra < rb) this.roots[rb] = ra;
    else this.roots[ra] = rb;
  }

  label(mask: Float32Array, width: number, predicate: (v: number) => boolean): void {
    this.runs.length = 0;
    this.rowStarts.length = 0;
    this.roots.length = 0;

    if (!Number.isFinite(width) || width < 1 || mask.length === 0) return;
    const safeWidth = Math.floor(width);
    const height = Math.floor(mask.length / safeWidth);
    if (height < 1) return;
    let previousRow = 0;

    for (let y = 0; y < height; y++) {
      const rowOffset = y * safeWidth;
      const rowStart = this.runs.length;
      this.rowStarts.push(rowStart);

      let x = 0;
      while (x < safeWidth) {
        if (!predicate(mask[rowOffset + x]!)) {
          x += 1;
          continue;
        }
        const start = x;
        while (x < safeWidth && predicate(mask[rowOffset + x]!)) {
          x += 1;
        }
        this.roots.push(this.runs.length);
        this.runs.push({ start, end: x });
      }

      let above = previousRow;
      let below = rowStart;
      while (above < rowStart && below < this.runs.length) {
        const u = this.runs[above]!;
        const l = this.runs[below]!;
        if (u.start < l.end && l.start < u.end) {
          this.union(above, below);
        }
        if (u.end < l.end) above += 1;
        else below += 1;
      }
      previousRow = rowStart;
    }
    this.rowStarts.push(this.runs.length);

    for (let i = 0; i < this.roots.length; i++) {
      this.roots[i] = this.roots[this.roots[i]!]!;
    }
  }
}

/**
 * Stateful spatial-temporal alpha matte refiner that suppresses edge flicker
 * on low-resolution portrait segmentation masks via EMA smoothing and morphological cleanup.
 */
export class MaskRefiner {
  readonly width: number;
  readonly height: number;
  private previousFrame: Uint8Array;
  private frameDifference: Uint8Array;
  private rowMotion: Uint8Array;
  private motionHistory: Uint8Array;
  private nearSubject: Uint8Array;
  private components = new ConnectedComponents();

  constructor(width: number, height: number) {
    this.width = Number.isFinite(width) ? Math.max(1, Math.floor(width)) : 1;
    this.height = Number.isFinite(height) ? Math.max(1, Math.floor(height)) : 1;
    const len = this.width * this.height;
    this.previousFrame = new Uint8Array(len * 4);
    this.frameDifference = new Uint8Array(len);
    this.rowMotion = new Uint8Array(len);
    this.motionHistory = new Uint8Array(len);
    this.nearSubject = new Uint8Array(len);
  }

  /**
   * Prunes weak detached noise blobs while preserving the largest foreground component,
   * genuine detached hands (`>= 8` pixels >= `0.9`), and a 2-pixel skirt of soft hairline edges.
   */
  removeWeakRegions(mask: Float32Array): void {
    let peak = 0;
    for (let i = 0; i < mask.length; i++) {
      if (mask[i]! > peak) peak = mask[i]!;
    }
    const threshold = Math.max(0.1, Math.min(0.5, peak * 0.5));
    const c = this.components;
    c.label(mask, this.width, (v) => v >= threshold);

    if (c.runs.length === 0) {
      mask.fill(0);
      return;
    }

    const runCount = c.runs.length;
    c.sizes = new Array<number>(runCount).fill(0);
    c.confident = new Array<number>(runCount).fill(0);

    const rowCount = c.rowStarts.length - 1;
    for (let y = 0; y < rowCount; y++) {
      const rowOffset = y * this.width;
      const from = c.rowStarts[y]!;
      const to = c.rowStarts[y + 1]!;
      for (let idx = from; idx < to; idx++) {
        const run = c.runs[idx]!;
        const root = c.roots[idx]!;
        c.sizes[root] = (c.sizes[root] ?? 0) + (run.end - run.start);
        for (let x = run.start; x < run.end; x++) {
          if (mask[rowOffset + x]! >= SOLID_CONFIDENCE_THRESHOLD) {
            c.confident[root] = (c.confident[root] ?? 0) + 1;
          }
        }
      }
    }

    let largestRoot = 0;
    for (let i = 0; i < runCount; i++) {
      if (c.roots[i] === i && c.sizes[i]! >= c.sizes[largestRoot]!) {
        largestRoot = i;
      }
    }

    c.flags = new Array<boolean>(runCount);
    for (let i = 0; i < runCount; i++) {
      c.flags[i] =
        c.roots[i] === i &&
        (i === largestRoot || c.confident[i]! >= MIN_DETACHED_CONFIDENT_SAMPLES);
    }

    // Dilate kept regions by 2 samples so soft boundary feathering outside threshold stays intact
    this.nearSubject.fill(0);
    for (let y = 0; y < rowCount; y++) {
      const from = c.rowStarts[y]!;
      const to = c.rowStarts[y + 1]!;
      for (let idx = from; idx < to; idx++) {
        if (!c.flags[c.roots[idx]!]) continue;
        const run = c.runs[idx]!;
        const sX = Math.max(0, run.start - 2);
        const eX = Math.min(this.width, run.end + 2);
        const sY = Math.max(0, y - 2);
        const eY = Math.min(rowCount - 1, y + 2);
        for (let ry = sY; ry <= eY; ry++) {
          this.nearSubject.fill(1, ry * this.width + sX, ry * this.width + eX);
        }
      }
    }

    for (let y = 0; y < rowCount; y++) {
      const rowOffset = y * this.width;
      let cursorX = 0;
      const from = c.rowStarts[y]!;
      const to = c.rowStarts[y + 1]!;
      for (let idx = from; idx < to; idx++) {
        const run = c.runs[idx]!;
        for (let x = cursorX; x < run.start; x++) {
          if (!this.nearSubject[rowOffset + x]) mask[rowOffset + x] = 0;
        }
        if (!c.flags[c.roots[idx]!]) {
          mask.fill(0, rowOffset + run.start, rowOffset + run.end);
        }
        cursorX = run.end;
      }
      for (let x = cursorX; x < this.width; x++) {
        if (!this.nearSubject[rowOffset + x]) mask[rowOffset + x] = 0;
      }
    }
  }

  /**
   * Fills interior enclosed background pockets (`<= maxArea`) that cannot reach the top or
   * left/right image borders while leaving intentional background touching the top/sides intact.
   */
  fillHoles(mask: Float32Array, maxArea: number): void {
    const c = this.components;
    c.label(mask, this.width, (v) => v < SOLID_CONFIDENCE_THRESHOLD);
    const runCount = c.runs.length;
    if (runCount === 0) return;

    c.sizes = new Array<number>(runCount).fill(0);
    c.flags = new Array<boolean>(runCount).fill(false);
    const rowCount = c.rowStarts.length - 1;

    for (let y = 0; y < rowCount; y++) {
      const from = c.rowStarts[y]!;
      const to = c.rowStarts[y + 1]!;
      for (let idx = from; idx < to; idx++) {
        const run = c.runs[idx]!;
        const root = c.roots[idx]!;
        c.sizes[root] = (c.sizes[root] ?? 0) + (run.end - run.start);
        if (y === 0 || run.start === 0 || run.end === this.width) {
          c.flags[root] = true;
        }
      }
    }

    for (let y = 0; y < rowCount; y++) {
      const rowOffset = y * this.width;
      const from = c.rowStarts[y]!;
      const to = c.rowStarts[y + 1]!;
      for (let idx = from; idx < to; idx++) {
        const root = c.roots[idx]!;
        if (!c.flags[root] && c.sizes[root]! <= maxArea) {
          const run = c.runs[idx]!;
          mask.fill(1, rowOffset + run.start, rowOffset + run.end);
        }
      }
    }
  }

  /**
   * Full per-frame temporal stabilization:
   * 1) `removeWeakRegions` spatial island cleanup
   * 2) Optional hole fill (`<= 28` samples)
   * 3) Separable 3x3 max motion dilation + decaying motion history
   * 4) Motion-adaptive EMA smoothing (`0.18..0.90`)
   */
  refine(
    mask: Float32Array,
    previousMask: Float32Array,
    rgbaFrame: Uint8ClampedArray | Uint8Array,
    initialized: boolean,
    maxHoleArea = 28
  ): void {
    this.removeWeakRegions(mask);
    if (maxHoleArea > 0) {
      this.fillHoles(mask, maxHoleArea);
    }

    const w = this.width;
    const h = this.height;
    const pixelCount = Math.min(mask.length, w * h);

    if (initialized && previousMask.length >= pixelCount) {
      for (let i = 0; i < pixelCount; i++) {
        const off = i * 4;
        const dr = Math.abs(rgbaFrame[off]! - this.previousFrame[off]!);
        const dg = Math.abs(rgbaFrame[off + 1]! - this.previousFrame[off + 1]!);
        const db = Math.abs(rgbaFrame[off + 2]! - this.previousFrame[off + 2]!);
        this.frameDifference[i] = Math.max(dr, dg, db);
      }

      // Separable 3x3 max filter horizontally
      for (let y = 0; y < h; y++) {
        const row = y * w;
        this.rowMotion[row] = Math.max(
          this.frameDifference[row]!,
          this.frameDifference[row + Math.min(1, w - 1)]!
        );
        for (let x = 1; x < w - 1; x++) {
          this.rowMotion[row + x] = Math.max(
            this.frameDifference[row + x - 1]!,
            this.frameDifference[row + x]!,
            this.frameDifference[row + x + 1]!
          );
        }
        if (w > 1) {
          this.rowMotion[row + w - 1] = Math.max(
            this.frameDifference[row + w - 2]!,
            this.frameDifference[row + w - 1]!
          );
        }
      }

      // Vertically + decaying motion history + EMA blend
      for (let y = 0; y < h; y++) {
        const rowAbove = Math.max(0, y - 1) * w;
        const rowCur = y * w;
        const rowBelow = Math.min(h - 1, y + 1) * w;
        for (let x = 0; x < w; x++) {
          const idx = rowCur + x;
          const decayed = (this.motionHistory[idx]! * 3) >> 2;
          const motionByte = Math.max(
            decayed,
            this.rowMotion[rowAbove + x]!,
            this.rowMotion[rowCur + x]!,
            this.rowMotion[rowBelow + x]!
          );
          this.motionHistory[idx] = motionByte;
          mask[idx] = smoothMaskValue(previousMask[idx]!, mask[idx]!, motionByte / 255);
        }
      }
    } else {
      this.motionHistory.fill(0);
    }

    this.previousFrame.set(rgbaFrame.subarray(0, pixelCount * 4));
  }
}
