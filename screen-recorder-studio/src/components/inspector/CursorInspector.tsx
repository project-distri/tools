/**
 * @module components/inspector/CursorInspector
 *
 * Left-rail inspector for simulated pointer choreography, click effect styling & color,
 * individual click waypoint management (seek or remove per waypoint), and synthesized
 * mechanical/pop input Foley sound packs.
 */
import { MousePointerClick, Play, Trash2, Volume2 } from "lucide-react";
import { auditionInputSoundPack } from "../../audio/inputSounds";
import type { CanvasAppearance, CursorSample } from "../../schema/project";
import { InspectorCard, SegmentedPill, TactileSlider } from "../ui/StudioControls";

interface CursorInspectorProps {
  appearance: CanvasAppearance;
  cursorSamples: readonly CursorSample[];
  playheadMs: number;
  cursorPlacementActive: boolean;
  onToggleCursorPlacement: () => void;
  onClearCursorSamples: () => void;
  onDeleteClickNear: (timestampMs: number) => void;
  onJumpToMs: (ms: number) => void;
  onPatchAppearance: (patch: Partial<CanvasAppearance>, opts?: { coalesce?: boolean }) => void;
}

const CLICK_COLOR_SWATCHES = [
  "#6366f1",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#ffffff",
] as const;

const CLICK_EFFECT_OPTIONS: readonly {
  id: CanvasAppearance["cursorClickEffect"];
  label: string;
  hint: string;
}[] = [
  { id: "ring", label: "Ring", hint: "Crisp halo" },
  { id: "pulse", label: "Pulse", hint: "Soft fill" },
  { id: "none", label: "Off", hint: "No visual" },
];

function formatMmSsDec(ms: number): string {
  const s = Math.max(0, ms / 1000);
  return `${s.toFixed(1)}s`;
}

