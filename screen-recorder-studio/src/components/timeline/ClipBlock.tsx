/**
 * @module components/timeline/ClipBlock
 *
 * Contiguous `ClipRegion` block with inline high-DPI `99.5th`-percentile waveform rendering,
 * clip speed badge, selection highlight, and ripple-delete / speed-cycle controls.
 */
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { Gauge, VolumeX } from "lucide-react";
import type { AudioPeaksData } from "../../audio/waveformExtractor";
import type { ClipRegion } from "../../schema/project";
import { computeVisibleTimelineBoxPct } from "../../schema/spanMath";
import { formatTimeLabel } from "./PlayheadRuler";

interface ClipBlockProps {
  clip: ClipRegion;
  index: number;
  selected: boolean;
  peaks: AudioPeaksData | null;
  viewStartMs: number;
  viewEndMs: number;
  laneWidthPx: number;
  onSelect: () => void;
  onCycleSpeed: () => void;
  onTrimEdge?: (side: "left" | "right", nextSourceMs: number, coalesce: boolean) => void;
}

/** Interactive timeline block displaying a clip's thumbnail/waveform summary, trim handles, and selection ring. */
export function ClipBlock({
  clip,
  index,
  selected,
  peaks,
  viewStartMs,
  viewEndMs,
  laneWidthPx,
  onSelect,
  onCycleSpeed,
  onTrimEdge,
}: ClipBlockProps) {
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);
  const trimDragRef = useRef<{
    side: "left" | "right";
    startX: number;
    origSourceMs: number;
    lastSourceMs: number;
  } | null>(null);

  const span = Math.max(100, viewEndMs - viewStartMs);
  const box = computeVisibleTimelineBoxPct(clip.startMs, clip.endMs, viewStartMs, viewEndMs, 3);
  const visLeftPct = box?.leftPct;
  const visWidthPct = box?.widthPct;

  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (visLeftPct === undefined || visWidthPct === undefined || !canvas || !peaks || peaks.peaks.length === 0) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const w = Math.max(2, Math.round(rect.width * dpr));
    const h = Math.max(2, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    ctx.clearRect(0, 0, w, h);
    const spd = clip.speed || 1;
    const clipSrcBase = clip.sourceStartMs ?? 0;
    const visTimelineStart = Math.max(clip.startMs, viewStartMs);
    const visTimelineEnd = Math.min(clip.endMs, viewEndMs);
    const srcStart = clipSrcBase + Math.max(0, visTimelineStart - clip.startMs) * spd;
    const srcEnd =
      clip.sourceEndMs !== undefined
        ? Math.min(clip.sourceEndMs, clipSrcBase + Math.max(0, visTimelineEnd - clip.startMs) * spd)
        : peaks.durationMs;
    const srcSpan = Math.max(1, srcEnd - srcStart);
    const bucketsPerMs = peaks.peaks.length / Math.max(1, peaks.durationMs);
    const midY = h * 0.5;

    ctx.beginPath();
    for (let px = 0; px < w; px += 2) {
      const tMs = srcStart + (px / w) * srcSpan;
      const b0 = Math.max(0, Math.floor(tMs * bucketsPerMs));
      const b1 = Math.min(peaks.peaks.length, Math.ceil((tMs + srcSpan / w) * bucketsPerMs) + 1);
      let amp = 0;
      for (let i = b0; i < b1; i++) {
        const v = peaks.peaks[i] ?? 0;
        if (v > amp) amp = v;
      }
      const barH = amp * midY * 0.85 * (clip.muted ? 0.15 : 1);
      ctx.moveTo(px, midY - barH);
      ctx.lineTo(px, midY + barH);
    }
    ctx.strokeStyle = clip.muted ? "rgba(255,255,255,0.22)" : "rgba(224, 231, 255, 0.78)";
    ctx.lineWidth = Math.max(1, dpr * 0.9);
    ctx.stroke();
  }, [
    visLeftPct,
    visWidthPct,
    peaks,
    clip.startMs,
    clip.endMs,
    clip.sourceStartMs,
    clip.sourceEndMs,
    clip.speed,
    clip.muted,
    viewStartMs,
    viewEndMs,
    laneWidthPx,
  ]);

  if (!box) return null;

  const beginTrim = (e: ReactPointerEvent, side: "left" | "right") => {
    if (!onTrimEdge) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const spd = clip.speed || 1;
    const origSourceStart = clip.sourceStartMs ?? clip.startMs;
    const origSourceEnd =
      clip.sourceEndMs ?? Math.round(origSourceStart + (clip.endMs - clip.startMs) * spd);
    const origSourceMs = side === "left" ? origSourceStart : origSourceEnd;
    trimDragRef.current = {
      side,
      startX: e.clientX,
      origSourceMs,
      lastSourceMs: origSourceMs,
    };
  };

  const moveTrim = (e: ReactPointerEvent) => {
    const drag = trimDragRef.current;
    if (!drag || !onTrimEdge) return;
    e.stopPropagation();
    const deltaTimelineMs = Math.round(((e.clientX - drag.startX) / Math.max(120, laneWidthPx)) * span);
    const nextSourceMs = Math.round(drag.origSourceMs + deltaTimelineMs * (clip.speed || 1));
    drag.lastSourceMs = nextSourceMs;
    onTrimEdge(drag.side, nextSourceMs, true);
  };

  const endTrim = (e: ReactPointerEvent) => {
    const drag = trimDragRef.current;
    if (!drag || !onTrimEdge) return;
    e.stopPropagation();
    onTrimEdge(drag.side, drag.lastSourceMs, false);
    trimDragRef.current = null;
  };

  return (
    <div
      onPointerDown={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      className="rs-tl-clip group relative flex h-full cursor-pointer items-center justify-between overflow-hidden px-3 select-none"
      style={{
        position: "absolute",
        left: `${box.leftPct}%`,
        width: `${box.widthPct}%`,
        outline: selected ? "2px solid var(--rs-accent)" : "none",
      }}
    >
      {onTrimEdge && (
        <span
          title="Drag left edge to trim clip start"
          onPointerDown={(e) => beginTrim(e, "left")}
          onPointerMove={moveTrim}
          onPointerUp={endTrim}
          onPointerCancel={endTrim}
          className="absolute top-0 bottom-0 left-0 z-20 flex w-2.5 cursor-ew-resize items-center justify-center hover:bg-white/25"
        >
          <span className="h-4 w-0.5 rounded-full bg-white/80 opacity-0 transition-opacity group-hover:opacity-100" />
        </span>
      )}
      {peaks && clip.showSourceAudio && (
        <canvas
          ref={waveCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
      )}
      <div className="relative z-10 flex items-center gap-1.5">
        <span className="text-[11px] font-semibold">Clip {index + 1}</span>
        {clip.muted && <VolumeX size={11} className="text-rose-300" />}
      </div>
      <div className="relative z-10 flex items-center gap-1.5">
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onCycleSpeed();
          }}
          title="Cycle clip playback speed (1x / 1.25x / 1.5x / 2x)"
          className="inline-flex items-center gap-0.5 rounded bg-black/35 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white/90 hover:bg-black/55"
        >
          <Gauge size={10} />
          <span>{clip.speed}x</span>
        </button>
        <span className="hidden text-[10.5px] font-medium opacity-80 tabular-nums sm:inline">
          {formatTimeLabel(clip.endMs - clip.startMs)}
        </span>
      </div>
      {onTrimEdge && (
        <span
          title="Drag right edge to trim clip end"
          onPointerDown={(e) => beginTrim(e, "right")}
          onPointerMove={moveTrim}
          onPointerUp={endTrim}
          onPointerCancel={endTrim}
          className="absolute top-0 right-0 bottom-0 z-20 flex w-2.5 cursor-ew-resize items-center justify-center hover:bg-white/25"
        >
          <span className="h-4 w-0.5 rounded-full bg-white/80 opacity-0 transition-opacity group-hover:opacity-100" />
        </span>
      )}
    </div>
  );
}
