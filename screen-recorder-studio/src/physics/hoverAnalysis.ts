/**
 * @module physics/hoverAnalysis
 *
 * Video-driven UI hover-burst detector (`DETECTOR_VERSION = 2`) for identifying clickable button
 * hovers and UI state flashes even on imported videos lacking native OS DOM hooks.
 *
 * Algorithm & Rejection Guards:
 * - Downscales frames to `320..720 px` grayscale (`computeAnalysisDimensions`), scaling probe
 *   radii from `TUNED_WIDTH = 395` (`PROBE_RADIUS = 26`, `MAX_SHIFT = 60`).
 * - Tracks a rolling `48`-frame ring buffer looking for localized changes (`PIXEL_THRESHOLD = 12`,
 *   `ACTIVE_FRACTION = 0.004`, `NET_CHANGE_FRACTION = 0.02`) preceded & followed by `>= 100 ms`
 *   quiet windows and bounded within `<= 250 ms` bursts.
 * - Rejects scene cuts / full-screen transitions where `global > GLOBAL_LIMIT (0.20)`.
 * - Rejects vertical/horizontal page scrolling when cardinal pixel shifts explain `> 50%`
 *   (`SCROLL_RATIO = 0.5`) of local change around a textured stationary pointer
 *   (`MIN_SCROLL_TEXTURE = 6.0`, `STILL_POINTER = 3.0`).
 */
import type { CursorSample } from "../schema/project";

export const DETECTOR_VERSION = 2;
export const TUNED_WIDTH = 395.0;
export const PROBE_RADIUS = 26.0;
export const MAX_SHIFT = 60.0;
export const STILL_POINTER = 3.0;
export const PIXEL_THRESHOLD = 12;
export const ACTIVE_FRACTION = 0.004;
export const NET_CHANGE_FRACTION = 0.02;
export const MAX_BURST_MS = 250.0;
export const QUIET_MS = 100.0;
export const GLOBAL_LIMIT = 0.2;
export const SCROLL_RATIO = 0.5;
export const MIN_SCROLL_TEXTURE = 6.0;
export const MERGE_MS = 120.0;
export const RING_FRAMES = 48;

/** Computes aspect-preserving low-resolution frame dimensions bounded by `maxEdge` for fast pixel diffing. */
export function computeAnalysisDimensions(
  sourceWidth: number,
  sourceHeight: number
): { width: number; height: number } {
  const safeW = Math.max(2, sourceWidth || 1920);
  const safeH = Math.max(2, sourceHeight || 1080);
  const clampedW = Math.max(320, Math.min(720, Math.floor(safeW / 2)));
  const width = Math.floor(clampedW / 2) * 2;
  const rawH = Math.max(2, Math.floor((safeH * width) / safeW));
  const height = Math.max(2, Math.floor(rawH / 2) * 2);
  return { width, height };
}

/** Fast ITU-R BT.601 RGBA -> 8-bit grayscale luma buffer. */
export function rgbaToGrayLuma(rgba: Uint8ClampedArray | Uint8Array): Uint8Array {
  const pixels = Math.floor(rgba.length / 4);
  const out = new Uint8Array(pixels);
  for (let i = 0, p = 0; p < pixels; i += 4, p++) {
    out[p] = Math.round(0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!);
  }
  return out;
}

interface DetectorFrame {
  timeMs: number;
  luma: Uint8Array;
  pointer: [number, number] | null;
  busy: boolean;
  active: boolean;
  global: number;
}

interface BurstState {
  start: number;
  end: number;
  endMs: number;
  quietBefore: boolean;
}

function computeGlobalFraction(a: Uint8Array, b: Uint8Array): number {
  let changed = 0;
  let total = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 7) {
    total += 1;
    if (Math.abs(a[i]! - b[i]!) > PIXEL_THRESHOLD) {
      changed += 1;
    }
  }
  return changed / Math.max(1, total);
}

/**
 * Streaming local-UI hover burst detector distinguishing genuine button/menu hover highlights
 * from scroll shifts and full-screen cuts.
 */
