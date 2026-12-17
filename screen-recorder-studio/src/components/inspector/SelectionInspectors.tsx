/**
 * @module components/inspector/SelectionInspectors
 *
 * Contextual selection inspector cards surfaced whenever a timeline region (`ClipRegion`,
 * `MaskRegion`, or `AudioRegion`) is actively selected. Uses a shared header chrome helper
 * so jump/delete/dismiss actions remain consistent across every region type.
 */
import { Play, Scissors, Trash2, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { AudioRegion, ClipRegion, MaskRegion } from "../../schema/project";
import {
  InspectorCard,
  SegmentedPill,
  TactileSlider,
  TactileSwitch,
} from "../ui/StudioControls";

const MASK_SOLID_COLORS = [
  "#09090b",
  "#1e1b4b",
  "#334155",
  "#f8fafc",
  "#7c3aed",
] as const;

const SPEED_PRESETS = [0.5, 1, 1.25, 1.5, 2] as const;

function formatRange(startMs: number, endMs: number): string {
  return `${(startMs / 1000).toFixed(1)}s–${(endMs / 1000).toFixed(1)}s`;
}

function SelectionHeaderActions({
  onJump,
  jumpTitle,
  onDelete,
  deleteDisabled,
  onDone,
}: {
  onJump?: () => void;
  jumpTitle?: string;
  onDelete?: () => void;
  deleteDisabled?: boolean;
  onDone: () => void;
}): ReactNode {
  return (
    <div className="flex items-center gap-1">
      {onJump && (
        <button
          type="button"
          onClick={onJump}
          title={jumpTitle ?? "Jump playhead to segment start"}
          className="rs-btn-ghost px-1.5 py-0.5 text-[10px]"
        >
          <Play size={10} />
          <span>Seek</span>
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          disabled={deleteDisabled}
          onClick={onDelete}
          title="Delete selected item (Del)"
          className="rs-btn-ghost px-1.5 py-0.5 text-[10px] hover:text-rose-400 disabled:opacity-40"
        >
          <Trash2 size={11} />
        </button>
      )}
      <button
        type="button"
        onClick={onDone}
        title="Clear selection"
        className="rs-btn-ghost px-1.5 py-0.5 text-[10px]"
      >
        <X size={11} />
      </button>
    </div>
  );
}

/** Inspector controls for trimming, speeding, muting, and gain-staging the selected clip region. */
export function ClipSelectionInspector({
  clip,
  canDelete,
  onUpdateClip,
  onSetSpeed,
  onSplitAtPlayhead,
  onDeleteClip,
  onJumpToMs,
  onClose,
}: {
  clip: ClipRegion;
  canDelete: boolean;
  onUpdateClip: (patch: Partial<ClipRegion>, opts?: { coalesce?: boolean }) => void;
  onSetSpeed: (speed: number) => void;
  onSplitAtPlayhead: () => void;
  onDeleteClip: () => void;
  onJumpToMs: (ms: number) => void;
  onClose: () => void;
}) {
  return (
    <InspectorCard
      title={`Selected Clip (${formatRange(clip.startMs, clip.endMs)})`}
      action={
        <SelectionHeaderActions
          onJump={() => onJumpToMs(clip.startMs)}
          onDelete={onDeleteClip}
          deleteDisabled={!canDelete}
          onDone={onClose}
        />
      }
    >
      <div className="grid grid-cols-5 gap-1">
        {SPEED_PRESETS.map((s) => {
          const active = Math.abs(clip.speed - s) < 0.04;
          return (
            <button
              key={s}
              type="button"
              onClick={() => onSetSpeed(s)}
              className="rounded-lg py-1 text-[10.5px] font-bold tabular-nums transition"
              style={{
                background: active ? "var(--rs-grad-candy)" : "var(--rs-well)",
                color: active ? "#ffffff" : "var(--rs-ink-2)",
                boxShadow: active ? "var(--rs-shadow-candy)" : "var(--rs-shadow-well)",
              }}
            >
              {s}x
            </button>
          );
        })}
      </div>

      <PlaybackSpeedSlider speed={clip.speed} onCommitSpeed={onSetSpeed} />

      <TactileSwitch
        label="Mute Clip Audio"
        checked={Boolean(clip.muted)}
        onChange={(muted) => onUpdateClip({ muted })}
      />

      <TactileSlider
        label="Clip Gain"
        min={0}
        max={2}
        step={0.05}
        defaultValue={1}
        disabled={Boolean(clip.muted)}
        value={clip.gain}
        formatValue={(v) => `${Math.round(v * 100)}%`}
        onChange={(gain, dragging) => onUpdateClip({ gain }, { coalesce: dragging })}
      />

      <TactileSwitch
        label="Show Audio Waveform"
        checked={clip.showSourceAudio}
        onChange={(showSourceAudio) => onUpdateClip({ showSourceAudio })}
      />

      <div className="flex gap-1.5 pt-0.5">
        <button
          type="button"
          onClick={onSplitAtPlayhead}
          className="rs-btn-ghost flex-1 justify-center py-1.5 text-[11px]"
        >
          <Scissors size={12} />
          <span>Split at Playhead</span>
        </button>
      </div>
    </InspectorCard>
  );
}

/** Live-preview slider preserving responsive thumb travel while deferring heavy clip-ripple commits until pointer release. */
function PlaybackSpeedSlider({
  speed,
  onCommitSpeed,
}: {
  speed: number;
  onCommitSpeed: (speed: number) => void;
}) {
  const [draftSpeed, setDraftSpeed] = useState<number | null>(null);
  useEffect(() => {
    setDraftSpeed(null);
  }, [speed]);

  const activeValue = draftSpeed ?? speed;
  return (
    <TactileSlider
      label="Playback Speed"
      min={0.25}
      max={4.0}
      step={0.05}
      defaultValue={1}
      value={activeValue}
      formatValue={(v) => `${v.toFixed(2)}x`}
      onChange={(next, dragging) => {
        if (dragging) {
          setDraftSpeed(next);
        } else {
          setDraftSpeed(null);
          onCommitSpeed(next);
        }
      }}
    />
  );
}

/** Inspector controls for blur/pixelate/solid mode, shape, intensity, color, and quad reset of a mask. */
export function MaskSelectionInspector({
  mask,
  onUpdateMask,
  onDeleteMask,
  onJumpToMs,
  onClose,
}: {
  mask: MaskRegion;
  onUpdateMask: (patch: Partial<MaskRegion>, opts?: { coalesce?: boolean }) => void;
  onDeleteMask: () => void;
  onJumpToMs: (ms: number) => void;
  onClose: () => void;
}) {
  return (
    <InspectorCard
      title={`Selected Mask (${formatRange(mask.startMs, mask.endMs)})`}
      action={
        <SelectionHeaderActions
          onJump={() => onJumpToMs(mask.startMs + 50)}
          onDelete={onDeleteMask}
          onDone={onClose}
        />
      }
    >
      <SegmentedPill<MaskRegion["mode"]>
        ariaLabel="Mask mode"
        value={mask.mode}
        onChange={(mode) => onUpdateMask({ mode })}
        options={[
          { id: "blur", label: "Blur" },
          { id: "pixelate", label: "Pixel" },
          { id: "solid", label: "Solid" },
          { id: "highlight", label: "Spot" },
        ]}
      />

      <SegmentedPill<MaskRegion["shape"]>
        ariaLabel="Mask shape"
        value={mask.shape ?? "rect"}
        onChange={(shape) => onUpdateMask({ shape })}
        options={[
          { id: "rect", label: "Rectangle" },
          { id: "rounded", label: "Rounded" },
          { id: "oval", label: "Oval" },
        ]}
      />

      <TactileSlider
        label={mask.mode === "highlight" ? "Dim Background" : "Intensity"}
        min={0.1}
        max={1}
        step={0.05}
        defaultValue={0.75}
        value={mask.intensity}
        formatValue={(v) => `${Math.round(v * 100)}%`}
        onChange={(intensity, dragging) =>
          onUpdateMask({ intensity }, { coalesce: dragging })
        }
      />

      {mask.mode === "solid" && (
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-semibold" style={{ color: "var(--rs-ink-3)" }}>
            Fill Color
          </span>
          <div className="flex items-center gap-1.5">
            {MASK_SOLID_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Set solid mask color ${hex}`}
                onClick={() => onUpdateMask({ color: hex })}
                className="h-4 w-4 rounded-full transition-transform hover:scale-110"
                style={{
                  background: hex,
                  boxShadow:
                    (mask.color || "#09090b").toLowerCase() === hex.toLowerCase()
                      ? "0 0 0 2px var(--rs-surface), 0 0 0 3.5px var(--rs-accent)"
                      : "inset 0 0 0 1px rgba(255,255,255,0.2)",
                }}
              />
            ))}
          </div>
        </div>
      )}

      <p className="text-[10px] leading-snug" style={{ color: "var(--rs-ink-3)" }}>
        Drag corners or box center on video stage to re-pin mask homography.
      </p>
    </InspectorCard>
  );
}

/** Inspector controls for auxiliary audio region volume, fade ramps, speech ducking, and removal. */
export function AudioSelectionInspector({
  audioRegion,
  onUpdateAudio,
  onDeleteAudio,
  onJumpToMs,
  onClose,
}: {
  audioRegion: AudioRegion;
  onUpdateAudio: (patch: Partial<AudioRegion>, opts?: { coalesce?: boolean }) => void;
  onDeleteAudio: () => void;
  onJumpToMs: (ms: number) => void;
  onClose: () => void;
}) {
  return (
    <InspectorCard
      title={`${audioRegion.label || "Audio Track"} (${formatRange(audioRegion.startMs, audioRegion.endMs)})`}
      action={
        <SelectionHeaderActions
          onJump={() => onJumpToMs(audioRegion.startMs)}
          onDelete={onDeleteAudio}
          onDone={onClose}
        />
      }
    >
      <TactileSlider
        label="Track Volume"
        min={0}
        max={2}
        step={0.05}
        defaultValue={1}
        value={audioRegion.gain}
        formatValue={(v) => `${Math.round(v * 100)}%`}
        onChange={(gain, dragging) => onUpdateAudio({ gain }, { coalesce: dragging })}
      />

      <TactileSlider
        label="Fade In"
        min={0}
        max={2000}
        step={50}
        defaultValue={0}
        value={audioRegion.fadeInMs}
        formatValue={(v) => `${(v / 1000).toFixed(2)}s`}
        onChange={(fadeInMs, dragging) => onUpdateAudio({ fadeInMs }, { coalesce: dragging })}
      />

      <TactileSlider
        label="Fade Out"
        min={0}
        max={2000}
        step={50}
        defaultValue={0}
        value={audioRegion.fadeOutMs}
        formatValue={(v) => `${(v / 1000).toFixed(2)}s`}
        onChange={(fadeOutMs, dragging) => onUpdateAudio({ fadeOutMs }, { coalesce: dragging })}
      />

      <TactileSwitch
        label="Duck Under Speech"
        checked={audioRegion.duckUnderSpeech}
        onChange={(duckUnderSpeech) => onUpdateAudio({ duckUnderSpeech })}
      />
    </InspectorCard>
  );
}
