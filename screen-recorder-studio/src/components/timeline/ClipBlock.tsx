/**
 * @module components/timeline/ClipBlock
 *
 * Contiguous `ClipRegion` block with inline high-DPI `99.5th`-percentile waveform rendering,
 * clip speed badge, selection highlight, and ripple-delete / speed-cycle controls.
 */
import { useEffect, useRef } from "react";
import { Gauge, VolumeX } from "lucide-react";
import type { AudioPeaksData } from "../../audio/waveformExtractor";
import type { ClipRegion } from "../../schema/project";
import { formatTimeLabel } from "./PlayheadRuler";

interface ClipBlockProps {
  clip: ClipRegion;
  index: number;
  selected: boolean;
  peaks: AudioPeaksData | null;
  viewStartMs: number;
  viewEndMs: number;
  onSelect: () => void;
  onCycleSpeed: () => void;
}

export function ClipBlock({
  clip,
  index,
  selected,
  peaks,
  viewStartMs,
  viewEndMs,
  onSelect,
  onCycleSpeed,
}: ClipBlockProps) {
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);

  const span = Math.max(100, viewEndMs - viewStartMs);
  const leftPct = ((clip.startMs - viewStartMs) / span) * 100;
  const widthPct = ((clip.endMs - clip.startMs) / span) * 100;

  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas || !peaks || peaks.peaks.length === 0) return;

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
    const srcStart = clip.sourceStartMs ?? 0;
    const srcEnd = clip.sourceEndMs ?? peaks.durationMs;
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
    ctx.strokeStyle = clip.muted ? "rgba(255,255,255,0.22)" : "rgba(165, 180, 252, 0.72)";
    ctx.lineWidth = Math.max(1, dpr * 0.9);
    ctx.stroke();
  }, [peaks, clip.sourceStartMs, clip.sourceEndMs, clip.muted, viewStartMs, viewEndMs, widthPct]);

  if (leftPct + widthPct < 0 || leftPct > 100) return null;

  return (
    <div
      onPointerDown={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      className="rs-tl-clip relative flex h-full cursor-pointer items-center justify-between overflow-hidden px-2.5 select-none"
      style={{
        position: "absolute",
        left: `${Math.max(0, leftPct)}%`,
        width: `${Math.max(3, Math.min(100 - Math.max(0, leftPct), widthPct))}%`,
        outline: selected ? "2px solid var(--rs-accent)" : "none",
      }}
    >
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
    </div>
  );
}
