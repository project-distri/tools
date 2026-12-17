/**
 * @module components/timeline/TimelinePanel
 *
 * Expandable multi-track NLE timeline hosting adaptive time-axis ruler, continuous scrubbing,
 * zoom-range scaling centered on playhead, draggable/resizable Zoom & Mask pills (`clampSpan`),
 * contiguous Clip blocks with `99.5th`-percentile waveform rendering, and Webcam/Audio/Caption
 * track indicators.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { AudioLines, Captions, ChevronDown, ChevronUp, FileText, ZoomIn, ZoomOut } from "lucide-react";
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
  StudioNote,
  ZoomRegion,
} from "../../schema/project";
import { computeVisibleTimelineBoxPct, snapTimelineValue } from "../../schema/spanMath";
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
  notes?: readonly StudioNote[];
  assets: readonly StudioMediaAsset[];
  selectedClipId: string | null;
  selectedZoomId: string | null;
  selectedMaskId: string | null;
  selectedAudioId?: string | null;
  selectedCaptionId?: string | null;
  notesCount: number;
  notesOpen: boolean;
  onToggleNotes: () => void;
  onClearSelection?: () => void;
  onSelectClip: (id: string) => void;
  onSelectZoom: (id: string) => void;
  onSelectMask: (id: string) => void;
  onSelectAudio?: (id: string) => void;
  onSelectCaption?: (id: string) => void;
  onSelectNote?: (note: StudioNote) => void;
  onQuickAddZoomAtMs?: (startMs: number) => void;
  onQuickAddMaskAtMs?: (startMs: number) => void;
  onTrimClipEdge?: (
    clipId: string,
    side: "left" | "right",
    nextSourceMs: number,
    coalesce: boolean
  ) => void;
  onUpdateZoomSpan: (id: string, startMs: number, endMs: number, coalesce: boolean) => void;
  onUpdateMaskSpan: (id: string, startMs: number, endMs: number, coalesce: boolean) => void;
  onUpdateAudioSpan?: (
    id: string,
    startMs: number,
    endMs: number,
    coalesce: boolean,
    edge?: "move" | "left" | "right"
  ) => void;
  onUpdateCaptionSpan?: (id: string, startMs: number, endMs: number, coalesce: boolean) => void;
  onCycleClipSpeed: (id: string) => void;
}

/** Shared horizontal drag pill used identically for AudioRegion and CaptionCue timeline lanes. */
function TimedLanePill({
  label,
  startMs,
  endMs,
  maxLeftShiftMs,
  selected,
  viewStartMs,
  viewEndMs,
  totalDurationMs,
  laneWidthPx,
  toneClass,
  icon,
  snapTargetsMs,
  onSnapGuide,
  onSelect,
  onMoveSpan,
}: {
  label: string;
  startMs: number;
  endMs: number;
  maxLeftShiftMs?: number;
  selected: boolean;
  viewStartMs: number;
  viewEndMs: number;
  totalDurationMs: number;
  laneWidthPx: number;
  toneClass: string;
  icon: React.ReactNode;
  snapTargetsMs: readonly number[];
  onSnapGuide: (ms: number | null) => void;
  onSelect: () => void;
  onMoveSpan?: (
    startMs: number,
    endMs: number,
    coalesce: boolean,
    edge: "move" | "left" | "right"
  ) => void;
}) {
  const dragRef = useRef<{
    kind: "move" | "left" | "right";
    startX: number;
    origStart: number;
    origEnd: number;
    minLeftStart: number;
    lastSpan: { startMs: number; endMs: number };
  } | null>(null);

  const span = Math.max(100, viewEndMs - viewStartMs);
  const box = computeVisibleTimelineBoxPct(startMs, endMs, viewStartMs, viewEndMs, 2);
  if (!box) return null;

  const beginDrag = (e: ReactPointerEvent, kind: "move" | "left" | "right") => {
    e.stopPropagation();
    onSelect();
    if (!onMoveSpan) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const minLeftStart =
      maxLeftShiftMs !== undefined ? Math.max(0, startMs - maxLeftShiftMs) : 0;
    dragRef.current = {
      kind,
      startX: e.clientX,
      origStart: startMs,
      origEnd: endMs,
      minLeftStart,
      lastSpan: { startMs, endMs },
    };
  };

  const moveDrag = (e: ReactPointerEvent) => {
    const d = dragRef.current;
    if (!d || !onMoveSpan) return;
    e.stopPropagation();
    const pxWidth = Math.max(120, laneWidthPx);
    const deltaMs = Math.round(((e.clientX - d.startX) / pxWidth) * span);
    const toleranceMs = Math.max(60, Math.round((8 / pxWidth) * span));
    let nextS = d.origStart;
    let nextE = d.origEnd;
    let guide: number | null = null;

    if (d.kind === "move") {
      const len = d.origEnd - d.origStart;
      nextS = Math.max(0, Math.min(totalDurationMs - len, d.origStart + deltaMs));
      if (!e.altKey && snapTargetsMs.length > 0) {
        const sSnap = snapTimelineValue(nextS, snapTargetsMs, toleranceMs);
        if (sSnap.guideMs !== null) {
          nextS = Math.max(0, Math.min(totalDurationMs - len, sSnap.snappedMs));
          guide = sSnap.guideMs;
        }
      }
      nextE = nextS + len;
    } else if (d.kind === "left") {
      nextS = Math.min(d.origEnd - 200, Math.max(d.minLeftStart, d.origStart + deltaMs));
    } else {
      nextE = Math.max(d.origStart + 200, Math.min(totalDurationMs, d.origEnd + deltaMs));
    }
    onSnapGuide(guide);
    d.lastSpan = { startMs: nextS, endMs: nextE };
    onMoveSpan(nextS, nextE, true, d.kind);
  };

  const endDrag = (e: ReactPointerEvent) => {
    const d = dragRef.current;
    onSnapGuide(null);
    if (!d || !onMoveSpan) return;
    e.stopPropagation();
    onMoveSpan(d.lastSpan.startMs, d.lastSpan.endMs, false, d.kind);
    dragRef.current = null;
  };

  return (
    <div
      onPointerDown={(e) => beginDrag(e, "move")}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      className={`group absolute top-1 bottom-1 flex cursor-grab items-center gap-1 overflow-hidden rounded-md border px-2 text-[10px] font-semibold select-none active:cursor-grabbing ${toneClass}`}
      style={{
        left: `${box.leftPct}%`,
        width: `${box.widthPct}%`,
        outline: selected ? "2px solid var(--rs-ink)" : "none",
      }}
      title={label}
    >
      {onMoveSpan && (
        <span
          onPointerDown={(e) => beginDrag(e, "left")}
          className="absolute top-0 bottom-0 left-0 w-2 cursor-ew-resize hover:bg-white/20"
        />
      )}
      <span className="shrink-0 opacity-80">{icon}</span>
      <span className="truncate">{label}</span>
      {onMoveSpan && (
        <span
          onPointerDown={(e) => beginDrag(e, "right")}
          className="absolute top-0 right-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/20"
        />
      )}
    </div>
  );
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
  notes = [],
  assets,
  selectedClipId,
  selectedZoomId,
  selectedMaskId,
  selectedAudioId = null,
  selectedCaptionId = null,
  notesCount,
  notesOpen,
  onToggleNotes,
  onClearSelection,
  onSelectClip,
  onSelectZoom,
  onSelectMask,
  onSelectAudio,
  onSelectCaption,
  onSelectNote,
  onQuickAddZoomAtMs,
  onQuickAddMaskAtMs,
  onTrimClipEdge,
  onUpdateZoomSpan,
  onUpdateMaskSpan,
  onUpdateAudioSpan,
  onUpdateCaptionSpan,
  onCycleClipSpeed,
}: TimelinePanelProps) {
  const tracksContainerRef = useRef<HTMLDivElement>(null);
  const timelineSurfaceRef = useRef<HTMLDivElement>(null);
  const scrubbingRef = useRef(false);
  const [laneWidthPx, setLaneWidthPx] = useState(800);
  const [peaksByAsset, setPeaksByAsset] = useState<Record<string, AudioPeaksData | null>>({});
  const requestedPeaksRef = useRef<Set<string>>(new Set());
  const [panCenterMs, setPanCenterMs] = useState<number>(playheadMs);
  const [snapGuideMs, setSnapGuideMs] = useState<number | null>(null);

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

  // Lazily extract 99.5th-percentile waveform peaks off-thread and prune deleted/switched assets.
  useEffect(() => {
    let cancelled = false;
    const validIds = new Set(assets.map((a) => a.id));
    for (const id of [...requestedPeaksRef.current]) {
      if (!validIds.has(id)) requestedPeaksRef.current.delete(id);
    }
    setPeaksByAsset((prev) => {
      const staleKeys = Object.keys(prev).filter((id) => !validIds.has(id));
      if (staleKeys.length === 0) return prev;
      const next = { ...prev };
      for (const id of staleKeys) delete next[id];
      return next;
    });

    for (const asset of assets) {
      if (asset.kind !== "screen" && asset.kind !== "mixed" && asset.kind !== "audio") {
        continue;
      }
      if (requestedPeaksRef.current.has(asset.id)) continue;
      requestedPeaksRef.current.add(asset.id);
      void resolveProjectMediaBlob(asset)
        .then(async (blob) => {
          if (cancelled || !blob) return;
          const peaks = await waveformExtractor.extractFromBlob(asset.id, blob);
          if (!cancelled) {
            setPeaksByAsset((prev) => ({ ...prev, [asset.id]: peaks }));
          }
        })
        .catch(() => {
          requestedPeaksRef.current.delete(asset.id);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [assets]);

  const visibleSpan = useMemo(() => {
    const zoomNorm = Math.max(0, Math.min(1, (timelineZoomLevel - 10) / 90));
    const minWindowMs = Math.min(totalDurationMs, 2500);
    return totalDurationMs - zoomNorm * Math.max(0, totalDurationMs - minWindowMs);
  }, [totalDurationMs, timelineZoomLevel]);

  // Follow playhead smoothly when it moves outside the zoomed viewport (skip while scrubbing manually).
  useEffect(() => {
    if (scrubbingRef.current) return;
    if (visibleSpan >= totalDurationMs - 1) {
      setPanCenterMs(totalDurationMs * 0.5);
      return;
    }
    setPanCenterMs((prev) => {
      const half = visibleSpan * 0.5;
      if (playheadMs < prev - half || playheadMs > prev + half) {
        return playheadMs;
      }
      return prev;
    });
  }, [playheadMs, visibleSpan, totalDurationMs]);

  const { viewStartMs, viewEndMs } = useMemo(() => {
    if (visibleSpan >= totalDurationMs - 1) {
      return { viewStartMs: 0, viewEndMs: Math.max(1000, totalDurationMs) };
    }
    const start = Math.max(
      0,
      Math.min(totalDurationMs - visibleSpan, panCenterMs - visibleSpan * 0.5)
    );
    return { viewStartMs: start, viewEndMs: start + visibleSpan };
  }, [totalDurationMs, visibleSpan, panCenterMs]);

  const span = Math.max(100, viewEndMs - viewStartMs);
  const playheadPct = Math.max(0, Math.min(100, ((playheadMs - viewStartMs) / span) * 100));
  const snapGuidePct =
    snapGuideMs !== null
      ? Math.max(0, Math.min(100, ((snapGuideMs - viewStartMs) / span) * 100))
      : null;

  const snapTargetsMs = useMemo(
    () => [0, playheadMs, ...clips.flatMap((c) => [c.startMs, c.endMs]), totalDurationMs],
    [playheadMs, clips, totalDurationMs]
  );

  const seekFromPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = tracksContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeekPlayhead(Math.round(viewStartMs + frac * span));
  };

  const handleScrubStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    scrubbingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    seekFromPointer(e);
  };

  const handleScrubMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current || e.buttons !== 1) return;
    seekFromPointer(e);
  };

  const handleScrubEnd = () => {
    scrubbingRef.current = false;
  };

  const handleEmptyLanePointerDown = (frac: number, e: ReactPointerEvent<HTMLDivElement>) => {
    scrubbingRef.current = true;
    onClearSelection?.();
    onSeekPlayhead(Math.round(viewStartMs + frac * span));
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const wheelHandlerRef = useRef<(e: WheelEvent) => void>(() => {});
  wheelHandlerRef.current = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      if (!onChangeTimelineZoom) return;
      e.preventDefault();
      const el = tracksContainerRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        setPanCenterMs(viewStartMs + frac * span);
      }
      const next = Math.max(10, Math.min(100, Math.round(timelineZoomLevel - e.deltaY * 0.12)));
      onChangeTimelineZoom(next);
      return;
    }
    if ((e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) && visibleSpan < totalDurationMs - 1) {
      e.preventDefault();
      const deltaPx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const deltaMs = (deltaPx / Math.max(120, laneWidthPx)) * span;
      setPanCenterMs((prev) =>
        Math.max(visibleSpan * 0.5, Math.min(totalDurationMs - visibleSpan * 0.5, prev + deltaMs))
      );
    }
  };

  useEffect(() => {
    const el = timelineSurfaceRef.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent) => wheelHandlerRef.current(e);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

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

      <div
        ref={timelineSurfaceRef}
        onPointerMove={handleScrubMove}
        onPointerUp={handleScrubEnd}
        onPointerCancel={handleScrubEnd}
        className="rs-panel rs-squircle flex h-full flex-col justify-between overflow-hidden rounded-[18px] px-3.5 py-2.5"
      >
        {/* Scrollable & Scrubbable Multi-Track Viewport */}
        <div className="relative flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
          <div className="flex items-stretch gap-2">
            <div className="w-16 shrink-0" />
            <div
              ref={tracksContainerRef}
              className="relative flex-1"
            >
              {/* Magnetic Snap Vertical Alignment Guide across Tracks */}
              {snapGuidePct !== null && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none fixed-snap-guide absolute top-0 bottom-0 z-30 border-l border-dashed border-amber-400"
                  style={{ left: `${snapGuidePct}%` }}
                />
              )}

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
                playheadMs={playheadMs}
                widthPx={laneWidthPx}
                notes={notes}
                onSelectNote={onSelectNote}
                onScrubStart={handleScrubStart}
              />
            </div>
          </div>

          {/* Lane 1: Zooms & Privacy Masks */}
          <TrackLane
            label="Zooms"
            heightPx={34}
            isEmpty={zooms.length === 0}
            emptyHint="Press 1–4 or hover lane to add a Zoom"
            ghostAddLabel="Zoom"
            onGhostAddAtFrac={
              onQuickAddZoomAtMs
                ? (frac) => onQuickAddZoomAtMs(Math.max(0, Math.round(viewStartMs + frac * span - 400)))
                : undefined
            }
            onEmptyPointerDown={handleEmptyLanePointerDown}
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
                snapTargetsMs={snapTargetsMs}
                onSnapGuide={setSnapGuideMs}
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
            emptyHint="Add Blur / Pixelate / Spotlight or hover lane"
            ghostAddLabel="Mask"
            onGhostAddAtFrac={
              onQuickAddMaskAtMs
                ? (frac) => onQuickAddMaskAtMs(Math.max(0, Math.round(viewStartMs + frac * span - 400)))
                : undefined
            }
            onEmptyPointerDown={handleEmptyLanePointerDown}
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
                snapTargetsMs={snapTargetsMs}
                onSnapGuide={setSnapGuideMs}
                onSelect={() => onSelectMask(m.id)}
                onResizeOrMove={(patch, coalesce) =>
                  onUpdateMaskSpan(m.id, patch.startMs, patch.endMs, coalesce)
                }
              />
            ))}
          </TrackLane>

          {/* Lane 2: Contiguous Screen Clips + Waveforms + Non-Destructive Trim Handles */}
          <TrackLane
            label="Screen"
            heightPx={46}
            isEmpty={clips.length === 0}
            emptyHint="No clip imported yet (click + Add Clip or record a take)"
            onEmptyPointerDown={handleEmptyLanePointerDown}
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
                laneWidthPx={laneWidthPx}
                onSelect={() => onSelectClip(c.id)}
                onCycleSpeed={() => onCycleClipSpeed(c.id)}
                onTrimEdge={
                  onTrimClipEdge
                    ? (side, nextSourceMs, coalesce) =>
                        onTrimClipEdge(c.id, side, nextSourceMs, coalesce)
                    : undefined
                }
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
              onEmptyPointerDown={handleEmptyLanePointerDown}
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

          {(timelineExpanded || audioRegions.length > 0) && (
            <TrackLane
              label="Audio"
              heightPx={28}
              isEmpty={audioRegions.length === 0}
              emptyHint="Add background music or AI Voiceover from Audio tab"
              onEmptyPointerDown={handleEmptyLanePointerDown}
            >
              {audioRegions.map((ar) => (
                <TimedLanePill
                  key={ar.id}
                  label={ar.label || "Audio"}
                  startMs={ar.startMs}
                  endMs={ar.endMs}
                  maxLeftShiftMs={ar.sourceStartMs}
                  selected={selectedAudioId === ar.id}
                  viewStartMs={viewStartMs}
                  viewEndMs={viewEndMs}
                  totalDurationMs={totalDurationMs}
                  laneWidthPx={laneWidthPx}
                  toneClass="border-emerald-400/40 bg-emerald-500/25 text-emerald-100"
                  icon={<AudioLines size={10} />}
                  snapTargetsMs={snapTargetsMs}
                  onSnapGuide={setSnapGuideMs}
                  onSelect={() => onSelectAudio?.(ar.id)}
                  onMoveSpan={
                    onUpdateAudioSpan
                      ? (s, e, c, edge) => onUpdateAudioSpan(ar.id, s, e, c, edge)
                      : undefined
                  }
                />
              ))}
            </TrackLane>
          )}

          {(timelineExpanded || captionCues.length > 0) && (
            <TrackLane
              label="Captions"
              heightPx={26}
              isEmpty={captionCues.length === 0}
              emptyHint="Generate captions locally from Captions tab"
              onEmptyPointerDown={handleEmptyLanePointerDown}
            >
              {captionCues.map((cue) => (
                <TimedLanePill
                  key={cue.id}
                  label={cue.text || "Caption"}
                  startMs={cue.startMs}
                  endMs={cue.endMs}
                  selected={selectedCaptionId === cue.id}
                  viewStartMs={viewStartMs}
                  viewEndMs={viewEndMs}
                  totalDurationMs={totalDurationMs}
                  laneWidthPx={laneWidthPx}
                  toneClass="border-sky-400/40 bg-sky-500/25 text-sky-100"
                  icon={<Captions size={10} />}
                  snapTargetsMs={snapTargetsMs}
                  onSnapGuide={setSnapGuideMs}
                  onSelect={() => onSelectCaption?.(cue.id)}
                  onMoveSpan={
                    onUpdateCaptionSpan
                      ? (s, e, c) => onUpdateCaptionSpan(cue.id, s, e, c)
                      : undefined
                  }
                />
              ))}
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
