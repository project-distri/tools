/**
 * @module components/TeleprompterOverlay
 *
 * Interactive floating teleprompter strip supporting editable scripts, smooth fractional
 * `requestAnimationFrame` scrolling (`DEFAULT_TELEPROMPTER_SPEED = 0.25` px/frame scaled),
 * playback controls, speed adjustment, and quick-jump rewind/forward.
 */
import { useEffect, useRef, useState } from "react";
import { Edit3, Pause, Play, RotateCcw, StepBack, StepForward, X } from "lucide-react";

export const DEFAULT_TELEPROMPTER_SPEED = 0.35;
const MIN_SPEED = 0.1;
const MAX_SPEED = 2.0;

const DEFAULT_SCRIPT =
  "Hey everyone! Today I'm excited to show you our latest launch update — built 100% locally in the browser with smooth automatic spring zooms, privacy blur masks, and zero watermarks.\n\nLet me walk through the workflow in three quick steps: first, pick any window or full laptop screen; second, hit record with live microphone normalization; and third, drop cinematic zoom punches onto every key interaction right inside the Studio timeline.";

interface TeleprompterOverlayProps {
  open: boolean;
  onClose: () => void;
  autoScrollActive?: boolean;
}

/** Draggable/floating script scroller overlay synced optionally to live recording state. */
export function TeleprompterOverlay({
  open,
  onClose,
  autoScrollActive = false,
}: TeleprompterOverlayProps) {
  const [script, setScript] = useState(DEFAULT_SCRIPT);
  const [editing, setEditing] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(DEFAULT_TELEPROMPTER_SPEED);

  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRemainderRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (autoScrollActive && open && !editing) {
      setPlaying(true);
    }
  }, [autoScrollActive, open, editing]);

  useEffect(() => {
    if (!open || !playing || editing) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      return undefined;
    }

    let lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, Math.max(4, now - lastTime));
      lastTime = now;
      const el = containerRef.current;
      if (el) {
        const deltaPx = speed * (dt / 16.67);
        scrollRemainderRef.current += deltaPx;
        const wholePx = Math.floor(scrollRemainderRef.current);
        if (wholePx >= 1) {
          el.scrollTop += wholePx;
          scrollRemainderRef.current -= wholePx;
        }
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
          setPlaying(false);
          return;
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [open, playing, editing, speed]);

  if (!open) return null;

  const jumpBy = (px: number) => {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTop = Math.max(0, el.scrollTop + px);
    scrollRemainderRef.current = 0;
  };

  const resetTop = () => {
    const el = containerRef.current;
    if (el) el.scrollTop = 0;
    scrollRemainderRef.current = 0;
    setPlaying(false);
  };

  return (
    <div className="absolute top-13 left-1/2 z-20 flex w-[90%] max-w-md -translate-x-1/2 flex-col rounded-xl border border-white/15 bg-zinc-950/90 text-white shadow-2xl backdrop-blur-md">
      {/* Header Controls */}
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5">
        <span className="text-[10.5px] font-semibold tracking-wider text-indigo-300 uppercase">
          Teleprompter
        </span>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => jumpBy(-48)}
            title="Rewind slightly"
            className="rounded p-1 text-white/75 hover:bg-white/10 hover:text-white"
          >
            <StepBack size={12} />
          </button>
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            title={playing ? "Pause scroll" : "Auto-scroll script"}
            className="inline-flex items-center gap-1 rounded bg-indigo-500/25 px-2 py-0.5 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/40"
          >
            {playing ? <Pause size={11} /> : <Play size={11} />}
            <span>{playing ? "Pause" : "Scroll"}</span>
          </button>
          <button
            type="button"
            onClick={() => jumpBy(48)}
            title="Skip forward"
            className="rounded p-1 text-white/75 hover:bg-white/10 hover:text-white"
          >
            <StepForward size={12} />
          </button>
          <button
            type="button"
            onClick={() =>
              setSpeed((s) =>
                Number(Math.min(MAX_SPEED, Math.max(MIN_SPEED, s >= 1.2 ? 0.25 : s + 0.2)).toFixed(2))
              )
            }
            title="Cycle scroll speed"
            className="rounded px-1.5 py-0.5 text-[10.5px] text-white/75 tabular-nums hover:bg-white/10"
          >
            {speed.toFixed(1)}x
          </button>
          <button
            type="button"
            onClick={resetTop}
            title="Reset to top"
            className="rounded p-1 text-white/75 hover:bg-white/10 hover:text-white"
          >
            <RotateCcw size={11.5} />
          </button>
          <button
            type="button"
            onClick={() => setEditing((e) => !e)}
            title={editing ? "Done editing" : "Edit script"}
            className={`rounded p-1 hover:bg-white/10 ${editing ? "text-indigo-300" : "text-white/75"}`}
          >
            <Edit3 size={11.5} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close teleprompter"
            className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {/* Script Area */}
      {editing ? (
        <textarea
          value={script}
          onChange={(e) => setScript(e.target.value)}
          rows={4}
          aria-label="Teleprompter script text"
          className="w-full resize-none bg-transparent px-3.5 py-2.5 text-xs leading-relaxed text-white outline-none"
        />
      ) : (
        <div
          ref={containerRef}
          className="max-h-24 overflow-y-auto px-3.5 py-2.5 text-center text-xs leading-relaxed whitespace-pre-wrap text-white/90"
        >
          {script}
        </div>
      )}
    </div>
  );
}
