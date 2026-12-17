/**
 * @module components/inspector/ZoomInspector
 *
 * Contextual left-rail inspector for camera Zoom segments and 125 Hz spring choreography:
 * - When a zoom region is selected, pins its contextual properties (`1.25x..3.0x` presets,
 *   fine depth slider, `Lock Target` vs `Follow Cursor` mode, quick 5-point focus presets,
 *   focus reset, jump-to-segment, and delete) at the top of the panel.
 * - Below, presents spring feel motion cards with live curve readout, `+ At Playhead`,
 *   Click & Hover Auto-Zoom automation, and the chronological segment list.
 */
import { Crosshair, Play, Plus, RotateCcw, Trash2, Wand2, X } from "lucide-react";
import { presetTargetCenter, type QuickZoomPresetPosition } from "../../physics/cameraMath";
import type { CameraSpringPresetId } from "../../physics/springMassDamper";
import type { ZoomRegion } from "../../schema/project";
import { InspectorCard, SegmentedPill, TactileSlider } from "../ui/StudioControls";

interface ZoomInspectorProps {
  zooms: readonly ZoomRegion[];
  selectedZoom: ZoomRegion | null;
  playheadMs: number;
  totalDurationMs: number;
  sampledZoomAmount: number;
  springPreset: CameraSpringPresetId;
  zoomCurvePath: string;
  hoverProgress: number | null;
  cursorSampleCount: number;
  onAddZoom: () => void;
  onSelectZoom: (id: string | null) => void;
  onUpdateZoom: (
    id: string,
    patch: Partial<ZoomRegion>,
    options?: { coalesce?: boolean }
  ) => void;
  onDeleteZoom: (id: string) => void;
  onJumpToMs: (ms: number) => void;
  onChangeSpringPreset: (preset: CameraSpringPresetId) => void;
  onRunAutoZoom: () => void;
}

const ZOOM_DEPTH_PRESETS = [1.25, 1.5, 1.8, 2.2, 3.0] as const;

const FOCUS_PRESETS: readonly { id: QuickZoomPresetPosition; label: string }[] = [
  { id: "top-left", label: "TL" },
  { id: "top-right", label: "TR" },
  { id: "center", label: "CTR" },
  { id: "bottom-left", label: "BL" },
  { id: "bottom-right", label: "BR" },
];

const SPRING_CARDS: readonly {
  id: CameraSpringPresetId;
  label: string;
  hint: string;
}[] = [
  { id: "mellow", label: "Soft", hint: "Gentle settle" },
  { id: "smooth", label: "Smooth", hint: "Studio default" },
  { id: "balanced", label: "Crisp", hint: "Snappy demo" },
  { id: "snappy", label: "Snap", hint: "Zero lag" },
  { id: "instant", label: "Cut", hint: "0ms jump" },
];

