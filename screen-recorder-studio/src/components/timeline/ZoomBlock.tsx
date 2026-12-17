/**
 * @module components/timeline/ZoomBlock
 *
 * Draggable and edge-resizable Zoom pill clamped strictly against neighboring zoom blocks
 * via `clampSpanAgainstNeighbours` and coalescing fluidly on the 3,000-entry undo stack.
 */
import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { ZoomIn } from "lucide-react";
import { clampSpanAgainstNeighbours } from "../../schema/spanMath";
import type { ZoomRegion } from "../../schema/project";

interface ZoomBlockProps {
  region: ZoomRegion;
  allZooms: readonly ZoomRegion[];
  selected: boolean;
  viewStartMs: number;
  viewEndMs: number;
  totalDurationMs: number;
  laneWidthPx: number;
  onSelect: () => void;
  onResizeOrMove: (
    patch: { startMs: number; endMs: number },
    coalesce: boolean
  ) => void;
}

export function ZoomBlock({
  region,
  allZooms,
  selected,
  viewStartMs,
  viewEndMs,
  totalDurationMs,
  laneWidthPx,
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
  const leftPct = ((region.startMs - viewStartMs) / span) * 100;
  const widthPct = ((region.endMs - region.startMs) / span) * 100;
  if (leftPct + widthPct < 0 || leftPct > 100) return null;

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

    let candStart = d.origStart;
    let candEnd = d.origEnd;
    if (d.kind === "move") {
      const len = d.origEnd - d.origStart;
      candStart = Math.max(0, Math.min(totalDurationMs - len, d.origStart + deltaMs));
      candEnd = candStart + len;
    } else if (d.kind === "left") {
      candStart = Math.min(d.origEnd - 250, Math.max(0, d.origStart + deltaMs));
    } else {
      candEnd = Math.max(d.origStart + 250, Math.min(totalDurationMs, d.origEnd + deltaMs));
    }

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
        left: `${Math.max(0, leftPct)}%`,
        width: `${Math.max(2, Math.min(100 - Math.max(0, leftPct), widthPct))}%`,
        outline: selected ? "2px solid var(--rs-ink)" : "none",
        ["--_c" as string]: "var(--rs-zoom)",
      }}
    >
      {/* Left trim handle */}
      <span
        onPointerDown={(e) => beginDrag(e, "left")}
        className="absolute top-0 bottom-0 left-0 flex w-2.5 cursor-ew-resize items-center justify-center rounded-l-md hover:bg-white/20"
      >
        <span className="h-2.5 w-0.5 rounded-full bg-white/80 opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
      <ZoomIn size={11} className="shrink-0" />
      <span className="truncate">{region.depth.toFixed(1)}x</span>
      {/* Right trim handle */}
      <span
        onPointerDown={(e) => beginDrag(e, "right")}
        className="absolute top-0 right-0 bottom-0 flex w-2.5 cursor-ew-resize items-center justify-center rounded-r-md hover:bg-white/20"
      >
        <span className="h-2.5 w-0.5 rounded-full bg-white/80 opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
    </div>
  );
}