export class HoverDetector {
  readonly width: number;
  readonly height: number;
  private readonly probeRadius: number;
  private readonly maxShift: number;
  private readonly stillPointer: number;

  private frames: DetectorFrame[] = [];
  private firstIndex = 0;
  private burst: BurstState | null = null;
  private lastActiveMs: number | null = null;
  private changes: number[] = [];

  constructor(width: number, height: number) {
    this.width = Math.max(16, Math.floor(width));
    this.height = Math.max(16, Math.floor(height));
    const scale = this.width / TUNED_WIDTH;
    this.probeRadius = Math.max(4, Math.round(PROBE_RADIUS * scale));
    this.maxShift = Math.max(6, Math.round(MAX_SHIFT * scale));
    this.stillPointer = STILL_POINTER * scale;
  }

  private getFrame(index: number): DetectorFrame | undefined {
    const rel = index - this.firstIndex;
    if (rel < 0 || rel >= this.frames.length) return undefined;
    return this.frames[rel];
  }

  private probeBounds(cx: number, cy: number): [number, number, number, number] {
    const r = this.probeRadius;
    return [
      Math.max(0, cx - r),
      Math.min(this.width - 1, cx + r),
      Math.max(0, cy - r),
      Math.min(this.height - 1, cy + r),
    ];
  }

  private changedFraction(a: Uint8Array, b: Uint8Array, cx: number, cy: number): number {
    const [x0, x1, y0, y1] = this.probeBounds(cx, cy);
    let changed = 0;
    let total = 0;
    for (let y = y0; y <= y1; y++) {
      const row = y * this.width;
      for (let x = x0; x <= x1; x++) {
        total += 1;
        if (Math.abs(a[row + x]! - b[row + x]!) > PIXEL_THRESHOLD) {
          changed += 1;
        }
      }
    }
    return changed / Math.max(1, total);
  }

  private meanDifference(
    a: Uint8Array,
    b: Uint8Array,
    cx: number,
    cy: number,
    dx: number,
    dy: number
  ): number {
    const [x0, x1, y0, y1] = this.probeBounds(cx, cy);
    let sum = 0;
    let count = 0;
    for (let y = y0; y <= y1; y++) {
      const sy = y + dy;
      if (sy < 0 || sy >= this.height) continue;
      for (let x = x0; x <= x1; x++) {
        const sx = x + dx;
        if (sx < 0 || sx >= this.width) continue;
        sum += Math.abs(a[sy * this.width + sx]! - b[y * this.width + x]!);
        count += 1;
      }
    }
    return count === 0 ? Infinity : sum / count;
  }

