/**
 * @module components/timeline/TrackLane
 *
 * Horizontal track lane container with compact label badge and clipped visible viewport area.
 */
import { Plus } from "lucide-react";
import { useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

interface TrackLaneProps {
  label: string;
  heightPx?: number;
  emptyHint?: string;
  isEmpty?: boolean;
  ghostAddLabel?: string;
  onGhostAddAtFrac?: (frac: number) => void;
  onEmptyPointerDown?: (frac: number, e: ReactPointerEvent<HTMLDivElement>) => void;
  children: ReactNode;
}

/** Reusable horizontal timeline lane row supporting ghost quick-add hover previews. */
export function TrackLane({
  label,
  heightPx = 38,
  emptyHint,
  isEmpty = false,
  ghostAddLabel,
  onGhostAddAtFrac,
  onEmptyPointerDown,
  children,
}: TrackLaneProps) {
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);

  return (
    <div className="flex items-stretch gap-2">
      <div
        className="flex w-16 shrink-0 items-center text-[11px] font-semibold tracking-tight"
        style={{ color: "var(--rs-ink-2)" }}
      >
        {label}
      </div>
      <div
        onMouseMove={(e) => {
          if (!ghostAddLabel || !onGhostAddAtFrac) return;
          if (e.target !== e.currentTarget) {
            if (hoverFrac !== null) setHoverFrac(null);
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          setHoverFrac(frac);
        }}
        onMouseLeave={() => setHoverFrac(null)}
        onPointerDown={(e) => {
          if (!onEmptyPointerDown) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          onEmptyPointerDown(frac, e);
        }}
        className="rs-tl-lane relative flex-1 overflow-hidden cursor-ew-resize"
        style={{
          height: `${heightPx}px`,
          border: "1px solid color-mix(in srgb, var(--rs-border) 55%, transparent)",
        }}
      >
        {isEmpty && emptyHint && (
          <div
            className="pointer-events-none flex h-full w-full items-center justify-center px-3 text-[10.5px]"
            style={{ color: "var(--rs-ink-3)" }}
          >
            {emptyHint}
          </div>
        )}
        {hoverFrac !== null && ghostAddLabel && onGhostAddAtFrac && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onGhostAddAtFrac(hoverFrac);
            }}
            className="absolute top-1.5 bottom-1.5 z-10 inline-flex -translate-x-1/2 items-center gap-1 rounded-md border border-dashed border-indigo-400/70 bg-indigo-500/20 px-2 text-[10px] font-semibold text-indigo-200 hover:bg-indigo-500/35"
            style={{ left: `${Math.max(8, Math.min(92, hoverFrac * 100))}%` }}
          >
            <Plus size={10} />
            <span>{ghostAddLabel}</span>
          </button>
        )}
        {children}
      </div>
    </div>
  );
}
