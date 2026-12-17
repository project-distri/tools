/**
 * @module schema/spanMath
 *
 * Non-destructive timeline region math and contiguous clip sequence operations.
 * Adapted directly from proven timeline engines in the reference corpus:
 *   - `coalesceByIdentity` & `clampSpanAgainstNeighbours` (monotonic, zero-cascade edits)
 *   - `closeClipGaps`, `packClipSequence`, `reorderClipSequence`, `mapClipSequenceTime`,
 *     `rippleRegions`, `rippleRegionAnchors` (contiguous clip sequence preserving source in-points)
 *   - `normalizeRegionSpan`, `spansOverlap`, `splitClipAtTime`, `deleteClipAndRipple`
 */

/** Minimal timeline interval with start/end millisecond bounds. */
export interface SpanLike {
  startMs: number;
  endMs: number;
}

/** Tagged span carrying a canonical identity hash for boundary coalescing. */
export interface IdentifiedSpan {
  id: string;
  start: number;
  end: number;
  identity: string;
}

/** Coalesced interval merging adjacent spans that share the same semantic identity. */
export interface MergedSpan {
  start: number;
  end: number;
  ids: string[];
  identity: string;
}

/** Timeline clip span carrying source in/out trim bounds and playback rate. */
export interface ClipSpanLike {
  id: string;
  assetId: string;
  startMs: number;
  endMs: number;
  sourceStartMs?: number;
  sourceEndMs?: number;
  sourceMinMs?: number;
  sourceMaxMs?: number;
  speed: number;
  muted: boolean;
  gain: number;
  showSourceAudio: boolean;
}

const NON_IDENTITY_FIELDS = new Set([
  "id",
  "clipId",
  "assetId",
  "sourceStartSec",
  "sourceEndSec",
  "sourceStartMs",
  "sourceEndMs",
  "startMs",
  "endMs",
  "startSec",
  "endSec",
  "reason",
  "origin",
  "source",
  "groupId",
]);

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/**
 * Computes canonical semantic identity for any timeline modifier region, ignoring position
 * and provenance fields so adjacent identical regions can coalesce cleanly on the ruler.
 */
export function regionIdentityKey(region: Record<string, unknown>): string {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(region)) {
    if (!NON_IDENTITY_FIELDS.has(key) && value !== undefined) payload[key] = value;
  }
  return stableStringify(payload);
}