  private spread(luma: Uint8Array, cx: number, cy: number): number {
    const [x0, x1, y0, y1] = this.probeBounds(cx, cy);
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let y = y0; y <= y1; y++) {
      const row = y * this.width;
      for (let x = x0; x <= x1; x++) {
        const v = luma[row + x]!;
        sum += v;
        sumSq += v * v;
        count += 1;
      }
    }
    const n = Math.max(1, count);
    const mean = sum / n;
    return Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  }

  private contentMovedPastPointer(fromIdx: number, toIdx: number, cx: number, cy: number): boolean {
    const a = this.getFrame(fromIdx);
    const b = this.getFrame(toIdx);
    if (!a || !b) return false;

    const travel =
      a.pointer && b.pointer
        ? Math.hypot(a.pointer[0] - b.pointer[0], a.pointer[1] - b.pointer[1])
        : 0;
    if (travel >= this.stillPointer || this.spread(b.luma, cx, cy) < MIN_SCROLL_TEXTURE) {
      return false;
    }

    const base = this.meanDifference(a.luma, b.luma, cx, cy, 0, 0);
    if (base < 0.5) return false;

    let best = base;
    for (let shift = 1; shift <= this.maxShift; shift++) {
      if (shift > 8 && shift % 2 !== 0) continue;
      best = Math.min(
        best,
        this.meanDifference(a.luma, b.luma, cx, cy, 0, shift),
        this.meanDifference(a.luma, b.luma, cx, cy, 0, -shift),
        this.meanDifference(a.luma, b.luma, cx, cy, shift, 0),
        this.meanDifference(a.luma, b.luma, cx, cy, -shift, 0)
      );
    }
    return best < base * SCROLL_RATIO;
  }

  private evaluate(burst: BurstState, afterIndex: number): void {
    if (!burst.quietBefore) return;
    const first = this.getFrame(burst.start);
    const last = this.getFrame(burst.end);
    const before = this.getFrame(burst.start - 1);
    if (!first || !last || !before) return;

    if (last.timeMs - first.timeMs > MAX_BURST_MS) return;

    const probes: [number, number][] = [];
    if (first.pointer) probes.push(first.pointer);
    if (before.pointer) probes.push(before.pointer);
    if (probes.length === 0) return;
    const [cx, cy] = probes[0]!;

    let net = 0;
    for (let i = burst.start; i <= afterIndex; i++) {
      const f = this.getFrame(i);
      if (!f) continue;
      for (const [px, py] of probes) {
        net = Math.max(net, this.changedFraction(before.luma, f.luma, px, py));
      }
    }
    if (net < NET_CHANGE_FRACTION) return;

    for (let i = burst.start; i <= burst.end; i++) {
      const f = this.getFrame(i);
      if (!f || f.busy || f.global > GLOBAL_LIMIT) return;
    }

    let scrolled = this.contentMovedPastPointer(burst.start - 1, afterIndex, cx, cy);
    if (!scrolled) {
      for (let i = burst.start; i <= burst.end; i++) {
        if (this.contentMovedPastPointer(i - 1, i, cx, cy)) {
          scrolled = true;
          break;
        }
      }
    }
    if (scrolled) return;

    const tMs = first.timeMs;
    const prev = this.changes[this.changes.length - 1];
    if (prev === undefined || tMs - prev > MERGE_MS) {
      this.changes.push(tMs);
    }
  }

  pushFrame(
    timeMs: number,
    luma: Uint8Array,
    pointer: [number, number] | null,
    busy = false
  ): void {
    const frame: DetectorFrame = {
      timeMs,
      luma,
      pointer,
      busy,
      active: false,
      global: 0,
    };

    const previous = this.frames[this.frames.length - 1];
    if (previous) {
      let activity = 0;
      for (const p of [frame.pointer, previous.pointer]) {
        if (!p) continue;
        activity = Math.max(activity, this.changedFraction(previous.luma, frame.luma, p[0], p[1]));
      }
      frame.active = activity >= ACTIVE_FRACTION;
      frame.global = computeGlobalFraction(previous.luma, frame.luma);
    }

    const index = this.firstIndex + this.frames.length;
    if (this.frames.length === RING_FRAMES) {
      this.frames.shift();
      this.firstIndex += 1;
    }
    this.frames.push(frame);

    if (frame.active) {
      if (this.burst && timeMs - this.burst.endMs < QUIET_MS) {
        this.burst = { ...this.burst, end: index, endMs: timeMs };
      } else {
        if (this.burst) {
          this.evaluate(this.burst, index - 1);
        }
        const quietBefore =
          index > this.firstIndex &&
          (this.lastActiveMs === null || timeMs - this.lastActiveMs >= QUIET_MS);
        this.burst = {
          start: index,
          end: index,
          endMs: timeMs,
          quietBefore,
        };
      }
      this.lastActiveMs = timeMs;
    } else if (this.burst && timeMs - this.burst.endMs >= QUIET_MS) {
      const done = this.burst;
      this.burst = null;
      this.evaluate(done, index);
    }
  }

  finish(): number[] {
    if (this.burst) {
      const last = this.firstIndex + this.frames.length - 1;
      this.evaluate(this.burst, last);
      this.burst = null;
    }
    return [...this.changes];
  }
}

