/**
 * @module physics/autoZoom
 *
 * Automatic zoom-region synthesis from click bursts and optional UI hover-analysis bursts.
 * Generates clean, non-overlapping `ZoomRegion[]` blocks (`300 ms` pre-padding, `2500 ms` post
 * padding, `<= 2500 ms` gap merge, `100 ms` minimum duration, `800 ms` tail safety clamp).
 */
import { createProjectId, type CursorSample, type ZoomRegion } from "../schema/project";

export const DEFAULT_AUTO_ZOOM_DEPTH = 2.0;
export const CLICK_PRE_PADDING_MS = 300;
export const CLICK_POST_PADDING_MS = 2500;
export const CLICK_END_CLAMP_PADDING_MS = 800;
export const TRAILING_CLICK_IGNORE_MS = 1000;
export const AUTO_ZOOM_MERGE_GAP_MS = 2500;
export const AUTO_ZOOM_MIN_SEGMENT_MS = 100;

/** Discrete focal event extracted from cursor clicks, pointer dwells, or frame-diff hover analysis. */
export interface AutoZoomTriggerPoint {
  timeMs: number;
  cx: number;
  cy: number;
  source: "click" | "hover" | "dwell";
}

/**
 * Extracts click triggers and long pointer dwell anchors from raw `CursorSample[]`, optionally
 * merging spatially localized hover targets (`hoverPoints`) or timestamp-only `hoverTimestampsMs`
 * so both tracked recordings and standard imported videos get accurate auto-zoom targets.
 */
export function collectAutoZoomTriggers(
  cursorSamples: readonly CursorSample[],
  hoverTimestampsMs: readonly number[] = [],
  hoverPoints: readonly AutoZoomTriggerPoint[] = []
): AutoZoomTriggerPoint[] {
  const sorted = cursorSamples
    .filter((s) => Number.isFinite(s.tMs) && Number.isFinite(s.x) && Number.isFinite(s.y))
    .slice()
    .sort((a, b) => a.tMs - b.tMs);

  const triggers: AutoZoomTriggerPoint[] = [];
  for (const s of sorted) {
    if (s.type === "down") {
      triggers.push({ timeMs: s.tMs, cx: s.x, cy: s.y, source: "click" });
    }
  }

  for (const hp of hoverPoints) {
    if (!Number.isFinite(hp.timeMs)) continue;
    triggers.push({
      timeMs: hp.timeMs,
      cx: Math.max(0, Math.min(1, hp.cx)),
      cy: Math.max(0, Math.min(1, hp.cy)),
      source: hp.source,
    });
  }

  for (const hoverMs of hoverTimestampsMs) {
    if (!Number.isFinite(hoverMs)) continue;
    if (hoverPoints.some((hp) => Math.abs(hp.timeMs - hoverMs) <= 80)) continue;
    let nearest = sorted[0];
    let bestDist = Infinity;
    for (const s of sorted) {
      const dist = Math.abs(s.tMs - hoverMs);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = s;
      }
      if (s.tMs > hoverMs) break;
    }
    triggers.push({
      timeMs: hoverMs,
      cx: nearest ? nearest.x : 0.5,
      cy: nearest ? nearest.y : 0.5,
      source: "hover",
    });
  }

  // Fallback for dwell-only movement recordings lacking click hooks
  if (triggers.length === 0 && sorted.length >= 2) {
    let dwellStart = sorted[0]!;
    for (let i = 1; i < sorted.length; i++) {
      const curr = sorted[i]!;
      const moved = Math.hypot(curr.x - dwellStart.x, curr.y - dwellStart.y);
      if (moved > 0.04) {
        if (curr.tMs - dwellStart.tMs >= 1100) {
          triggers.push({
            timeMs: dwellStart.tMs + 150,
            cx: dwellStart.x,
            cy: dwellStart.y,
            source: "dwell",
          });
        }
        dwellStart = curr;
      }
    }
  }

  return triggers.sort((a, b) => a.timeMs - b.timeMs);
}

/**
 * Generates merged, non-overlapping `ZoomRegion[]` blocks ready for `useProjectStore`.
 */