/** Left-rail inspector for cursor style, click ripple visuals, waypoint deletion, and Foley packs. */
export function CursorInspector({
  appearance,
  cursorSamples,
  playheadMs,
  cursorPlacementActive,
  onToggleCursorPlacement,
  onClearCursorSamples,
  onDeleteClickNear,
  onJumpToMs,
  onPatchAppearance,
}: CursorInspectorProps) {
  const hasTelemetry = cursorSamples.length > 0;
  const downClicks = cursorSamples.filter((s) => s.type === "down");
  const clickEffect = appearance.cursorClickEffect ?? "ring";
  const clickColor = appearance.cursorClickColor ?? "#6366f1";
  const soundPack = appearance.cursorSoundPack;
  const controlsDisabled = !hasTelemetry || appearance.cursorMode === "hidden";

  return (
    <div className="space-y-2.5">
      <InspectorCard
        title="Cursor Telemetry"
        action={
          <span
            className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"
            style={{
              background: hasTelemetry ? "var(--rs-accent-soft)" : "var(--rs-well)",
              color: hasTelemetry ? "var(--rs-accent-text)" : "var(--rs-ink-3)",
            }}
          >
            {hasTelemetry ? `${downClicks.length} click${downClicks.length === 1 ? "" : "s"}` : "0 pts"}
          </span>
        }
      >
        {!hasTelemetry && (
          <div
            className="rounded-xl p-2 text-[10.5px] leading-relaxed"
            style={{
              background: "var(--rs-well)",
              border: "1px dashed var(--rs-border-strong)",
              color: "var(--rs-ink-2)",
            }}
          >
            Browser screen share bakes your OS arrow into pixels. Drop virtual click waypoints below
            or connect the Companion Extension to animate smoothed vector cursors, ripples &amp; audio.
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={onToggleCursorPlacement}
            className={
              cursorPlacementActive
                ? "rs-btn-primary flex-1 justify-center py-1.5 text-[11px]"
                : "rs-btn-ghost flex-1 justify-center py-1.5 text-[11px]"
            }
          >
            <MousePointerClick size={12} />
            <span>{cursorPlacementActive ? "Click Video Now..." : "Place Click on Stage"}</span>
          </button>
          {hasTelemetry && (
            <button
              type="button"
              onClick={onClearCursorSamples}
              title="Clear all recorded & placed cursor samples"
              className="rs-btn-ghost px-2.5 py-1.5 text-[11px] hover:text-rose-400"
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>

        <SegmentedPill<"on-pointer" | "trailing" | "hidden">
          ariaLabel="Cursor display mode"
          value={appearance.cursorMode}
          onChange={(cursorMode) => onPatchAppearance({ cursorMode })}
          options={[
            { id: "on-pointer", label: "Pointer" },
            { id: "trailing", label: "Trailing" },
            { id: "hidden", label: "Hidden" },
          ]}
        />

        <TactileSlider
          label="Cursor Size"
          min={0.6}
          max={2.0}
          step={0.05}
          defaultValue={1}
          disabled={controlsDisabled}
          value={appearance.cursorScale}
          formatValue={(v) => `${v.toFixed(2)}x`}
          onChange={(val, dragging) =>
            onPatchAppearance({ cursorScale: val }, { coalesce: dragging })
          }
        />

        <div className={controlsDisabled ? "opacity-45 pointer-events-none space-y-2" : "space-y-2"}>
          <div className="grid grid-cols-3 gap-1.5">
            {CLICK_EFFECT_OPTIONS.map((opt) => {
              const active = clickEffect === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onPatchAppearance({ cursorClickEffect: opt.id })}
                  className="rounded-xl px-2 py-1.5 text-center transition"
                  style={{
                    background: active ? "var(--rs-grad-candy)" : "var(--rs-well)",
                    color: active ? "#ffffff" : "var(--rs-ink-2)",
                    boxShadow: active ? "var(--rs-shadow-candy)" : "var(--rs-shadow-well)",
                  }}
                >
                  <div className="text-[11px] font-semibold">{opt.label}</div>
                  <div className="text-[9px] opacity-80">{opt.hint}</div>
                </button>
              );
            })}
          </div>

          {clickEffect !== "none" && (
            <div className="flex items-center justify-between pt-0.5">
              <span className="text-[10.5px] font-semibold" style={{ color: "var(--rs-ink-3)" }}>
                Click Ring Color
              </span>
              <div className="flex items-center gap-1.5">
                {CLICK_COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Set click color ${hex}`}
                    onClick={() => onPatchAppearance({ cursorClickColor: hex })}
                    className="h-4 w-4 rounded-full transition-transform hover:scale-110"
                    style={{
                      background: hex,
                      boxShadow:
                        clickColor.toLowerCase() === hex.toLowerCase()
                          ? "0 0 0 2px var(--rs-surface), 0 0 0 3.5px var(--rs-accent)"
                          : "inset 0 0 0 1px rgba(0,0,0,0.25)",
                    }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </InspectorCard>

      {downClicks.length > 0 && (
        <InspectorCard
          title="Click Waypoints"
          action={
            <span className="text-[10px] tabular-nums" style={{ color: "var(--rs-ink-3)" }}>
              Playhead {formatMmSsDec(playheadMs)}
            </span>
          }
        >
          <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
            {downClicks.map((pt, idx) => (
              <div
                key={`${pt.tMs}-${idx}`}
                className="flex items-center justify-between rounded-xl px-2 py-1 text-[10.5px]"
                style={{ background: "var(--rs-well)" }}
              >
                <button
                  type="button"
                  onClick={() => onJumpToMs(pt.tMs)}
                  className="inline-flex flex-1 items-center gap-1.5 text-left font-medium hover:underline"
                  style={{ color: "var(--rs-ink-2)" }}
                >
                  <Play size={10} style={{ color: "var(--rs-accent-text)" }} />
                  <span className="tabular-nums font-semibold">
                    #{idx + 1} · {formatMmSsDec(pt.tMs)}
                  </span>
                  <span className="opacity-70">
                    ({Math.round(pt.x * 100)}%, {Math.round(pt.y * 100)}%)
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteClickNear(pt.tMs)}
                  title="Delete this click waypoint"
                  className="p-0.5 opacity-65 hover:text-rose-400 hover:opacity-100"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
          </div>
        </InspectorCard>
      )}

      <InspectorCard
        title="Input Foley Sound Pack"
        action={
          soundPack !== "off" ? (
            <button
              type="button"
              onClick={() => auditionInputSoundPack(soundPack)}
              className="rs-btn-ghost py-1 text-[10.5px]"
            >
              <Volume2 size={12} />
              <span>Audition</span>
            </button>
          ) : undefined
        }
      >
        <div className="grid grid-cols-2 gap-1.5">
          {(["off", "mechanical", "laptop", "soft-pop", "mouse-click"] as const).map((pack) => (
            <button
              key={pack}
              type="button"
              onClick={() => {
                onPatchAppearance({ cursorSoundPack: pack });
                if (pack !== "off") auditionInputSoundPack(pack, 0.7);
              }}
              className={`rounded-xl py-1.5 text-[11px] font-semibold capitalize transition ${
                pack === "off" ? "col-span-2" : ""
              }`}
              style={{
                background: soundPack === pack ? "var(--rs-grad-candy)" : "var(--rs-well)",
                color: soundPack === pack ? "#ffffff" : "var(--rs-ink-2)",
                boxShadow: soundPack === pack ? "var(--rs-shadow-candy)" : "var(--rs-shadow-well)",
              }}
            >
              {pack === "off" ? "Off (Mute Synthesized Clicks)" : pack}
            </button>
          ))}
        </div>
        <p className="text-[10.5px]" style={{ color: "var(--rs-ink-3)" }}>
          Plays during live preview &amp; mixes cleanly into MP4/WebM export (-1 dBFS soft limiter).
        </p>
      </InspectorCard>
    </div>
  );
}
