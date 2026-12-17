/**
 * @module components/timeline/TimelinePanel
 *
 * Expandable multi-track NLE timeline hosting adaptive time-axis ruler, continuous scrubbing,
 * zoom-range scaling centered on playhead, draggable/resizable Zoom & Mask pills (`clampSpan`),
 * contiguous Clip blocks with `99.5th`-percentile waveform rendering, and Webcam/Audio/Caption
 * track indicators.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, ChevronUp, FileText, ZoomIn, ZoomOut } from "lucide-react";
import {
  waveformExtractor,
  type AudioPeaksData,
} from "../../audio/waveformExtractor";
import type {
  AudioRegion,
  CaptionCue,
  ClipRegion,
  MaskRegion,
  StudioMediaAsset,
  ZoomRegion,
} from "../../schema/project";
import { resolveProjectMediaBlob } from "../../storage/projectPersistence";
import { ClipBlock } from "./ClipBlock";
import { MaskBlock } from "./MaskBlock";
import { formatTimeLabel, PlayheadRuler } from "./PlayheadRuler";
import { TrackLane } from "./TrackLane";
import { ZoomBlock } from "./ZoomBlock";

interface TimelinePanelProps {
  totalDurationMs: number;
  playheadMs: number;
  onSeekPlayhead: (ms: number) => void;
  timelineExpanded: boolean;
  onToggleExpanded: () => void;
  timelineZoomLevel: number; // 10..100 (10 = full overview, 100 = tight zoom)
  onChangeTimelineZoom?: (nextZoom: number) => void;
  clips: readonly ClipRegion[];
  zooms: readonly ZoomRegion[];
  masks: readonly MaskRegion[];
  audioRegions: readonly AudioRegion[];
  captionCues: readonly CaptionCue[];
  assets: readonly StudioMediaAsset[];
  selectedClipId: string | null;
  selectedZoomId: string | null;
  selectedMaskId: string | null;
  notesCount: number;
  notesOpen: boolean;
  onToggleNotes: () => void;
  onSelectClip: (id: string) => void;
  onSelectZoom: (id: string) => void;
  onSelectMask: (id: string) => void;
  onUpdateZoomSpan: (id: string, startMs: number, endMs: number, coalesce: boolean) => void;
  onUpdateMaskSpan: (id: string, startMs: number, endMs: number, coalesce: boolean) => void;
  onCycleClipSpeed: (id: string) => void;
}

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];

/** Cycles clip playback speed through curated presets (`1x -> 1.25x -> 1.5x -> 2x -> 0.75x`). */
export function nextClipSpeed(current: number): number {
  const idx = SPEEDS.findIndex((s) => Math.abs(s - current) < 0.05);
  return SPEEDS[(idx + 1) % SPEEDS.length] ?? 1;
}