function pointerAtTime(
  samples: readonly CursorSample[],
  timeMs: number,
  width: number,
  height: number
): { pointer: [number, number] | null; busy: boolean } {
  const finiteSamples = samples.filter(
    (s) => Number.isFinite(s.tMs) && Number.isFinite(s.x) && Number.isFinite(s.y)
  );
  if (finiteSamples.length === 0 || !Number.isFinite(timeMs)) {
    return { pointer: [Math.round(width * 0.5), Math.round(height * 0.5)], busy: false };
  }
  let nearest = finiteSamples[0]!;
  let minDiff = Math.abs(nearest.tMs - timeMs);
  let busy = false;
  for (const s of finiteSamples) {
    const diff = Math.abs(s.tMs - timeMs);
    if (diff < minDiff) {
      minDiff = diff;
      nearest = s;
    }
    if ((s.type === "down" || s.type === "up") && diff <= 150) {
      busy = true;
    }
  }
  const px = Math.max(0, Math.min(width - 1, Math.round(nearest.x * width)));
  const py = Math.max(0, Math.min(height - 1, Math.round(nearest.y * height)));
  return { pointer: [px, py], busy };
}

/** Normalized `[0..1]` focal center and pixel coordinates of a localized UI motion cluster. */
export interface LocalizedActivityTarget {
  /** Normalized `[0..1]` horizontal centroid of the compact UI pixel change. */
  cx: number;
  /** Normalized `[0..1]` vertical centroid of the compact UI pixel change. */
  cy: number;
  /** Pixel probe coordinates in downscaled grayscale space for `HoverDetector`. */
  px: number;
  py: number;
}

/**
 * Finds the centroid of localized UI activity between two downscaled luma frames when explicit
 * OS cursor telemetry is absent, while rejecting global cuts (`> GLOBAL_LIMIT`) and full-page
 * scrolling (`activeCells / totalCells > 0.35`).
 */
export function detectLocalizedActivityTarget(
  prevLuma: Uint8Array,
  currLuma: Uint8Array,
  width: number,
  height: number
): LocalizedActivityTarget | null {
  const cols = 12;
  const rows = 8;
  const cellW = Math.max(4, Math.floor(width / cols));
  const cellH = Math.max(4, Math.floor(height / rows));
  const cellCounts = new Float32Array(cols * rows);
  const cellTotals = new Float32Array(cols * rows);

  let globalChanged = 0;
  let globalSampled = 0;

  for (let y = 0; y < height; y += 2) {
    const cy = Math.min(rows - 1, Math.floor(y / cellH));
    const rowOff = y * width;
    for (let x = 0; x < width; x += 2) {
      const cx = Math.min(cols - 1, Math.floor(x / cellW));
      const idx = rowOff + x;
      const diff = Math.abs((currLuma[idx] ?? 0) - (prevLuma[idx] ?? 0));
      const cellIdx = cy * cols + cx;
      cellTotals[cellIdx] = (cellTotals[cellIdx] ?? 0) + 1;
      globalSampled += 1;
      if (diff > PIXEL_THRESHOLD) {
        cellCounts[cellIdx] = (cellCounts[cellIdx] ?? 0) + 1;
        globalChanged += 1;
      }
    }
  }

  if (globalSampled === 0 || globalChanged / globalSampled > GLOBAL_LIMIT) {
    return null;
  }

  // Pick compact active cells (>= 3% changed inside cell, ignoring broad background scrolls).
  let activeCells = 0;
  let bestCell = -1;
  let bestRatio = 0.03;
  for (let i = 0; i < cols * rows; i++) {
    const tot = cellTotals[i] ?? 0;
    if (tot <= 0) continue;
    const ratio = (cellCounts[i] ?? 0) / tot;
    if (ratio >= 0.03) activeCells += 1;
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestCell = i;
    }
  }

  if (bestCell < 0 || activeCells > Math.floor(cols * rows * 0.35)) {
    return null;
  }

  const bestCol = bestCell % cols;
  const bestRow = Math.floor(bestCell / cols);
  let weightSum = 0;
  let xSum = 0;
  let ySum = 0;

  // Average adjacent active tiles in the 3x3 neighborhood around the hottest cell for an exact button/menu center.
  for (let dr = -1; dr <= 1; dr++) {
    const r = bestRow + dr;
    if (r < 0 || r >= rows) continue;
    for (let dc = -1; dc <= 1; dc++) {
      const c = bestCol + dc;
      if (c < 0 || c >= cols) continue;
      const cellIdx = r * cols + c;
      const tot = cellTotals[cellIdx] ?? 0;
      const ratio = tot > 0 ? (cellCounts[cellIdx] ?? 0) / tot : 0;
      if (ratio >= 0.02) {
        xSum += ((c + 0.5) / cols) * ratio;
        ySum += ((r + 0.5) / rows) * ratio;
        weightSum += ratio;
      }
    }
  }

  if (weightSum <= 0) return null;
  const cxNorm = Math.max(0.08, Math.min(0.92, xSum / weightSum));
  const cyNorm = Math.max(0.08, Math.min(0.92, ySum / weightSum));
  return {
    cx: cxNorm,
    cy: cyNorm,
    px: Math.max(0, Math.min(width - 1, Math.round(cxNorm * width))),
    py: Math.max(0, Math.min(height - 1, Math.round(cyNorm * height))),
  };
}