function formatMmSs(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Contextual inspector for zoom region magnification, target/follow mode, spring feel, and auto-zoom. */
export function ZoomInspector({
  zooms,
  selectedZoom,
  playheadMs,
  totalDurationMs,
  sampledZoomAmount,
  springPreset,
  zoomCurvePath,
  hoverProgress,
  cursorSampleCount,
  onAddZoom,
  onSelectZoom,
  onUpdateZoom,
  onDeleteZoom,
  onJumpToMs,
  onChangeSpringPreset,
  onRunAutoZoom,
}: ZoomInspectorProps) {
  const outOfRange = Boolean(
    selectedZoom && (playheadMs < selectedZoom.startMs || playheadMs > selectedZoom.endMs)
  );

  return (
    <div className="space-y-2.5">
      {selectedZoom && (
        <InspectorCard
          title="Selected Zoom"
          action={
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  onJumpToMs(
                    Math.round(
                      (selectedZoom.startMs + Math.min(selectedZoom.endMs, selectedZoom.startMs + 450)) *
                        0.5
                    )
                  )
                }
                title="Jump playhead into this zoom segment"
                className="rs-btn-ghost px-1.5 py-0.5 text-[10px]"
              >
                <Play size={10} />
                <span>{outOfRange ? "Seek" : formatMmSs(selectedZoom.startMs)}</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteZoom(selectedZoom.id)}
                title="Delete selected zoom segment"
                className="rs-btn-ghost px-1.5 py-0.5 text-[10px] hover:text-rose-400"
              >
                <Trash2 size={11} />
              </button>
              <button
                type="button"
                onClick={() => onSelectZoom(null)}
                title="Close zoom selection"
                className="rs-btn-ghost px-1.5 py-0.5 text-[10px]"
              >
                <X size={11} />
              </button>
            </div>
          }
        >
          <div className="grid grid-cols-5 gap-1">
            {ZOOM_DEPTH_PRESETS.map((presetDepth) => {
              const active = Math.abs(selectedZoom.depth - presetDepth) < 0.06;
              return (
                <button
                  key={presetDepth}
                  type="button"
                  onClick={() => onUpdateZoom(selectedZoom.id, { depth: presetDepth })}
                  className="rounded-lg py-1 text-[10.5px] font-bold tabular-nums transition"
                  style={{
                    background: active ? "var(--rs-grad-candy)" : "var(--rs-well)",
                    color: active ? "#ffffff" : "var(--rs-ink-2)",
                    boxShadow: active ? "var(--rs-shadow-candy)" : "var(--rs-shadow-well)",
                  }}
                >
                  {presetDepth}x
                </button>
              );
            })}
          </div>

          <TactileSlider
            label="Depth"
            min={1.2}
            max={4.0}
            step={0.05}
            defaultValue={1.8}
            value={selectedZoom.depth}
            formatValue={(v) => `${v.toFixed(2)}x`}
            onChange={(val, dragging) =>
              onUpdateZoom(selectedZoom.id, { depth: val }, { coalesce: dragging })
            }
          />

          <SegmentedPill<"manual" | "auto">
            ariaLabel="Zoom tracking mode"
            value={selectedZoom.mode}
            onChange={(mode) => onUpdateZoom(selectedZoom.id, { mode })}
            options={[
              { id: "manual", label: "Lock Target" },
              { id: "auto", label: "Follow Cursor" },
            ]}
          />

          {selectedZoom.mode === "auto" && cursorSampleCount === 0 && (
            <p className="text-[10px] leading-snug" style={{ color: "var(--rs-warn)" }}>
              No cursor track recorded yet — place click waypoints in Cursor tab or sync Companion Extension.
            </p>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between text-[10.5px]">
              <span className="inline-flex items-center gap-1" style={{ color: "var(--rs-ink-3)" }}>
                <Crosshair size={11} />
                Focus ({Math.round(selectedZoom.focus.cx * 100)}%, {Math.round(selectedZoom.focus.cy * 100)}%)
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateZoom(selectedZoom.id, {
                    focus: presetTargetCenter("center"),
                    mode: "manual",
                  })
                }
                className="inline-flex items-center gap-1 text-[10px] font-semibold hover:underline"
                style={{ color: "var(--rs-accent-text)" }}
              >
                <RotateCcw size={10} />
                <span>Reset</span>
              </button>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {FOCUS_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    onUpdateZoom(selectedZoom.id, {
                      focus: presetTargetCenter(p.id),
                      mode: "manual",
                    })
                  }
                  className="rs-btn-ghost justify-center py-1 text-[10.5px] font-bold"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <p className="text-[10px] leading-snug" style={{ color: "var(--rs-ink-3)" }}>
            Drag the zoom viewport box directly on stage · Span {formatMmSs(selectedZoom.startMs)}–{formatMmSs(selectedZoom.endMs)}
          </p>
        </InspectorCard>
      )}

      <InspectorCard
        title="Spring Zooms"
        action={
          <button
            type="button"
            className="rs-btn-ghost py-1 text-[10.5px]"
            onClick={onAddZoom}
          >
            <Plus size={11} />
            <span>At Playhead</span>
          </button>
        }
      >
        <div>
          <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
            <span style={{ color: "var(--rs-ink-3)" }}>Motion Feel (125 Hz Spring)</span>
            <span className="tabular-nums font-bold" style={{ color: "var(--rs-accent-text)" }}>
              {sampledZoomAmount.toFixed(2)}x live
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {SPRING_CARDS.map((card) => {
              const active = springPreset === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  title={card.hint}
                  onClick={() => onChangeSpringPreset(card.id)}
                  className="flex flex-col items-center rounded-xl py-1.5 px-1 text-center transition"
                  style={{
                    background: active ? "var(--rs-grad-candy)" : "var(--rs-well)",
                    color: active ? "#ffffff" : "var(--rs-ink-2)",
                    boxShadow: active ? "var(--rs-shadow-candy)" : "var(--rs-shadow-well)",
                  }}
                >
                  <span className="text-[10.5px] font-bold leading-tight">{card.label}</span>
                  <span className="mt-0.5 text-[8.5px] opacity-80 leading-tight">{card.hint}</span>
                </button>
              );
            })}
          </div>

          <svg
            viewBox="0 0 200 40"
            className="rs-well mt-2 h-10 w-full rounded-xl p-0.5"
            aria-label="Spring zoom envelope curve"
          >
            <path d={zoomCurvePath} fill="none" stroke="#818cf8" strokeWidth="2" />
            <line
              x1={(playheadMs / Math.max(1, totalDurationMs)) * 200}
              y1={0}
              x2={(playheadMs / Math.max(1, totalDurationMs)) * 200}
              y2={40}
              stroke="#34d399"
              strokeWidth="1.5"
            />
          </svg>
        </div>

        <button
          type="button"
          onClick={onRunAutoZoom}
          className="rs-btn-primary w-full justify-center py-1.5 text-[11px]"
        >
          <Wand2 size={12.5} />
          <span>
            {hoverProgress !== null
              ? `Scanning Video (${Math.round(hoverProgress * 100)}%) · Click to Cancel`
              : "Auto-Zoom (Clicks & Hover Bursts)"}
          </span>
        </button>
        <p className="text-[10px] leading-snug" style={{ color: "var(--rs-ink-3)" }}>
          Detects button hover highlights &amp; click clusters to automatically place zoom keyframes.
        </p>

        {zooms.length > 0 ? (
          <div className="space-y-1.5 pt-1">
            {zooms.map((z) => {
              const isSelected = selectedZoom?.id === z.id;
              return (
                <div
                  key={z.id}
                  onClick={() => {
                    onSelectZoom(z.id);
                    if (playheadMs < z.startMs || playheadMs > z.endMs) {
                      onJumpToMs(Math.round((z.startMs + Math.min(z.endMs, z.startMs + 450)) * 0.5));
                    }
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-[11px] transition"
                  style={{
                    background: isSelected ? "var(--rs-accent-soft)" : "var(--rs-well)",
                    boxShadow: isSelected
                      ? "inset 0 0 0 1px var(--rs-accent-border)"
                      : "var(--rs-shadow-well)",
                  }}
                >
                  <span className="font-medium tabular-nums">
                    {z.depth.toFixed(1)}x ({z.mode}) · {formatMmSs(z.startMs)}–{formatMmSs(z.endMs)}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteZoom(z.id);
                    }}
                    title="Delete zoom"
                    className="opacity-70 hover:text-rose-400 hover:opacity-100"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[10.5px] leading-relaxed" style={{ color: "var(--rs-ink-3)" }}>
            No zoom segments yet. Click <strong>+ At Playhead</strong> or hover empty timeline zoom lane to insert one.
          </p>
        )}
      </InspectorCard>
    </div>
  );
}