/** Expandable NLE timeline container managing playhead seeking, track strips, zoom level, and audio peaks. */
export function TimelinePanel({
  totalDurationMs,
  playheadMs,
  onSeekPlayhead,
  timelineExpanded,
  onToggleExpanded,
  timelineZoomLevel,
  onChangeTimelineZoom,
  clips,
  zooms,
  masks,
  audioRegions,
  captionCues,
  assets,
  selectedClipId,
  selectedZoomId,
  selectedMaskId,
  notesCount,
  notesOpen,
  onToggleNotes,
  onSelectClip,
  onSelectZoom,
  onSelectMask,
  onUpdateZoomSpan,
  onUpdateMaskSpan,
  onCycleClipSpeed,
}: TimelinePanelProps) {
  const tracksContainerRef = useRef<HTMLDivElement>(null);
  const [laneWidthPx, setLaneWidthPx] = useState(800);
  const [peaksByAsset, setPeaksByAsset] = useState<Record<string, AudioPeaksData | null>>({});

  useEffect(() => {
    const el = tracksContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 80) setLaneWidthPx(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Lazily extract 99.5th-percentile waveform peaks off-thread per screen/mixed asset
  useEffect(() => {
    let cancelled = false;
    for (const asset of assets) {
      if (asset.kind !== "screen" && asset.kind !== "mixed" && asset.kind !== "audio") {
        continue;
      }
      if (peaksByAsset[asset.id] !== undefined) continue;
      void resolveProjectMediaBlob(asset).then(async (blob) => {
        if (cancelled || !blob) return;
        const peaks = await waveformExtractor.extractFromBlob(asset.id, blob);
        if (!cancelled) {
          setPeaksByAsset((prev) => ({ ...prev, [asset.id]: peaks }));
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [assets, peaksByAsset]);

  // Compute visible timeline window centered cleanly around playhead as zoom level increases
  const { viewStartMs, viewEndMs } = useMemo(() => {
    const zoomNorm = Math.max(0, Math.min(1, (timelineZoomLevel - 10) / 90));
    const minWindowMs = Math.min(totalDurationMs, 2500);
    const visibleSpan =
      totalDurationMs - zoomNorm * Math.max(0, totalDurationMs - minWindowMs);
    if (visibleSpan >= totalDurationMs - 1) {
      return { viewStartMs: 0, viewEndMs: Math.max(1000, totalDurationMs) };
    }
    const start = Math.max(
      0,
      Math.min(totalDurationMs - visibleSpan, playheadMs - visibleSpan * 0.5)
    );
    return { viewStartMs: start, viewEndMs: start + visibleSpan };
  }, [totalDurationMs, playheadMs, timelineZoomLevel]);

  const span = Math.max(100, viewEndMs - viewStartMs);
  const playheadPct = Math.max(0, Math.min(100, ((playheadMs - viewStartMs) / span) * 100));

  const seekFromPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = tracksContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeekPlayhead(Math.round(viewStartMs + frac * span));
  };

  const handleScrubStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    seekFromPointer(e);
  };

  const handleScrubMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1) return;
    seekFromPointer(e);
  };

  const webcamAsset = assets.find((a) => a.kind === "webcam");

  return (
    <div
      className="relative shrink-0 px-3 pb-3 pt-2.5"
      style={{ height: timelineExpanded ? "40%" : "220px" }}
    >
      <button
        type="button"
        onClick={onToggleExpanded}
        aria-expanded={timelineExpanded}
        title={timelineExpanded ? "Collapse Timeline" : "Expand Timeline"}
        className="rs-btn-ghost absolute top-0 left-1/2 z-20 h-5 w-10 -translate-x-1/2 rounded-md p-0"
      >
        {timelineExpanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
      </button>

      <div className="rs-panel rs-squircle flex h-full flex-col justify-between overflow-hidden rounded-[18px] px-3.5 py-2.5">
        {/* Scrollable & Scrubbable Multi-Track Viewport */}
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
          <div className="flex items-stretch gap-2">
            <div className="w-16 shrink-0" />
            <div
              ref={tracksContainerRef}
              onPointerMove={handleScrubMove}
              className="relative flex-1"
            >
              {/* Playhead vertical needle aligned across ruler & all tracks */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 z-20 flex flex-col items-center"
                style={{ left: `${playheadPct}%` }}
              >
                <div className="rs-playhead-head" />
                <div className="rs-playhead-line flex-1" />
              </div>

              <PlayheadRuler
                viewStartMs={viewStartMs}
                viewEndMs={viewEndMs}
                totalDurationMs={totalDurationMs}
                onScrubStart={handleScrubStart}
              />
            </div>
          </div>

          {/* Lane 1: Zooms & Privacy Masks */}
          <TrackLane
            label="Zooms"
            heightPx={34}
            isEmpty={zooms.length === 0}
            emptyHint="Press 1–4 or click + Zoom to punch in"
          >
            {zooms.map((z) => (
              <ZoomBlock
                key={z.id}
                region={z}
                allZooms={zooms}
                selected={selectedZoomId === z.id}
                viewStartMs={viewStartMs}
                viewEndMs={viewEndMs}
                totalDurationMs={totalDurationMs}
                laneWidthPx={laneWidthPx}
                onSelect={() => onSelectZoom(z.id)}
                onResizeOrMove={(patch, coalesce) =>
                  onUpdateZoomSpan(z.id, patch.startMs, patch.endMs, coalesce)
                }
              />
            ))}
          </TrackLane>

          <TrackLane
            label="Masks"
            heightPx={32}
            isEmpty={masks.length === 0}
            emptyHint="Add Blur / Pixelate / Spotlight privacy masks"
          >
            {masks.map((m) => (
              <MaskBlock
                key={m.id}
                region={m}
                selected={selectedMaskId === m.id}
                viewStartMs={viewStartMs}
                viewEndMs={viewEndMs}
                totalDurationMs={totalDurationMs}
                laneWidthPx={laneWidthPx}
                onSelect={() => onSelectMask(m.id)}
                onResizeOrMove={(patch, coalesce) =>
                  onUpdateMaskSpan(m.id, patch.startMs, patch.endMs, coalesce)
                }
              />
            ))}
          </TrackLane>

          {/* Lane 2: Contiguous Screen Clips + Waveforms */}
          <TrackLane
            label="Screen"
            heightPx={46}
            isEmpty={clips.length === 0}
            emptyHint="No clip imported yet (click + Add Clip or record a take)"
          >
            {clips.map((c, idx) => (
              <ClipBlock
                key={c.id}
                clip={c}
                index={idx}
                selected={selectedClipId === c.id}
                peaks={peaksByAsset[c.assetId] ?? null}
                viewStartMs={viewStartMs}
                viewEndMs={viewEndMs}
                onSelect={() => onSelectClip(c.id)}
                onCycleSpeed={() => onCycleClipSpeed(c.id)}
              />
            ))}
          </TrackLane>

          {/* Optional Extra Multi-Track Strips shown smoothly when expanded or populated */}
          {(timelineExpanded || webcamAsset) && (
            <TrackLane
              label="Webcam"
              heightPx={26}
              isEmpty={!webcamAsset}
              emptyHint="Separate camera track attaches automatically in Studio capture"
            >
              {webcamAsset && (
                <div className="flex h-full items-center justify-between px-3 text-[10.5px] font-medium text-indigo-300">
                  <span>{webcamAsset.name}</span>
                  <span className="opacity-75 tabular-nums">
                    {formatTimeLabel(webcamAsset.durationMs)}
                  </span>
                </div>
              )}
            </TrackLane>
          )}

          {(timelineExpanded || audioRegions.length > 0 || captionCues.length > 0) && (
            <TrackLane
              label="Audio/CC"
              heightPx={26}
              isEmpty={audioRegions.length === 0 && captionCues.length === 0}
              emptyHint="Voice cleanup, Pocket TTS & Auto-Captions tracks appear here (Step 8)"
            >
              <div className="flex h-full items-center gap-3 px-3 text-[10.5px]">
                {audioRegions.length > 0 && (
                  <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                    {audioRegions.length} Audio Track(s)
                  </span>
                )}
                {captionCues.length > 0 && (
                  <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-indigo-300">
                    {captionCues.length} Caption Cue(s)
                  </span>
                )}
              </div>
            </TrackLane>
          )}
        </div>

        {/* Bottom Status Bar: Shortcuts Hint + Notes Drawer Toggle + DistriDash Link */}
        <div
          className="mt-1.5 flex shrink-0 items-center justify-between gap-2 border-t pt-1.5 text-[10.5px]"
          style={{ borderColor: "var(--rs-border-soft)", color: "var(--rs-ink-3)" }}
        >
          <div className="flex items-center gap-2.5 truncate">
            <span className="hidden xl:inline">
              Space Play • S Split • Del Ripple Delete • 1–4 Quick Zoom
            </span>
            <button
              type="button"
              onClick={onToggleNotes}
              className="rs-btn-ghost h-6 gap-1 rounded-md px-2 py-0 text-[10.5px]"
              style={{
                color: notesOpen ? "var(--rs-accent-text)" : "var(--rs-ink-2)",
                background: notesOpen ? "var(--rs-accent-soft)" : undefined,
                borderColor: notesOpen ? "var(--rs-accent)" : undefined,
              }}
            >
              <FileText size={11.5} />
              <span>Notes ({notesCount})</span>
            </button>

            {onChangeTimelineZoom && (
              <div
                className="rs-well hidden h-6 items-center gap-1 rounded-lg px-1.5 sm:inline-flex"
                title="Timeline horizontal zoom"
              >
                <button
                  type="button"
                  onClick={() => onChangeTimelineZoom(Math.max(10, timelineZoomLevel - 15))}
                  aria-label="Zoom out timeline"
                  className="rs-icon-btn h-5 w-5"
                  style={{ color: "var(--rs-ink-2)" }}
                >
                  <ZoomOut size={11} />
                </button>
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Timeline horizontal zoom"
                  aria-valuemin={10}
                  aria-valuemax={100}
                  aria-valuenow={timelineZoomLevel}
                  className="rs-slider w-20"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const rect = e.currentTarget.getBoundingClientRect();
                    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                    onChangeTimelineZoom(Math.round(10 + frac * 90));
                  }}
                  onPointerMove={(e) => {
                    if ((e.buttons & 1) === 0) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                    onChangeTimelineZoom(Math.round(10 + frac * 90));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                      e.preventDefault();
                      onChangeTimelineZoom(Math.max(10, timelineZoomLevel - 10));
                    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                      e.preventDefault();
                      onChangeTimelineZoom(Math.min(100, timelineZoomLevel + 10));
                    }
                  }}
                >
                  <div className="track" />
                  <div
                    className="fill"
                    style={{ width: `${Math.max(0, Math.min(100, ((timelineZoomLevel - 10) / 90) * 100))}%` }}
                  />
                  <div
                    className="knob"
                    style={{ left: `${Math.max(0, Math.min(100, ((timelineZoomLevel - 10) / 90) * 100))}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onChangeTimelineZoom(Math.min(100, timelineZoomLevel + 15))}
                  aria-label="Zoom in timeline"
                  className="rs-icon-btn h-5 w-5"
                  style={{ color: "var(--rs-ink-2)" }}
                >
                  <ZoomIn size={11} />
                </button>
                <span className="rs-val min-w-[30px] text-[10px]">{timelineZoomLevel}%</span>
              </div>
            )}
          </div>
          <a
            href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screen_recorder_studio"
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 font-medium hover:underline"
            style={{ color: "var(--rs-accent-text)" }}
          >
            Built by DistriDash — Track Demo MRR Attribution →
          </a>
        </div>
      </div>
    </div>
  );
}
