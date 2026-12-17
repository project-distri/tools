/**
 * @module components/timeline/PlayheadRuler
 *
 * Adaptive timeline time-axis ruler (`calculateAxisScale`, `formatTimeLabel`) with pointer-scrub
 * seeking across the visible timeline window `[viewStartMs, viewEndMs]`.
 */
import type { PointerEvent as ReactPointerEvent } from "react";
import type { StudioNote } from "../../schema/project";

const SCALE_CANDIDATES = [
  { intervalMs: 100, labelStepMs: 100 },
  { intervalMs: 250, labelStepMs: 250 },
  { intervalMs: 500, labelStepMs: 500 },
  { intervalMs: 1000, labelStepMs: 1000 },
  { intervalMs: 2000, labelStepMs: 2000 },
  { intervalMs: 5000, labelStepMs: 5000 },
  { intervalMs: 10000, labelStepMs: 10000 },
  { intervalMs: 15000, labelStepMs: 15000 },
  { intervalMs: 30000, labelStepMs: 30000 },
  { intervalMs: 60000, labelStepMs: 60000 },
  { intervalMs: 120000, labelStepMs: 120000 },
  { intervalMs: 300000, labelStepMs: 300000 },
] as const;

/** Selects major/minor tick spacing (ms) matching the current timeline zoom scale. */
export function calculateAxisScale(
  visibleMs: number,
  widthPx = 900
): { intervalMs: number } {
  const targetMarkers = Math.max(2, Math.floor(widthPx / 150));
  const candidate =
    SCALE_CANDIDATES.find((c) => visibleMs / c.intervalMs <= targetMarkers) ??
    SCALE_CANDIDATES[SCALE_CANDIDATES.length - 1]!;
  return { intervalMs: candidate.intervalMs };
}

/** Formats millisecond ruler tick offsets into concise human-readable `mm:ss` or sub-second labels. */
export function formatTimeLabel(ms: number, intervalMs = 1000): string {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const digits = intervalMs < 250 ? 2 : intervalMs < 1000 ? 1 : 0;
  const factor = 10 ** digits;
  const total =
    (digits ? Math.round((safe / 1000) * factor) : Math.floor(safe / 1000)) / factor;
  const hours = Math.floor(total / 3600);
  const mins = Math.floor(total / 60) % 60;
  const remSecs = (total % 60).toFixed(digits).padStart(digits > 0 ? 3 + digits : 2, "0");
  return hours > 0
    ? `${hours}:${String(mins).padStart(2, "0")}:${remSecs}`
    : `${mins}:${remSecs}`;
}

interface PlayheadRulerProps {
  viewStartMs: number;
  viewEndMs: number;
  totalDurationMs: number;
  playheadMs?: number;
  widthPx?: number;
  notes?: readonly StudioNote[];
  onSelectNote?: (note: StudioNote) => void;
  onScrubStart: (e: ReactPointerEvent<HTMLDivElement>) => void;
}

/** Interactive scrubbable time ruler rendering major/minor ticks, timestamped note pins, and the playhead needle. */
export function PlayheadRuler({
  viewStartMs,
  viewEndMs,
  totalDurationMs,
  playheadMs = 0,
  widthPx = 900,
  notes = [],
  onSelectNote,
  onScrubStart,
}: PlayheadRulerProps) {
  const span = Math.max(100, viewEndMs - viewStartMs);
  const { intervalMs } = calculateAxisScale(span, Math.max(180, widthPx));
  const firstTick = Math.ceil(Math.max(0, viewStartMs) / intervalMs);
  const lastTick = Math.floor(Math.min(totalDurationMs, viewEndMs) / intervalMs);

  const ticks: number[] = [];
  for (let t = firstTick; t <= lastTick; t++) {
    ticks.push(t * intervalMs);
  }

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Timeline playhead ruler"
      aria-valuemin={0}
      aria-valuemax={Math.round(totalDurationMs)}
      aria-valuenow={Math.max(0, Math.min(Math.round(totalDurationMs), Math.round(playheadMs)))}
      onPointerDown={onScrubStart}
      className="relative h-6 shrink-0 cursor-ew-resize select-none border-b"
      style={{ borderColor: "var(--rs-border-soft)" }}
    >
      {ticks.map((ms) => {
        const pct = ((ms - viewStartMs) / span) * 100;
        if (pct < 0 || pct > 100) return null;
        return (
          <div
            key={ms}
            className="pointer-events-none absolute top-0 bottom-0 flex flex-col justify-end pb-1"
            style={{ left: `${pct}%` }}
          >
            <span
              className="h-1.5 w-px"
              style={{ background: "var(--rs-border-strong)" }}
            />
            <span
              className="-translate-x-1/2 text-[10px] font-medium tabular-nums"
              style={{ color: "var(--rs-ink-3)" }}
            >
              {formatTimeLabel(ms, intervalMs)}
            </span>
          </div>
        );
      })}
      {notes.map((note) => {
        const pct = ((note.timestampMs - viewStartMs) / span) * 100;
        if (pct < 0 || pct > 100) return null;
        return (
          <button
            key={note.id}
            type="button"
            title={note.markdown ? `Note: ${note.markdown.slice(0, 60)}` : "Jump to note"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onSelectNote?.(note);
            }}
            className="absolute top-0.5 z-10 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[2px] border border-slate-950 bg-amber-400 shadow transition-transform hover:scale-125"
            style={{ left: `${pct}%` }}
          />
        );
      })}
    </div>
  );
}
