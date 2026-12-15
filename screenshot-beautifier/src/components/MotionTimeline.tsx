/**
 * @module MotionTimeline
 * Timeline transport, motion preset switcher, zoom-keyframe editor, and video/GIF exporter.
 *
 * Role in app pipeline:
 * - Mounted below `TopActionBar` whenever `doc.mode === 'motion'`.
 * - Edits `doc.motion` (`preset`, `durationSec`, `fps`, `zoomEvents`) and `doc.ui` playback
 *   controls (`motionPlaying`, `motionProgress` normalized in `0..1`).
 * - Shares `computeMotionFrameTransform` (consumed live in `StageCanvas` at `requestAnimationFrame`
 *   cadence) with `exportMotionVideoOrGif` in `workers/video.worker.ts` so preview and final
 *   MP4 (H.264), WebM (VP9), or quantized Animated GIF output match frame-for-frame.
 *
 * Critical Invariants & Gotchas:
 * - Dragging the timeline playhead pauses live `rAF` playback (`motionPlaying: false`) so the
 *   preview stays locked at the scrubbed normalized `motionProgress` (`0..1`).
 * - Zoom keyframes are stored in seconds (`timeSec`) with a fixed `1.4s` sine-eased pulse,
 *   clamped at insertion to `durationSec - 0.5` so late keyframes remain visibly active before
 *   loop wraparound.
 */
import { useState } from 'react';
import { Download, Film, Pause, Play, Plus, Sparkles, X } from 'lucide-react';
import type { LoadedAssetEntry } from '../engine/renderer2d';
import type { MotionEasingId, MotionLoopMode, MotionPresetId } from '../types/studio';
import { exportMotionVideoOrGif } from '../workers/video.worker';
import { useStudioStore } from '../state/store';

/** Props for {@link MotionTimeline}. */
interface MotionTimelineProps {
  /** Decoded image/video asset map passed directly to the deterministic frame encoder. */
  assets: Map<string, LoadedAssetEntry>;
  /** Optional rasterized Shiki code canvas if animating a code scene. */
  codeCanvas: HTMLCanvasElement | null;
  /** Optional decoded custom wallpaper canvas for `'wallpaper'` backdrop rendering. */
  customWallpaper: CanvasImageSource | null;
  /** Opens the hidden `<input type="file" accept="video/*">` in `App.tsx`. */
  onUploadVideoClick: () => void;
  /** Surfaces Peak-End toast feedback upon successful MP4/WebM/GIF download. */
  onToast: (headline: string) => void;
}

/** Curated motion preset curves paired with UI button labels. */
const MOTION_PRESETS: Array<{ id: MotionPresetId; label: string }> = [
  { id: 'float', label: 'Gentle Float' },
  { id: 'tilt-reveal', label: '3D Tilt Reveal' },
  { id: 'focus', label: 'Focus Push' },
  { id: 'hero-orbit', label: 'Hero Orbit' },
  { id: 'punch-zoom', label: 'Punch Zoom' },
  { id: 'soft-reveal', label: 'Soft Slide' },
  { id: 'scroll-pan', label: 'Scroll Pan' },
  { id: 'none', label: 'Static' },
];

/**
 * Motion Studio control strip and timeline scrubber for animated exports.
 */
