/**
 * @module components/timeline/TrackLane
 *
 * Horizontal track lane container with compact label badge and clipped visible viewport area.
 */
import type { ReactNode } from "react";

interface TrackLaneProps {
  label: string;
  heightPx?: number;
  emptyHint?: string;
  isEmpty?: boolean;
  children: ReactNode;
}

export function TrackLane({
  label,
  heightPx = 38,
  emptyHint,
  isEmpty = false,
  children,
}: TrackLaneProps) {
  return (
    <div className="flex items-stretch gap-2">
      <div
        className="flex w-16 shrink-0 items-center text-[10.5px] font-semibold tracking-wide uppercase"
        style={{ color: "var(--rs-ink-3)" }}
      >
        {label}
      </div>
      <div
        className="rs-tl-lane relative flex-1 overflow-hidden"
        style={{ height: `${heightPx}px` }}
      >
        {isEmpty && emptyHint ? (
          <div
            className="flex h-full w-full items-center justify-center px-3 text-[10.5px]"
            style={{ color: "var(--rs-ink-3)" }}
          >
            {emptyHint}
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
