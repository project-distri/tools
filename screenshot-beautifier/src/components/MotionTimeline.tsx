import { useState } from 'react';
import { Download, Film, Pause, Play, Plus, X } from 'lucide-react';
import type { LoadedAssetEntry } from '../engine/renderer2d';
import type { MotionPresetId } from '../types/studio';
import { exportMotionVideoOrGif } from '../workers/video.worker';
import { useStudioStore } from '../state/store';

interface MotionTimelineProps {
  assets: Map<string, LoadedAssetEntry>;
  codeCanvas: HTMLCanvasElement | null;
  customWallpaper: CanvasImageSource | null;
  onUploadVideoClick: () => void;
  onToast: (headline: string) => void;
}

const MOTION_PRESETS: Array<{ id: MotionPresetId; label: string }> = [
  { id: 'float', label: 'Gentle Float' },
  { id: 'tilt-reveal', label: '3D Tilt Reveal' },
  { id: 'punch-zoom', label: 'Punch Zoom' },
  { id: 'soft-reveal', label: 'Soft Slide' },
  { id: 'scroll-pan', label: 'Scroll Pan' },
  { id: 'none', label: 'Static' },
];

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
        </div>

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
          className="studio-slider max-w-xs"
        />

        <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {(doc.ui.motionProgress * doc.motion.durationSec).toFixed(1)}s / {doc.motion.durationSec}s
        </span>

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

      {errorMsg && (
        <div className="w-full text-[11px]" style={{ color: 'var(--status-danger)' }}>
          {errorMsg}
        </div>
      )}
    </div>
  );
}