/** Merges touching or nearly touching spans that share the exact same semantic identity. */
export function coalesceByIdentity(spans: IdentifiedSpan[], epsilonSec = 0.001): MergedSpan[] {
  const byIdentity = new Map<string, IdentifiedSpan[]>();
  for (const span of spans) {
    const list = byIdentity.get(span.identity) ?? [];
    list.push(span);
    byIdentity.set(span.identity, list);
  }
  const out: MergedSpan[] = [];
  for (const [identity, list] of byIdentity) {
    let cur: MergedSpan | null = null;
    for (const span of [...list].sort((a, b) => a.start - b.start)) {
      if (cur && span.start - cur.end <= epsilonSec) {
        cur.end = Math.max(cur.end, span.end);
        cur.ids.push(span.id);
      } else {
        cur = { start: span.start, end: span.end, ids: [span.id], identity };
        out.push(cur);
      }
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Clamps a desired span edit against non-overlapping neighbours ("walls") relative to the
 * pre-edit span `from`, preserving move length without ever modifying neighbouring regions.
 */
export function clampSpanAgainstNeighbours(
  desired: { start: number; end: number },
  others: Array<{ start: number; end: number }>,
  from: { start: number; end: number }
): { start: number; end: number } {
  let start = Math.min(desired.start, desired.end);
  let end = Math.max(desired.start, desired.end);
  const walls = others.filter((o) => o.end <= from.start || o.start >= from.end);
  for (;;) {
    const wall = walls.find((o) => o.start < end && o.end > start);
    if (!wall) return { start, end };
    walls.splice(walls.indexOf(wall), 1);
    if (wall.start >= from.end) {
      const denom = end - from.end;
      const t = denom !== 0 ? (wall.start - from.end) / denom : 0;
      if (start > from.start) start = from.start + t * (start - from.start);
      end = wall.start;
    } else {
      const denom = from.start - start;
      const t = denom !== 0 ? (from.start - wall.end) / denom : 0;
      if (end < from.end) end = from.end + t * (end - from.end);
      start = wall.end;
    }
  }
}

/** Returns true when two half-open intervals `[startMs, endMs)` overlap. */
export function spansOverlap(left: SpanLike, right: SpanLike): boolean {
  return left.endMs > right.startMs && left.startMs < right.endMs;
}

/** Clamps a desired `[startMs, endMs]` span cleanly inside `[0, totalMs]` honoring `minDurationMs`. */
export function normalizeRegionSpan(params: {
  startMs: number;
  endMs: number;
  totalMs: number;
  minDurationMs: number;
}): SpanLike {
  const { startMs, endMs, totalMs, minDurationMs } = params;
  const safeTotalMs = Math.max(0, totalMs);
  const safeMinDurationMs = Math.max(0, Math.min(minDurationMs, safeTotalMs));
  const clampedStart = Math.max(0, Math.min(startMs, safeTotalMs));
  const normalizedStart = Math.max(0, Math.min(clampedStart, safeTotalMs - safeMinDurationMs));
  const normalizedEnd = Math.min(
    safeTotalMs,
    Math.max(endMs, normalizedStart + safeMinDurationMs)
  );
  return { startMs: normalizedStart, endMs: normalizedEnd };
}

/** Returns a clip's effective source-media start offset (falling back to timeline `startMs`). */
export function getClipSourceStartMs(clip: Pick<ClipSpanLike, "startMs" | "sourceStartMs">): number {
  return clip.sourceStartMs ?? clip.startMs;
}

/** Returns clips sorted chronologically by `startMs` then `endMs`. */
export function sortClipRegions<T extends Pick<ClipSpanLike, "startMs" | "endMs">>(clips: T[]): T[] {
  return [...clips].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

function safeSpeed(clip: Pick<ClipSpanLike, "speed">): number {
  return Number.isFinite(clip.speed) && clip.speed > 0 ? clip.speed : 1;
}

/** Packs clips contiguously from t = 0 while preserving each clip's source in-point. */
export function packClipSequence<T extends ClipSpanLike>(clips: T[]): T[] {
  let cursor = 0;
  return clips.map((clip) => {
    const duration = Math.max(1, clip.endMs - clip.startMs);
    const next =
      clip.startMs === cursor && clip.endMs === cursor + duration
        ? clip
        : {
            ...clip,
            sourceStartMs: getClipSourceStartMs(clip),
            startMs: cursor,
            endMs: cursor + duration,
          };
    cursor += duration;
    return next;
  });
}

/** Sorts clips chronologically and packs gaps contiguously starting at `0 ms`. */
export function closeClipGaps<T extends ClipSpanLike>(clips: T[]): T[] {
  return packClipSequence(sortClipRegions(clips));
}

/** Moves clip `id` to `sequenceIndex` and repacks the full clip timeline contiguously. */
export function reorderClipSequence<T extends ClipSpanLike>(
  clips: T[],
  id: string,
  sequenceIndex: number
): T[] {
  const ordered = sortClipRegions(clips);
  const activeIndex = ordered.findIndex((c) => c.id === id);
  if (activeIndex < 0 || !Number.isFinite(sequenceIndex)) return closeClipGaps(clips);
  const [active] = ordered.splice(activeIndex, 1);
  if (!active) return closeClipGaps(clips);
  ordered.splice(Math.max(0, Math.min(ordered.length, Math.round(sequenceIndex))), 0, active);
  return packClipSequence(ordered);
}

function mapWithinClip(timeMs: number, before: ClipSpanLike, after: ClipSpanLike): number {
  const source = getClipSourceStartMs(before) + (timeMs - before.startMs) * safeSpeed(before);
  return Math.round(
    Math.max(
      after.startMs,
      Math.min(
        after.endMs,
        after.startMs + (source - getClipSourceStartMs(after)) / safeSpeed(after)
      )
    )
  );
}

/** Projects a timeline timestamp across before/after clip sequences after splits, deletes, or speed changes. */
export function mapClipSequenceTime(
  timeMs: number,
  before: ClipSpanLike[],
  after: ClipSpanLike[]
): number {
  if (before.length === 0) return timeMs;
  const sorted = sortClipRegions(before);
  const owner = sorted.find((c) => timeMs >= c.startMs && timeMs < c.endMs);
  const next = owner && after.find((c) => c.id === owner.id);
  if (owner && next) return mapWithinClip(timeMs, owner, next);

  const beforeEnd = Math.max(...before.map((c) => c.endMs));
  const afterEnd = Math.max(0, ...after.map((c) => c.endMs));
  if (timeMs >= beforeEnd) return Math.round(afterEnd + timeMs - beforeEnd);
  const following = sorted.find(
    (c) => c.startMs >= timeMs && after.some((cand) => cand.id === c.id)
  );
  return following ? after.find((c) => c.id === following.id)!.startMs : afterEnd;
}

/** Repositions point-anchored regions (`AudioRegion`) across clip ripples, pruning regions stranded in deleted trailing clips. */
export function rippleRegionAnchors<T extends SpanLike>(
  regions: T[],
  before: ClipSpanLike[],
  after: ClipSpanLike[]
): T[] {
  const afterEnd = Math.max(0, ...after.map((c) => c.endMs));
  const hasBeforeClips = before.length > 0;
  return regions.flatMap((region) => {
    const startMs = mapClipSequenceTime(region.startMs, before, after);
    if (hasBeforeClips && (afterEnd <= 0 || startMs >= afterEnd)) {
      return [];
    }
    const rawEnd = startMs + (region.endMs - region.startMs);
    const endMs = afterEnd > 0 ? Math.min(afterEnd, rawEnd) : rawEnd;
    if (endMs <= startMs) return [];
    return [{ ...region, startMs, endMs }];
  });
}

/** Structural minimal interface for a caption word token processed by span utilities. */
export interface CaptionWordLike {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  originalText?: string;
  source?: "asr" | "user" | "synth";
}

/** Structural minimal interface for a timed caption cue processed by span utilities. */
export interface CaptionCueLike {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  words: CaptionWordLike[];
  trackIndex: number;
}

/**
 * Remaps `CaptionCue[]` (and every inner `CaptionWord` timestamp + `text`) across clip
 * splits, deletes, trims, or speed edits so Karaoke highlighting & Word-Cut Ripple stay accurate.
 */
export function rippleCaptionCues<T extends CaptionCueLike>(
  cues: T[],
  before: ClipSpanLike[],
  after: ClipSpanLike[]
): T[] {
  const usedIds = new Set(cues.map((c) => c.id));
  return cues.flatMap((cue) => {
    const pieces = before.flatMap((clip) => {
      const next = after.find((cand) => cand.id === clip.id);
      const origStart = Math.max(cue.startMs, clip.startMs);
      const origEnd = Math.min(cue.endMs, clip.endMs);
      if (!next || origEnd <= origStart) return [];
      const startMs = mapWithinClip(origStart, clip, next);
      const endMs = mapWithinClip(origEnd, clip, next);
      if (endMs <= startMs) return [];

      const remappedWords: CaptionWordLike[] = [];
      for (const word of cue.words) {
        if (word.endMs <= origStart || word.startMs >= origEnd) continue;
        const wClampedStart = Math.max(origStart, word.startMs);
        const wClampedEnd = Math.min(origEnd, word.endMs);
        const wStart = mapWithinClip(wClampedStart, clip, next);
        const wEnd = Math.max(wStart + 1, mapWithinClip(wClampedEnd, clip, next));
        remappedWords.push({ ...word, startMs: wStart, endMs: wEnd });
      }
      return [{ startMs, endMs, words: remappedWords }];
    });

    if (pieces.length === 0) return [];
    const merged: Array<{ startMs: number; endMs: number; words: CaptionWordLike[] }> = [];
    for (const piece of pieces.sort((a, b) => a.startMs - b.startMs)) {
      const prev = merged[merged.length - 1];
      if (prev && piece.startMs <= prev.endMs + 20) {
        prev.endMs = Math.max(prev.endMs, piece.endMs);
        prev.words.push(...piece.words);
      } else {
        merged.push({ ...piece, words: [...piece.words] });
      }
    }

    let part = 1;
    return merged.map((seg, idx) => {
      const nextWords = seg.words;
      const nextText =
        cue.words.length > 0 && nextWords.length > 0
          ? nextWords.map((w) => w.text).join(" ")
          : cue.text;
      if (idx === 0) {
        return {
          ...cue,
          startMs: seg.startMs,
          endMs: seg.endMs,
          words: nextWords as T["words"],
          text: nextText,
        };
      }
      let id: string;
      do {
        id = `${cue.id}-part-${part++}`;
      } while (usedIds.has(id));
      usedIds.add(id);
      return {
        ...cue,
        id,
        startMs: seg.startMs,
        endMs: seg.endMs,
        words: nextWords as T["words"],
        text: nextText,
      };
    });
  });
}

/** Remaps continuous effects (zooms/masks) across clip splits, deletes, or speed changes. */
export function rippleRegions<T extends { id?: string; startMs: number; endMs: number }>(
  regions: T[],
  before: ClipSpanLike[],
  after: ClipSpanLike[]
): T[] {
  const usedIds = new Set(regions.flatMap((r) => (r.id ? [r.id] : [])));
  return regions.flatMap((region) => {
    const retainedSpans = before.flatMap((clip) => {
      const next = after.find((cand) => cand.id === clip.id);
      const start = Math.max(region.startMs, clip.startMs);
      const end = Math.min(region.endMs, clip.endMs);
      if (!next || end <= start) return [];
      const startMs = mapWithinClip(start, clip, next);
      const endMs = mapWithinClip(end, clip, next);
      return endMs > startMs ? [{ startMs, endMs }] : [];
    });
    if (retainedSpans.length === 0) return [];
    const merged: SpanLike[] = [];
    for (const span of retainedSpans.sort((a, b) => a.startMs - b.startMs)) {
      const prev = merged[merged.length - 1];
      if (prev && span.startMs <= prev.endMs) {
        prev.endMs = Math.max(prev.endMs, span.endMs);
      } else {
        merged.push({ ...span });
      }
    }
    let part = 1;
    return merged.map((span, idx) => {
      if (idx === 0 || !region.id) return { ...region, ...span };
      let id: string;
      do {
        id = `${region.id}-part-${part++}`;
      } while (usedIds.has(id));
      usedIds.add(id);
      return { ...region, ...span, id };
    });
  });
}

/** Splits the clip enclosing `splitTimeMs` into two contiguous clips preserving source bounds. */
export function splitClipAtTime<T extends ClipSpanLike>(
  clips: T[],
  splitTimeMs: number,
  createRightId: () => string,
  minClipDurationMs = 100
): T[] {
  const ordered = sortClipRegions(clips);
  const idx = ordered.findIndex(
    (c) => splitTimeMs >= c.startMs + minClipDurationMs && splitTimeMs <= c.endMs - minClipDurationMs
  );
  if (idx < 0) return ordered;

  const clip = ordered[idx]!;
  const spd = safeSpeed(clip);
  const leftSourceStart = getClipSourceStartMs(clip);
  const splitSourceMs = Math.round(leftSourceStart + (splitTimeMs - clip.startMs) * spd);
  const originalSourceEnd = clip.sourceEndMs ?? Math.round(leftSourceStart + (clip.endMs - clip.startMs) * spd);

  const left: T = {
    ...clip,
    endMs: Math.round(splitTimeMs),
    sourceStartMs: leftSourceStart,
    sourceEndMs: splitSourceMs,
  };
  const right: T = {
    ...clip,
    id: createRightId(),
    startMs: Math.round(splitTimeMs),
    endMs: clip.endMs,
    sourceStartMs: splitSourceMs,
    sourceEndMs: originalSourceEnd,
  };

  const next = [...ordered];
  next.splice(idx, 1, left, right);
  return packClipSequence(next);
}

/** Changes playback speed of a single clip and ripples downstream clip + region timings. */
export function setClipSpeedAndPack<T extends ClipSpanLike>(
  clips: T[],
  clipId: string,
  nextSpeed: number
): T[] {
  const updated = sortClipRegions(clips).map((clip) => {
    if (clip.id !== clipId) return clip;
    const oldSpeed = safeSpeed(clip);
    const finiteSpeed = Number.isFinite(nextSpeed) && nextSpeed > 0 ? nextSpeed : oldSpeed;
    const clamped = Math.max(0.25, Math.min(4, finiteSpeed));
    const srcStart = getClipSourceStartMs(clip);
    const sourceSpan =
      clip.sourceEndMs !== undefined && Number.isFinite(clip.sourceEndMs)
        ? Math.max(20, clip.sourceEndMs - srcStart)
        : Math.max(20, (clip.endMs - clip.startMs) * oldSpeed);
    const nextDurationMs = Math.max(50, Math.round(sourceSpan / clamped));
    return {
      ...clip,
      speed: clamped,
      endMs: clip.startMs + nextDurationMs,
    };
  });
  return packClipSequence(updated);
}

/**
 * Non-destructively trims a clip's `left` (`sourceStartMs`) or `right` (`sourceEndMs`) edge
 * clamped within `[sourceMinMs, sourceMaxMs]` and packs the clip sequence contiguously.
 */
export function trimClipEdgeAndPack<T extends ClipSpanLike>(
  clips: T[],
  clipId: string,
  side: "left" | "right",
  nextSourceMs: number,
  minClipDurationMs = 200
): T[] {
  const ordered = sortClipRegions(clips);
  const updated = ordered.map((clip) => {
    if (clip.id !== clipId) return clip;
    const spd = safeSpeed(clip);
    const srcStart = getClipSourceStartMs(clip);
    const srcEnd = clip.sourceEndMs ?? Math.round(srcStart + (clip.endMs - clip.startMs) * spd);
    const srcMin = clip.sourceMinMs ?? 0;
    const safeTarget = Number.isFinite(nextSourceMs) ? nextSourceMs : side === "left" ? srcStart : srcEnd;
    // Allow unrestricted right extension when `sourceMaxMs` is unset instead of locking at `srcEnd`.
    const srcMax = clip.sourceMaxMs ?? Math.max(srcEnd, safeTarget);
    const availableSrc = Math.max(1, srcMax - srcMin);
    const minSrcSpan = Math.min(availableSrc, Math.max(1, Math.round(minClipDurationMs * spd)));
    const minTimelineFloor = Math.min(50, Math.max(1, Math.round(availableSrc / spd)));

    if (side === "left") {
      const clampedStart = Math.round(
        Math.max(srcMin, Math.min(srcEnd - minSrcSpan, safeTarget))
      );
      const nextDur = Math.max(minTimelineFloor, Math.round((srcEnd - clampedStart) / spd));
      return {
        ...clip,
        sourceStartMs: clampedStart,
        sourceEndMs: srcEnd,
        endMs: clip.startMs + nextDur,
      };
    }

    const clampedEnd = Math.round(
      Math.min(srcMax, Math.max(srcStart + minSrcSpan, safeTarget))
    );
    const nextDur = Math.max(minTimelineFloor, Math.round((clampedEnd - srcStart) / spd));
    return {
      ...clip,
      sourceStartMs: srcStart,
      sourceEndMs: clampedEnd,
      endMs: clip.startMs + nextDur,
    };
  });
  return packClipSequence(updated);
}

/** Snaps `valueMs` to the closest target in `targetsMs` within `toleranceMs`. */
export function snapTimelineValue(
  valueMs: number,
  targetsMs: readonly number[],
  toleranceMs: number
): { snappedMs: number; guideMs: number | null } {
  let best = valueMs;
  let bestDist = toleranceMs;
  let guideMs: number | null = null;
  for (const t of targetsMs) {
    const d = Math.abs(t - valueMs);
    if (d <= bestDist) {
      bestDist = d;
      best = t;
      guideMs = t;
    }
  }
  return { snappedMs: best, guideMs };
}

/**
 * Computes clipped `[leftPct, widthPct]` coordinates inside a zoomed timeline viewport `[viewStartMs, viewEndMs]`
 * so partially offscreen blocks truncate cleanly at `0%` / `100%` without overflowing past `endMs`.
 */
export function computeVisibleTimelineBoxPct(
  itemStartMs: number,
  itemEndMs: number,
  viewStartMs: number,
  viewEndMs: number,
  minWidthPct = 1.5
): { leftPct: number; widthPct: number } | null {
  if (itemEndMs <= viewStartMs || itemStartMs >= viewEndMs) return null;
  const span = Math.max(100, viewEndMs - viewStartMs);
  const rawLeft = ((itemStartMs - viewStartMs) / span) * 100;
  const rawRight = ((itemEndMs - viewStartMs) / span) * 100;
  const visStart = Math.max(0, rawLeft);
  const visEnd = Math.min(100, rawRight);
  const rawW = visEnd - visStart;
  if (rawW <= 0) return null;
  const cappedMin = Math.min(minWidthPct, 100 - visStart);
  const widthPct = Math.min(100 - visStart, Math.max(rawW, cappedMin));
  return { leftPct: visStart, widthPct };
}
