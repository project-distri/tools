/**
 * @module components/timeline/MaskBlock
 *
 * Draggable & edge-resizable Privacy Mask pill synchronized with active stage MaskRegions.
 */
import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { EyeOff } from "lucide-react";
import type { MaskRegion } from "../../schema/project";
import { computeVisibleTimelineBoxPct, snapTimelineValue } from "../../schema/spanMath";

interface MaskBlockProps {
  region: MaskRegion;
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

/** Interactive timeline block representing a timed privacy blur, pixelate, solid, or spotlight mask. */
export function MaskBlock({
  region,
  selected,
  viewStartMs,
  viewEndMs,
  totalDurationMs,
  laneWidthPx,
  snapTargetsMs = [],
  onSnapGuide,
  onSelect,
  onResizeOrMove,
}: MaskBlockProps) {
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

    let startMs = d.origStart;
    let endMs = d.origEnd;
    let activeGuide: number | null = null;

    if (d.kind === "move") {
      const len = d.origEnd - d.origStart;
      startMs = Math.max(0, Math.min(totalDurationMs - len, d.origStart + deltaMs));
      if (!e.altKey && snapTargetsMs.length > 0) {
        const sSnap = snapTimelineValue(startMs, snapTargetsMs, toleranceMs);
        const eSnap = snapTimelineValue(startMs + len, snapTargetsMs, toleranceMs);
        if (sSnap.guideMs !== null) {
          startMs = Math.max(0, Math.min(totalDurationMs - len, sSnap.snappedMs));
          activeGuide = sSnap.guideMs;
        } else if (eSnap.guideMs !== null) {
          startMs = Math.max(0, Math.min(totalDurationMs - len, eSnap.snappedMs - len));
          activeGuide = eSnap.guideMs;
        }
      }
      endMs = startMs + len;
    } else if (d.kind === "left") {
      startMs = Math.min(d.origEnd - 200, Math.max(0, d.origStart + deltaMs));
      if (!e.altKey && snapTargetsMs.length > 0) {
        const sSnap = snapTimelineValue(startMs, snapTargetsMs, toleranceMs);
        if (sSnap.guideMs !== null) {
          startMs = Math.min(d.origEnd - 200, Math.max(0, sSnap.snappedMs));
          activeGuide = sSnap.guideMs;
        }
      }
    } else {
      endMs = Math.max(d.origStart + 200, Math.min(totalDurationMs, d.origEnd + deltaMs));
      if (!e.altKey && snapTargetsMs.length > 0) {
        const eSnap = snapTimelineValue(endMs, snapTargetsMs, toleranceMs);
        if (eSnap.guideMs !== null) {
          endMs = Math.max(d.origStart + 200, Math.min(totalDurationMs, eSnap.snappedMs));
          activeGuide = eSnap.guideMs;
        }
      }
    }
    onSnapGuide?.(activeGuide);
    d.lastSpan = { startMs, endMs };
    onResizeOrMove(d.lastSpan, true);
  };

  const handleEnd = (e: ReactPointerEvent) => {
    const d = dragRef.current;
    onSnapGuide?.(null);
    if (!d) return;
    e.stopPropagation();
    onResizeOrMove(d.lastSpan, false);
    dragRef.current = null;
  };

  return (
    <div
      onPointerDown={(e) => beginDrag(e, "move")}
      onPointerMove={handleMove}
      onPointerUp={handleEnd}
      onPointerCancel={handleEnd}
      className="rs-candy-pill group absolute top-1.5 bottom-1.5 cursor-grab select-none active:cursor-grabbing"
      style={{
        left: `${box.leftPct}%`,
        width: `${box.widthPct}%`,
        outline: selected ? "2px solid var(--rs-ink)" : "none",
        ["--_c" as string]: "var(--rs-mask)",
      }}
    >
      <span
        onPointerDown={(e) => beginDrag(e, "left")}
        className="absolute top-0 bottom-0 left-0 flex w-2.5 cursor-ew-resize items-center justify-center rounded-l-md hover:bg-white/20"
      >
        <span className="h-2.5 w-0.5 rounded-full bg-white/80 opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
      <EyeOff size={11} className="shrink-0" />
      <span className="truncate capitalize">{region.mode}</span>
      <span
        onPointerDown={(e) => beginDrag(e, "right")}
        className="absolute top-0 right-0 bottom-0 flex w-2.5 cursor-ew-resize items-center justify-center rounded-r-md hover:bg-white/20"
      >
        <span className="h-2.5 w-0.5 rounded-full bg-white/80 opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
    </div>
  );
}