/** Pair of timestamp-only triggers and spatially localized hover points produced by video frame scanning. */
export interface HoverBlobAnalysisResult {
  timestampsMs: number[];
  hoverPoints: Array<{ timeMs: number; cx: number; cy: number; source: "hover" }>;
}

/**
 * Resolves a guaranteed-finite timeline duration in milliseconds for frame scanning.
 * Prevents `Infinity * 1000` (common on unindexed MediaRecorder WebM blobs) from hanging
 * analysis loops at `0%` progress.
 */
export function resolveFiniteAnalysisDurationMs(
  videoDurationSec: number,
  durationHintMs?: number
): number {
  const finiteVideoMs =
    Number.isFinite(videoDurationSec) && videoDurationSec > 0
      ? Math.round(videoDurationSec * 1000)
      : 0;
  const finiteHintMs =
    typeof durationHintMs === "number" && Number.isFinite(durationHintMs) && durationHintMs > 0
      ? Math.round(durationHintMs)
      : 0;
  const chosen = finiteVideoMs > 0 ? finiteVideoMs : finiteHintMs > 0 ? finiteHintMs : 15_000;
  // Cap scan window cleanly so multi-hour recordings stay interactive without browser hangs.
  return Math.max(500, Math.min(300_000, chosen));
}

/**
 * Samples decoded video frames in a hidden `<video>` + `<canvas>`, using tracked cursor
 * coordinates when available or localized UI activity clustering (`detectLocalizedActivityTarget`)
 * when recording without cursor telemetry, returning both timestamps and spatial `(cx, cy)` targets.
 */
