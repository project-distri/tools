/**
 * @module components/CountdownOverlay
 *
 * Pre-roll recording countdown overlay (`0s`, `3s`, or `5s`). Unmounts `COUNTDOWN_REMOVE_LEAD_MS`
 * (`140 ms`) and fades over `COUNTDOWN_FADE_MS` (`220 ms`) prior to recording frame `0` so the
 * countdown backdrop never bleeds into the first captured video frame when recording an entire
 * laptop display.
 */
import { useEffect, useState } from "react";
import { X } from "lucide-react";

export const COUNTDOWN_FADE_MS = 220;
export const COUNTDOWN_REMOVE_LEAD_MS = 140;

/** Fade and unmount millisecond offsets governing pre-roll countdown dismissal. */
export interface CountdownSchedule {
  totalDurationMs: number;
  fadeStartMs: number;
  unmountMs: number;
}

/** Computes exact fade/unmount lead timing so frame `0` captures clean UI. */
export function computeCountdownSchedule(delaySeconds: number): CountdownSchedule {
  const totalDurationMs = Math.max(0, Math.round(delaySeconds * 1000));
  if (totalDurationMs === 0) {
    return { totalDurationMs: 0, fadeStartMs: 0, unmountMs: 0 };
  }
  const unmountMs = Math.max(0, totalDurationMs - COUNTDOWN_REMOVE_LEAD_MS);
  const fadeStartMs = Math.max(0, unmountMs - COUNTDOWN_FADE_MS);
  return { totalDurationMs, fadeStartMs, unmountMs };
}

interface CountdownOverlayProps {
  delaySeconds: number;
  visible: boolean;
  onCancel: () => void;
}

/** Full-screen cancellable pre-roll timer overlay that disappears cleanly before capture frame 0. */
export function CountdownOverlay({ delaySeconds, visible, onCancel }: CountdownOverlayProps) {
  const [remaining, setRemaining] = useState(delaySeconds);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (!visible || delaySeconds <= 0) return undefined;
    const startMs = Date.now();
    const schedule = computeCountdownSchedule(delaySeconds);
    setRemaining(delaySeconds);
    setFading(false);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - startMs;
      const secsLeft = Math.max(1, Math.ceil((schedule.totalDurationMs - elapsed) / 1000));
      setRemaining(secsLeft);
      if (elapsed >= schedule.fadeStartMs) {
        setFading(true);
      }
    }, 60);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearInterval(interval);
    };
  }, [visible, delaySeconds, onCancel]);

  if (!visible || delaySeconds <= 0) return null;

  return (
    <div
      role="dialog"
      aria-label="Recording countdown"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/65 backdrop-blur-sm"
      style={{
        opacity: fading ? 0 : 1,
        transition: `opacity ${COUNTDOWN_FADE_MS}ms ease`,
        pointerEvents: fading ? "none" : "auto",
      }}
    >
      <div className="flex h-32 w-32 items-center justify-center rounded-full border-4 border-indigo-400/70 bg-zinc-950/90 text-6xl font-extrabold text-white shadow-2xl tabular-nums">
        {remaining}
      </div>
      <p className="mt-4 text-xs font-medium text-white/80">
        Capture starts automatically • Press Esc to cancel
      </p>
      <button
        type="button"
        onClick={onCancel}
        className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
      >
        <X size={13} />
        <span>Cancel Take</span>
      </button>
    </div>
  );
}
