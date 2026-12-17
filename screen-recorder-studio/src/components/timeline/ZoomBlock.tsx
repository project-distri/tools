/**
 * @module components/timeline/ZoomBlock
 *
 * Draggable and edge-resizable Zoom pill clamped strictly against neighboring zoom blocks
 * via `clampSpanAgainstNeighbours` and coalescing fluidly on the 3,000-entry undo stack.
 */
import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { ZoomIn } from "lucide-react";
import {
  clampSpanAgainstNeighbours,
  computeVisibleTimelineBoxPct,
  snapTimelineValue,
} from "../../schema/spanMath";
import type { ZoomRegion } from "../../schema/project";

interface ZoomBlockProps {
  region: ZoomRegion;
  allZooms: readonly ZoomRegion[];
  selected: boolean;
  viewStartMs: number;
  viewEndMs: number;
  totalDurationMs: number;
  laneWidthPx: number;
  snapTargetsMs?: readonly number[];
  onSnapGuide?: (guideMs: number | null) => void;
  onSelect: () => void;
  onResizeOrMove: (
    patch: { startMs: number; endMs: number },
    coalesce: boolean
  ) => void;
}

/** Non-overlapping draggable and resizable camera zoom segment pill on the timeline track. */
export function ZoomBlock({
  region,
  allZooms,
  selected,
  viewStartMs,
  viewEndMs,
  totalDurationMs,
  laneWidthPx,
  snapTargetsMs = [],
  onSnapGuide,
  onSelect,
  onResizeOrMove,
}: ZoomBlockProps) {
  const dragRef = useRef<{
    kind: "move" | "left" | "right";
    startX: number;
    origStart: number;
    origEnd: number;
    lastSpan: { startMs: number; endMs: number };
  } | null>(null);

  const span = Math.max(100, viewEndMs - viewStartMs);
  const box = computeVisibleTimelineBoxPct(region.startMs, region.endMs, viewStartMs, viewEndMs, 2);
  if (!box) return null;

  const beginDrag = (e: ReactPointerEvent, kind: "move" | "left" | "right") => {
    e.stopPropagation();
    onSelect();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      kind,
      startX: e.clientX,
      origStart: region.startMs,
      origEnd: region.endMs,
      lastSpan: { startMs: region.startMs, endMs: region.endMs },
    };
  };

  const handleMove = (e: ReactPointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    const pxWidth = Math.max(120, laneWidthPx);
    const deltaMs = Math.round(((e.clientX - d.startX) / pxWidth) * span);

    const toleranceMs = Math.max(60, Math.round((8 / pxWidth) * span));
    let candStart = d.origStart;
    let candEnd = d.origEnd;
    let activeGuide: number | null = null;

    if (d.kind === "move") {
      const len = d.origEnd - d.origStart;
      candStart = Math.max(0, Math.min(totalDurationMs - len, d.origStart + deltaMs));
      if (!e.altKey && snapTargetsMs.length > 0) {
        const sSnap = snapTimelineValue(candStart, snapTargetsMs, toleranceMs);
        const eSnap = snapTimelineValue(candStart + len, snapTargetsMs, toleranceMs);
        if (sSnap.guideMs !== null) {
          candStart = Math.max(0, Math.min(totalDurationMs - len, sSnap.snappedMs));
          activeGuide = sSnap.guideMs;
        } else if (eSnap.guideMs !== null) {
          candStart = Math.max(0, Math.min(totalDurationMs - len, eSnap.snappedMs - len));
          activeGuide = eSnap.guideMs;
        }
      }
      candEnd = candStart + len;
    } else if (d.kind === "left") {
      candStart = Math.min(d.origEnd - 250, Math.max(0, d.origStart + deltaMs));
      if (!e.altKey && snapTargetsMs.length > 0) {
        const sSnap = snapTimelineValue(candStart, snapTargetsMs, toleranceMs);
        if (sSnap.guideMs !== null) {
          candStart = Math.min(d.origEnd - 250, Math.max(0, sSnap.snappedMs));
          activeGuide = sSnap.guideMs;
        }
      }
    } else {
      candEnd = Math.max(d.origStart + 250, Math.min(totalDurationMs, d.origEnd + deltaMs));
      if (!e.altKey && snapTargetsMs.length > 0) {
        const eSnap = snapTimelineValue(candEnd, snapTargetsMs, toleranceMs);
        if (eSnap.guideMs !== null) {
          candEnd = Math.max(d.origStart + 250, Math.min(totalDurationMs, eSnap.snappedMs));
          activeGuide = eSnap.guideMs;
        }
      }
    }
    onSnapGuide?.(activeGuide);

    const clamped = clampSpanAgainstNeighbours(
      { start: candStart, end: candEnd },
      allZooms
        .filter((z) => z.id !== region.id)
        .map((z) => ({ start: z.startMs, end: z.endMs })),
      { start: d.origStart, end: d.origEnd }
    );
    const out = { startMs: Math.round(clamped.start), endMs: Math.round(clamped.end) };
    d.lastSpan = out;
    onResizeOrMove(out, true);
  };

  const handleEnd = (e: ReactPointerEvent) => {
    const d = dragRef.current;
    onSnapGuide?.(null);
    if (!d) return;
    e.stopPropagation();
    onResizeOrMove(d.lastSpan, false);
    dragRef.current = null;
  };

  const durMs = Math.max(1, region.endMs - region.startMs);
  const rampPct = Math.min(24, (320 / durMs) * 100);

  return (
    <div
      onPointerDown={(e) => beginDrag(e, "move")}
      onPointerMove={handleMove}
      onPointerUp={handleEnd}
      onPointerCancel={handleEnd}
      className="rs-candy-pill group absolute top-1.5 bottom-1.5 overflow-hidden cursor-grab select-none active:cursor-grabbing"
      style={{
        left: `${box.leftPct}%`,
        width: `${box.widthPct}%`,
        outline: selected ? "2px solid var(--rs-ink)" : "none",
        ["--_c" as string]: "var(--rs-zoom)",
      }}
    >
      {/* Spring ease-in / ease-out transition trail ramps */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 bottom-0 left-0 bg-gradient-to-r from-black/35 to-transparent"
        style={{ width: `${rampPct}%` }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-0 bottom-0 bg-gradient-to-l from-black/35 to-transparent"
        style={{ width: `${rampPct}%` }}
      />
      {/* Left trim handle */}
      <span
        onPointerDown={(e) => beginDrag(e, "left")}
        className="relative z-10 flex h-full w-2.5 shrink-0 cursor-ew-resize items-center justify-center rounded-l-md hover:bg-white/20"
      >
        <span className="h-2.5 w-0.5 rounded-full bg-white/80 opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
      <ZoomIn size={11} className="relative z-10 shrink-0" />
      <span className="relative z-10 truncate">{region.depth.toFixed(1)}x</span>
      {/* Right trim handle */}
      <span
        onPointerDown={(e) => beginDrag(e, "right")}
        className="relative z-10 ml-auto flex h-full w-2.5 shrink-0 cursor-ew-resize items-center justify-center rounded-r-md hover:bg-white/20"
      >
        <span className="h-2.5 w-0.5 rounded-full bg-white/80 opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
    </div>
  );
}