export function MotionTimeline({
  assets,
  codeCanvas,
  customWallpaper,
  onUploadVideoClick,
  onToast,
}: MotionTimelineProps) {
  const doc = useStudioStore((s) => s);
  const updateDoc = useStudioStore((s) => s.updateDoc);
  const setUi = useStudioStore((s) => s.setUi);

  const [renderPct, setRenderPct] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  /**
   * Renders every frame deterministically into an MP4, WebM, or GIF Blob and triggers download.
   *
   * @param fmt - Target container/codec format (`'mp4'`, `'webm'`, or `'gif'`).
   */
  const startExport = async (fmt: 'mp4' | 'webm' | 'gif') => {
    setErrorMsg(null);
    setRenderPct(0);
    try {
      const blob = await exportMotionVideoOrGif(
        doc,
        assets,
        fmt,
        (pct) => setRenderPct(pct),
        codeCanvas,
        customWallpaper
      );
      const filename = `distridash-motion-${Date.now()}.${fmt}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      // Defer object URL revocation briefly so the browser download stream captures the Blob cleanly.
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onToast(`Exported ${filename}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Motion export failed');
    } finally {
      setRenderPct(null);
    }
  };

  return (
    <div
      className="flex flex-col gap-1.5 border-b px-3 py-2 text-xs"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderColor: 'var(--border-hairline)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Row 1: Motion curve presets, duration/FPS selectors, video clip import, and direct export buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Film className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
          {MOTION_PRESETS.map((p) => {
            const active = doc.motion.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() =>
                  updateDoc((d) => {
                    d.motion.preset = p.id;
                  })
                }
                className="studio-focus h-7 rounded-md px-2 text-[11px] font-medium"
                style={{
                  backgroundColor: active ? 'var(--accent-primary)' : 'var(--surface-raised)',
                  border: '1px solid var(--border-hairline)',
                  color: active ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                }}
              >
                {p.label}
              </button>
            );
          })}

          <label className="flex items-center gap-1 pl-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <span>Dur</span>
            <select
              value={doc.motion.durationSec}
              onChange={(e) =>
                updateDoc((d) => {
                  d.motion.durationSec = Number(e.target.value);
                })
              }
              className="h-7 rounded px-1 font-mono text-[11px]"
              style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--text-primary)' }}
            >
              {[2, 3, 4, 6, 8, 10].map((s) => (
                <option key={s} value={s}>
                  {s}s
                </option>
              ))}
            </select>
          </label>

          <select
            value={doc.motion.fps}
            onChange={(e) =>
              updateDoc((d) => {
                d.motion.fps = Number(e.target.value);
              })
            }
            aria-label="Frames per second"
            className="h-7 rounded px-1.5 font-mono text-[11px]"
            style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--text-primary)' }}
          >
            <option value={30}>30 fps</option>
            <option value={60}>60 fps</option>
          </select>

          <select
            value={doc.motion.loopMode ?? 'loop'}
            onChange={(e) =>
              updateDoc((d) => {
                d.motion.loopMode = e.target.value as MotionLoopMode;
              })
            }
            aria-label="Animation loop mode"
            className="h-7 rounded px-1.5 text-[11px]"
            style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--text-primary)' }}
          >
            <option value="loop">Loop</option>
            <option value="boomerang">Boomerang</option>
            <option value="once">Play Once</option>
          </select>

          <select
            value={doc.motion.easing ?? 'smooth'}
            onChange={(e) =>
              updateDoc((d) => {
                d.motion.easing = e.target.value as MotionEasingId;
              })
            }
            aria-label="Motion easing curve"
            className="h-7 rounded px-1.5 text-[11px]"
            style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--text-primary)' }}
          >
            <option value="smooth">Smooth</option>
            <option value="snappy">Snappy</option>
            <option value="gentle">Gentle</option>
            <option value="bounce">Bounce</option>
          </select>

          <label className="inline-flex items-center gap-1 rounded px-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={Boolean(doc.motion.revealAnnotations)}
              onChange={(e) =>
                updateDoc((d) => {
                  d.motion.revealAnnotations = e.target.checked;
                })
              }
            />
            <span>Draw-On Notes</span>
          </label>

          <button
            type="button"
            onClick={onUploadVideoClick}
            className="studio-focus h-7 rounded-md px-2 text-[11px]"
            style={{
              backgroundColor: 'var(--surface-raised)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            Import Video Clip
          </button>

          <button
            type="button"
            onClick={() => {
              updateDoc((d) => {
                d.motion.preset = 'tilt-reveal';
                d.motion.durationSec = 4;
                d.motion.zoomEvents = [
                  { id: `zoom-${Date.now()}-a`, timeSec: 0.7, durationSec: 1.4, x: 0.38, y: 0.42, scale: 1.45 },
                  { id: `zoom-${Date.now()}-b`, timeSec: 2.3, durationSec: 1.4, x: 0.68, y: 0.62, scale: 1.5 },
                ];
              });
              setUi({ motionPlaying: true, motionProgress: 0 });
            }}
            title="Apply curved 3D reveal + dual focus zoom pulses"
            className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--surface-raised)',
              border: '1px solid var(--border-strong)',
              color: 'var(--accent-primary)',
            }}
          >
            <Sparkles className="h-3 w-3" />
            <span>Launch Choreography</span>
          </button>
        </div>

        {/* Encoding progress percentage or format download actions */}
        <div className="flex items-center gap-1.5">
          {renderPct !== null ? (
            <span className="font-mono text-[11px]" style={{ color: 'var(--accent-primary)' }}>
              Encoding {renderPct}%...
            </span>
          ) : (
            (['mp4', 'webm', 'gif'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => void startExport(fmt)}
                className="studio-focus inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold uppercase"
                style={{
                  backgroundColor: fmt === 'mp4' ? 'var(--accent-primary)' : 'var(--surface-raised)',
                  border: '1px solid var(--border-strong)',
                  color: fmt === 'mp4' ? 'var(--accent-foreground)' : 'var(--text-primary)',
                }}
              >
                <Download className="h-3 w-3" />
                <span>{fmt}</span>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Interactive Timeline Playhead Scrubber & Keyframe Chips */}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => setUi({ motionPlaying: !doc.ui.motionPlaying })}
          aria-label={doc.ui.motionPlaying ? 'Pause animation' : 'Play animation'}
          className="inline-flex h-6 w-6 items-center justify-center rounded-md"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          {doc.ui.motionPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
        </button>

        {/* Scrubbing manually pauses rAF playback and sets normalized playhead position (0..1) + renders clickable keyframe pins. */}
        <div className="relative flex min-w-[180px] flex-1 max-w-xs items-center">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={doc.ui.motionProgress}
            aria-label="Motion timeline playhead"
            onChange={(e) => {
              setUi({
                motionPlaying: false,
                motionProgress: Number(e.target.value),
              });
            }}
            className="studio-slider w-full"
          />
          {doc.motion.zoomEvents.map((ev, i) => {
            const pct = Math.max(2, Math.min(98, (ev.timeSec / Math.max(0.5, doc.motion.durationSec)) * 100));
            return (
              <button
                key={ev.id}
                type="button"
                title={`Jump to Zoom #${i + 1} (${ev.timeSec.toFixed(1)}s)`}
                onClick={() =>
                  setUi({
                    motionPlaying: false,
                    motionProgress: Math.min(1, ev.timeSec / Math.max(0.5, doc.motion.durationSec)),
                  })
                }
                className="absolute -top-1.5 h-2.5 w-2.5 -translate-x-1/2 rounded-full border border-white shadow"
                style={{
                  left: `${pct}%`,
                  backgroundColor: 'var(--accent-primary)',
                }}
              />
            );
          })}
        </div>

        <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {(doc.ui.motionProgress * doc.motion.durationSec).toFixed(1)}s / {doc.motion.durationSec}s
        </span>

        {/* Insert a 1.4s 1.45x zoom keyframe at playhead, reserving 0.5s minimum before clip end. */}
        <button
          type="button"
          onClick={() =>
            updateDoc((d) => {
              const t = Number(
                Math.min(d.motion.durationSec - 0.5, doc.ui.motionProgress * d.motion.durationSec).toFixed(1)
              );
              d.motion.zoomEvents.push({
                id: `zoom-${Date.now().toString(36)}`,
                timeSec: t,
                durationSec: 1.4,
                x: 0.5,
                y: 0.5,
                scale: 1.45,
              });
            })
          }
          className="studio-focus inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--accent-primary)',
          }}
        >
          <Plus className="h-3 w-3" />
          <span>+ Zoom Keyframe</span>
        </button>

        {/* Removable chips for active zoom keyframes */}
        {doc.motion.zoomEvents.map((ev, i) => (
          <span
            key={ev.id}
            className="inline-flex h-6 items-center gap-1 rounded px-2 font-mono text-[10px]"
            style={{
              backgroundColor: 'var(--surface-canvas)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            Zoom #{i + 1} @{ev.timeSec.toFixed(1)}s ({ev.scale}×)
            <button
              type="button"
              onClick={() =>
                updateDoc((d) => {
                  d.motion.zoomEvents = d.motion.zoomEvents.filter((z) => z.id !== ev.id);
                })
              }
              aria-label={`Remove zoom keyframe ${i + 1}`}
              style={{ color: 'var(--status-danger)' }}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>

      {/* Inline error banner when WebCodecs / encoding fails */}
      {errorMsg && (
        <div className="w-full text-[11px]" style={{ color: 'var(--status-danger)' }}>
          {errorMsg}
        </div>
      )}
    </div>
  );
}