export async function analyzeMediaBlobHoversWithTargets(
  blob: Blob,
  cursorSamples: readonly CursorSample[],
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
  durationHintMs?: number
): Promise<HoverBlobAnalysisResult> {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return { timestampsMs: [], hoverPoints: [] };
  }

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const url = URL.createObjectURL(blob);

  try {
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      let done = false;
      const finish = (err?: Error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onerror = null;
        if (err) reject(err);
        else resolve();
      };
      const timer = globalThis.setTimeout(
        () => finish(durationHintMs && durationHintMs > 0 ? undefined : new Error("Timed out reading video metadata.")),
        3000
      );
      video.onloadedmetadata = () => finish();
      video.onerror = () => finish(new Error("Could not decode video for hover analysis."));
    });

    // Some Chromium MediaRecorder WebM files report `Infinity` duration until seeked once.
    if (!Number.isFinite(video.duration) && !(durationHintMs && durationHintMs > 0)) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          video.removeEventListener("seeked", done);
          resolve();
        };
        const timer = globalThis.setTimeout(done, 700);
        video.addEventListener("seeked", done);
        video.currentTime = 1e6;
      });
      video.currentTime = 0;
    }

    if (signal?.aborted) return { timestampsMs: [], hoverPoints: [] };
    if (video.videoWidth <= 0 || video.videoHeight <= 0) {
      // Avoid 48-second timeout seek storm when decoding audio-only or dimension-less tracks.
      return { timestampsMs: [], hoverPoints: [] };
    }

    const durationMs = resolveFiniteAnalysisDurationMs(video.duration, durationHintMs);
    const { width, height } = computeAnalysisDimensions(video.videoWidth, video.videoHeight);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { timestampsMs: [], hoverPoints: [] };

    const cleanCursorSamples = cursorSamples.filter(
      (s) => Number.isFinite(s.tMs) && Number.isFinite(s.x) && Number.isFinite(s.y)
    );

    let worker: Worker | null = null;
    let workerFailed = false;
    let directDetector: HoverDetector | null = null;
    const abortWorker = () => {
      workerFailed = true;
      worker?.terminate();
      worker = null;
    };
    signal?.addEventListener("abort", abortWorker, { once: true });

    try {
      if (typeof Worker !== "undefined" && !signal?.aborted) {
        try {
          const w = new Worker(new URL("./hoverAnalysisWorker.ts", import.meta.url), {
            type: "module",
          });
          w.onerror = () => {
            abortWorker();
          };
          w.onmessageerror = () => {
            abortWorker();
          };
          w.postMessage({ type: "init", width, height });
          worker = w;
        } catch {
          worker = null;
        }
      }
      if (!worker) {
        directDetector = new HoverDetector(width, height);
      }

      const hasCursorTrack = cleanCursorSamples.length > 0;
      let prevLuma: Uint8Array | null = null;
      let lastFallbackPx: [number, number] = [Math.round(width * 0.5), Math.round(height * 0.5)];
      const candidateTargetsByTime: Array<{ timeMs: number; cx: number; cy: number }> = [];

      // Sample at ~12.5 Hz (80ms) for crisp short bursts, scaling step cleanly on longer clips
      // (capped at <= 220 frame decodes) so the main thread stays responsive.
      const stepMs = Math.max(80, Math.ceil(durationMs / 220));
      const maxSeekSec = Math.max(0.05, durationMs / 1000 - 0.01);
      let frameIndex = 0;

      for (let tMs = 0; tMs <= durationMs; tMs += stepMs) {
        if (signal?.aborted) break;
        const targetSec = Math.min(maxSeekSec, tMs / 1000);
        if (Math.abs(video.currentTime - targetSec) > 0.004 || video.readyState < 2) {
          await new Promise<void>((resolve) => {
            let settled = false;
            const finishSeek = () => {
              if (settled) return;
              settled = true;
              video.removeEventListener("seeked", finishSeek);
              signal?.removeEventListener("abort", finishSeek);
              clearTimeout(timer);
              resolve();
            };
            const timer = globalThis.setTimeout(finishSeek, 220);
            video.addEventListener("seeked", finishSeek);
            signal?.addEventListener("abort", finishSeek, { once: true });
            try {
              video.currentTime = targetSec;
            } catch {
              finishSeek();
            }
          });
        }
        if (signal?.aborted) break;

        ctx.drawImage(video, 0, 0, width, height);
        const rgba = ctx.getImageData(0, 0, width, height).data;
        const luma = rgbaToGrayLuma(rgba);

        let pointer: [number, number] | null;
        let busy = false;
        if (hasCursorTrack) {
          const pt = pointerAtTime(cleanCursorSamples, tMs, width, height);
          pointer = pt.pointer;
          busy = pt.busy;
        } else {
          if (prevLuma) {
            const hit = detectLocalizedActivityTarget(prevLuma, luma, width, height);
            if (hit) {
              lastFallbackPx = [hit.px, hit.py];
              candidateTargetsByTime.push({ timeMs: tMs, cx: hit.cx, cy: hit.cy });
            }
          }
          pointer = lastFallbackPx;
          prevLuma = new Uint8Array(luma);
        }

        if (worker && !workerFailed) {
          worker.postMessage({ type: "frame", timeMs: tMs, luma, pointer, busy }, [luma.buffer]);
        } else {
          if (!directDetector) directDetector = new HoverDetector(width, height);
          directDetector.pushFrame(tMs, luma, pointer, busy);
        }
        onProgress?.(Math.min(0.98, Math.max(0.02, tMs / durationMs)));

        // Yield briefly every 6 seeks so React UI, tooltips, and Cancel clicks stay instantaneous.
        frameIndex += 1;
        if (frameIndex % 6 === 0) {
          await new Promise<void>((r) => globalThis.setTimeout(r, 0));
        }
      }

      if (signal?.aborted) {
        return { timestampsMs: [], hoverPoints: [] };
      }

      let timestampsMs: number[] = [];
      if (worker && !workerFailed) {
        const activeWorker = worker;
        timestampsMs = await new Promise<number[]>((resolve) => {
          let done = false;
          const finish = (res: number[]) => {
            if (done) return;
            done = true;
            signal?.removeEventListener("abort", onAbortFinish);
            clearTimeout(timer);
            resolve(res);
          };
          const onAbortFinish = () => finish([]);
          const timer = globalThis.setTimeout(() => finish([]), 3000);
          signal?.addEventListener("abort", onAbortFinish, { once: true });
          activeWorker.onmessage = (ev: MessageEvent<{ type: string; changesMs?: number[] }>) => {
            if (ev.data.type === "result") {
              finish(ev.data.changesMs ?? []);
            }
          };
          activeWorker.onerror = () => finish([]);
          activeWorker.postMessage({ type: "finish" });
        });
      } else {
        timestampsMs = directDetector?.finish() ?? [];
      }
      onProgress?.(1);

      const hoverPoints: Array<{ timeMs: number; cx: number; cy: number; source: "hover" }> = [];
      if (!hasCursorTrack) {
        // Pair detected hover timestamps with nearby spatial targets (and retain spaced salient bursts).
        for (const ts of timestampsMs) {
          let bestTarget = candidateTargetsByTime[0];
          let bestDist = Infinity;
          for (const cand of candidateTargetsByTime) {
            const d = Math.abs(cand.timeMs - ts);
            if (d < bestDist) {
              bestDist = d;
              bestTarget = cand;
            }
          }
          if (bestTarget && bestDist <= 600) {
            hoverPoints.push({
              timeMs: ts,
              cx: bestTarget.cx,
              cy: bestTarget.cy,
              source: "hover",
            });
          }
        }
        // If strict quiet-burst gating filtered everything on an active screen recording, sample top spaced localized UI changes (~1.8s spacing).
        if (hoverPoints.length === 0 && candidateTargetsByTime.length > 0) {
          let lastAddedMs = -Infinity;
          for (const cand of candidateTargetsByTime) {
            if (cand.timeMs >= 200 && cand.timeMs - lastAddedMs >= 1800) {
              hoverPoints.push({
                timeMs: cand.timeMs,
                cx: cand.cx,
                cy: cand.cy,
                source: "hover",
              });
              lastAddedMs = cand.timeMs;
            }
          }
        }
      }

      return { timestampsMs, hoverPoints };
    } finally {
      signal?.removeEventListener("abort", abortWorker);
      worker?.terminate();
    }
  } finally {
    URL.revokeObjectURL(url);
    video.src = "";
  }
}

/**
 * Samples decoded video frames at ~12 fps in a hidden `<video>` + `<canvas>` and streams luma
 * buffers into a background Web Worker (`hoverAnalysisWorker.ts`) without locking the UI thread.
 */
export async function analyzeMediaBlobHovers(
  blob: Blob,
  cursorSamples: readonly CursorSample[],
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
  durationHintMs?: number
): Promise<number[]> {
  const res = await analyzeMediaBlobHoversWithTargets(
    blob,
    cursorSamples,
    onProgress,
    signal,
    durationHintMs
  );
  return res.timestampsMs;
}
