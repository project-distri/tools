/**
 * @file Stage Motion & Video Recording Timeline Scrubber (`Timeline.tsx`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Floating pill playback bar positioned at the bottom of `StageShell` whenever `motion`
 *   mode or an imported screen recording clip is active. Provides play/pause toggling,
 *   pointer-captured frame scrubbing, `MM:SS` timestamp readout, and audio mute control.
 *
 * Architectural Pipeline Position:
 *   Reads active clip metadata and total timeline length via `sceneClip`,
 *   `timelineDuration`, and `formatClipTime` (`engine/video/clip`), and dispatches
 *   `onSeek` / `onTogglePlay` events upward to `StageShell` and `muted` state updates
 *   directly into `useStudioStore`.
 *
 * Invariants:
 *   - `onPointerDown` stops propagation on the root container so scrubbing the timeline
 *     never clears Stage annotation selection or starts Stage panning.
 *   - Scrub positions quantize to a `30fps` grid (`Math.round(ratio * totalDur * 30) / 30`).
 *
 * Primary Exports:
 *   - `StageTimeline`: Bottom-of-stage transport and scrubber widget.
 */
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useRef } from "react";
import {
  formatClipTime,
  sceneClip,
  timelineDuration,
} from "../../engine/video/clip";
import { useStudioStore } from "../../state/store";

/**
 * Floating timeline playback and scrub bar rendered inside `StageShell`.
 *
 * @param props.currentTime - Current playhead offset in seconds.
 * @param props.onSeek - Callback invoked with the quantized target timestamp (seconds).
 * @param props.onTogglePlay - Callback invoked to toggle animation/video playback.
 */
export function StageTimeline({
  currentTime,
  onSeek,
  onTogglePlay,
}: {
  currentTime: number;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
}) {
  const scene = useStudioStore((s) => s.scene);
  const motionPlaying = useStudioStore((s) => s.motionPlaying);
  const setSceneField = useStudioStore((s) => s.setSceneField);
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const clip = sceneClip(scene);
  const totalDur = timelineDuration(scene);
  const pct = Math.max(0, Math.min(1, currentTime / Math.max(0.01, totalDur)));

  /** Converts a pointer X coordinate along the scrubber track into a 30fps-quantized seek time. */
  const seekFromClientX = (clientX: number) => {
    const r = trackRef.current?.getBoundingClientRect();
    if (!r) return;
    const ratio = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
    onSeek(Math.round(ratio * totalDur * 30) / 30);
  };

  return (
    <div
      className="pointer-events-auto flex items-center gap-2.5 rounded-2xl border px-3 py-1.5 shadow-lg backdrop-blur-md"
      style={{
        background: "color-mix(in srgb, var(--sc-surface) 92%, transparent)",
        borderColor: "var(--sc-line-strong)",
      }}
      data-testid="stage-timeline"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={onTogglePlay}
        className="w-7 h-7 rounded-full grid place-items-center text-white shrink-0 transition-transform active:scale-95"
        style={{ background: "var(--sc-accent)" }}
        aria-label={motionPlaying ? "Pause timeline" : "Play timeline"}
      >
        {motionPlaying ? <Pause size={13} /> : <Play size={13} />}
      </button>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Timeline playhead"
        aria-valuemin={0}
        aria-valuemax={totalDur}
        aria-valuenow={Math.round(currentTime * 100) / 100}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingRef.current = true;
          seekFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) seekFromClientX(e.clientX);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        className="relative w-44 sm:w-64 h-4 flex items-center cursor-pointer select-none"
      >
        <div
          className="w-full h-1.5 rounded-full overflow-hidden"
          style={{ background: "var(--sc-well)" }}
        >
          <div
            className="h-full rounded-full"
            style={{ width: `${pct * 100}%`, background: "var(--sc-accent)" }}
          />
        </div>
        <span
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 shadow-sm"
          style={{
            left: `${pct * 100}%`,
            background: "#ffffff",
            borderColor: "var(--sc-accent)",
          }}
        />
      </div>

      <span className="mono text-[11px] font-medium shrink-0" style={{ color: "var(--sc-ink-2)" }}>
        {formatClipTime(currentTime)} / {formatClipTime(totalDur)}
      </span>

      {clip?.audio && (
        <button
          type="button"
          onClick={() => setSceneField(["content", "clip", "muted"], !clip.muted)}
          className="icon-btn sm"
          title={clip.muted ? "Unmute audio" : "Mute audio"}
          aria-label={clip.muted ? "Unmute audio" : "Mute audio"}
        >
          {clip.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
        </button>
      )}
    </div>
  );
}