export function generateAutoZoomRegions(options: {
  cursorSamples: readonly CursorSample[];
  hoverTimestampsMs?: readonly number[];
  hoverPoints?: readonly AutoZoomTriggerPoint[];
  totalDurationMs: number;
  depth?: number;
  existingZooms?: readonly ZoomRegion[];
}): ZoomRegion[] {
  const durationMs = Math.max(0, options.totalDurationMs);
  if (!Number.isFinite(durationMs) || durationMs <= 1200) return [];

  const safeDepthInput = Number.isFinite(options.depth) ? options.depth! : DEFAULT_AUTO_ZOOM_DEPTH;
  const depth = Math.max(1.1, Math.min(6, safeDepthInput));
  const triggers = collectAutoZoomTriggers(
    options.cursorSamples,
    options.hoverTimestampsMs,
    options.hoverPoints
  );
  if (triggers.length === 0) return [];

  const maxStartLimit = durationMs - TRAILING_CLICK_IGNORE_MS;
  const maxEnd = Math.max(AUTO_ZOOM_MIN_SEGMENT_MS, durationMs - CLICK_END_CLAMP_PADDING_MS);

  interface RawWindow {
    startMs: number;
    endMs: number;
    cxSum: number;
    cySum: number;
    count: number;
  }

  const windows: RawWindow[] = [];
  for (const tr of triggers) {
    if (tr.timeMs < 0 || tr.timeMs >= maxStartLimit) continue;
    const t = Math.floor(tr.timeMs);
    const startMs = Math.max(1, t - CLICK_PRE_PADDING_MS);
    const endMs = Math.min(maxEnd, t + CLICK_POST_PADDING_MS);
    if (endMs - startMs < AUTO_ZOOM_MIN_SEGMENT_MS) continue;
    windows.push({ startMs, endMs, cxSum: tr.cx, cySum: tr.cy, count: 1 });
  }

  if (windows.length === 0) return [];

  // Iteratively merge ranges whose gap <= AUTO_ZOOM_MERGE_GAP_MS (later end wins)
  const merged: RawWindow[] = [windows[0]!];
  for (let i = 1; i < windows.length; i++) {
    const next = windows[i]!;
    const prev = merged[merged.length - 1]!;
    if (prev.endMs + AUTO_ZOOM_MERGE_GAP_MS >= next.startMs) {
      prev.endMs = Math.max(prev.endMs, next.endMs);
      prev.cxSum += next.cxSum;
      prev.cySum += next.cySum;
      prev.count += next.count;
    } else {
      merged.push(next);
    }
  }

  const occupied = (options.existingZooms ?? [])
    .slice()
    .sort((a, b) => a.startMs - b.startMs);

  const generated: ZoomRegion[] = [];
  for (const w of merged) {
    // Carve out any overlapping manual zoom intervals so wide merged auto-zoom windows split
    // cleanly into before/after spans instead of silently dropping the trailing side.
    let fragments: Array<{ startMs: number; endMs: number }> = [
      { startMs: w.startMs, endMs: w.endMs },
    ];
    for (const ex of occupied) {
      const nextFragments: Array<{ startMs: number; endMs: number }> = [];
      for (const frag of fragments) {
        if (frag.endMs <= ex.startMs || frag.startMs >= ex.endMs) {
          nextFragments.push(frag);
          continue;
        }
        if (ex.startMs - frag.startMs >= AUTO_ZOOM_MIN_SEGMENT_MS) {
          nextFragments.push({ startMs: frag.startMs, endMs: ex.startMs });
        }
        if (frag.endMs - ex.endMs >= AUTO_ZOOM_MIN_SEGMENT_MS) {
          nextFragments.push({ startMs: ex.endMs, endMs: frag.endMs });
        }
      }
      fragments = nextFragments;
      if (fragments.length === 0) break;
    }

    for (const frag of fragments) {
      generated.push({
        id: createProjectId("zoom"),
        startMs: Math.round(frag.startMs),
        endMs: Math.round(frag.endMs),
        depth,
        focus: {
          cx: Math.max(0, Math.min(1, w.cxSum / w.count)),
          cy: Math.max(0, Math.min(1, w.cySum / w.count)),
        },
        mode: "auto",
        focusSpace: "source",
      });
    }
  }

  return generated;
}
