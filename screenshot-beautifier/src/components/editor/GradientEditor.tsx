/**
 * @file Custom Gradient, Mesh Builder & OKLCH Hue-Shift Editor (`GradientEditor.tsx`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Left-rail backdrop inspector widget for authoring custom multi-stop linear, radial,
 *   and conic gradients, shuffling and recoloring 2D OKLab mesh gradients, picking
 *   screenshot-derived palette stops, and applying live perceptual OKLCH hue shifts.
 *
 * Architectural Pipeline Position:
 *   Mounted inside `LeftRailContent` under the `background` tab ("Custom Gradient & Mesh").
 *   Converts arbitrary `BackgroundFill` payloads into a normalized `GradientEdit` form via
 *   `toGradientEdit` / `fromGradientEdit` (`engine/presets/gradient`) and writes changes
 *   back to `scene.background.fill` using coalesced undo snapshots (`coalesceMs: 350`).
 *
 * Coordinate Systems & Invariants:
 *   - `AngleDial` measures clockwise degrees from 12 o'clock (`Math.atan2(dx, -dy)`),
 *     snapping to `5°` increments by default or `45°` when holding Shift.
 *   - Linear/radial/conic stop offsets are clamped to `[prev + 0.02, next - 0.02]`
 *     to preserve monotonic stop order without zero-gap collisions.
 *   - OKLCH hue shifting captures `hueBaseRef` on initial drag and only resets `hue` to `0`
 *     when `fill` changes externally (`fill !== ownRef.current`), avoiding cumulative drift.
 *
 * Primary Exports:
 *   - `GradientEditor`: Interactive gradient/mesh/hue inspector component.
 */
import { ArrowLeftRight, Minus, Plus, Shuffle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { EnginePalette } from "../../engine/assets/types";
import {
  GRADIENT_ANGLES,
  GRADIENT_TYPES,
  type GradientEdit,
  type GradientType,
  MAX_STOPS,
  MIN_STOPS,
  colorAt,
  fromGradientEdit,
  hueShiftFill,
  paletteStopSuggestions,
  shuffleMesh,
  toGradientEdit,
} from "../../engine/presets/gradient";
import type { BackgroundFill, MeshPoint } from "../../engine/scene/types";
import { useStudioStore } from "../../state/store";
import { CandySlider } from "../ui/Controls";

/** Narrowed `BackgroundFill` union variant representing a 2D OKLab mesh backdrop. */
type MeshFill = Extract<BackgroundFill, { kind: "mesh" }>;

/** Fallback `(x, y, radius)` coordinates used when expanding a mesh beyond existing points. */
const MESH_SPOTS: readonly [number, number, number][] = [
  [0.08, 0.1, 0.62],
  [0.92, 0.9, 0.62],
  [0.92, 0.12, 0.55],
  [0.1, 0.92, 0.55],
];

/** Extracts the flat `[base, ...pointColors]` color array from a `MeshFill`. */
const meshColors = (m: MeshFill) => [m.base, ...m.points.map((p) => p.color)];

/**
 * Replaces the base and point colors on a `MeshFill`, preserving existing point
 * coordinates/radii and synthesizing fallback `MESH_SPOTS` if new stops were added.
 */
function withMeshColors(m: MeshFill, colors: readonly string[]): MeshFill {
  const [base, ...rest] = colors;
  const points: MeshPoint[] = rest.map((color, i) => {
    const old = m.points[i];
    if (old) return { ...old, color };
    const [x, y, radius] = MESH_SPOTS[i % MESH_SPOTS.length]!;
    return { x, y, radius, color };
  });
  return { ...m, base: base!, points };
}

/**
 * Circular SVG angle dial for linear and conic gradient orientation (`0..359°`).
 *
 * Uses pointer capture for smooth dragging around the dial center and snaps angles
 * to `5°` steps (`45°` when `Shift` is held).
 */
function AngleDial({ value, onChange }: { value: number; onChange: (deg: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const R = 22;
  const rad = (value * Math.PI) / 180;

  // Convert pointer coordinates into clockwise degrees with 0° at 12 o'clock
  const fromPointer = (e: React.PointerEvent, snap: number) => {
    const r = ref.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    let a = (Math.atan2(dx, -dy) * 180) / Math.PI;
    a = (a + 360) % 360;
    return (Math.round(a / snap) * snap) % 360;
  };

  return (
    <div className="flex flex-col items-center gap-1 shrink-0">
      <div
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label="Gradient angle"
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={Math.round(value)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          onChange(fromPointer(e, e.shiftKey ? 45 : 5));
        }}
        onPointerMove={(e) => {
          if (e.buttons !== 1) return;
          onChange(fromPointer(e, e.shiftKey ? 45 : 5));
        }}
        className="w-12 h-12 rounded-full cursor-pointer select-none grid place-items-center border"
        style={{ background: "var(--sc-well)", borderColor: "var(--sc-line-strong)" }}
      >
        <svg viewBox="-28 -28 56 56" width="44" height="44" aria-hidden="true">
          {GRADIENT_ANGLES.map((a) => {
            const t = (a * Math.PI) / 180;
            const active = Math.abs(a - Math.round(value)) <= 3;
            return (
              <circle
                key={a}
                cx={Math.sin(t) * R}
                cy={-Math.cos(t) * R}
                r={active ? 2.2 : 1.3}
                fill={active ? "var(--sc-accent)" : "var(--sc-ink-3)"}
              />
            );
          })}
          <line
            x1={0}
            y1={0}
            x2={Math.sin(rad) * 15}
            y2={-Math.cos(rad) * 15}
            stroke="var(--sc-accent)"
            strokeWidth={2}
            strokeLinecap="round"
          />
          <circle cx={Math.sin(rad) * 15} cy={-Math.cos(rad) * 15} r={4.2} fill="var(--sc-accent)" />
          <circle cx={0} cy={0} r={2} fill="var(--sc-ink)" />
        </svg>
      </div>
      <span className="mono text-[10px]" style={{ color: "var(--sc-ink-3)" }}>
        {Math.round(value)}°
      </span>
    </div>
  );
}

/**
 * Left-rail editor for customizing backdrop gradients, OKLab mesh colors, and OKLCH hue rotation.
 *
 * @param props.fill - Current `scene.background.fill` union value.
 * @param props.palette - Extracted palette from the active screenshot (`null` if unavailable),
 *   used for suggested color stops and resolving `kind: "auto"` fills.
 */
export function GradientEditor({
  fill,
  palette,
}: {
  fill: BackgroundFill;
  palette: EnginePalette | null;
}) {
  const updateScene = useStudioStore((s) => s.updateScene);
  const edit = toGradientEdit(fill, palette);
  const mesh = fill.kind === "mesh" ? fill : null;
  const [sel, setSel] = useState(0);
  const count = mesh ? meshColors(mesh).length : edit.stops.length;

  // Keep selected stop index valid when stops are deleted or fill switches kind
  useEffect(() => {
    if (sel >= count) setSel(Math.max(0, count - 1));
  }, [sel, count]);

  /** Coalesces rapid gradient mutations into one temporal undo entry per control interaction. */
  const writeFill = (f: BackgroundFill, key: string) => {
    updateScene(
      (s) => ({ ...s, background: { ...s.background, fill: f } }),
      { coalesce: `gradient:${key}`, coalesceMs: 350 },
    );
  };
  const writeEdit = (e: GradientEdit, key: string) => writeFill(fromGradientEdit(e), key);

  const setType = (type: GradientType) => {
    writeEdit({ ...edit, type }, "type");
  };

  const setStopColor = (i: number, color: string) => {
    if (mesh) {
      const cs = meshColors(mesh);
      cs[i] = color;
      writeFill(withMeshColors(mesh, cs), `color${i}`);
      return;
    }
    const stops = edit.stops.map((s, j) => (j === i ? { ...s, color } : s));
    writeEdit({ ...edit, stops }, `color${i}`);
  };

  /** Inserts a new stop by bisecting the widest offset span (or appending a suggested mesh color). */
  const addStop = () => {
    if (count >= MAX_STOPS) return;
    if (mesh) {
      const cs = meshColors(mesh);
      const sugg = paletteStopSuggestions(palette)[cs.length] ?? cs[cs.length - 1]!;
      writeFill(withMeshColors(mesh, [...cs, sugg]), "add");
      setSel(cs.length);
      return;
    }
    const s = edit.stops;
    let gi = 1;
    let gw = -1;
    for (let i = 1; i < s.length; i++) {
      const w = s[i]!.offset - s[i - 1]!.offset;
      if (w > gw) {
        gw = w;
        gi = i;
      }
    }
    const at = (s[gi - 1]!.offset + s[gi]!.offset) / 2;
    const stops = [...s.slice(0, gi), { offset: at, color: colorAt(s, at) }, ...s.slice(gi)];
    writeEdit({ ...edit, stops }, "add");
    setSel(gi);
  };

  const removeStop = () => {
    if (count <= MIN_STOPS) return;
    if (mesh) {
      const cs = meshColors(mesh).filter((_, i) => i !== sel);
      writeFill(
        withMeshColors({ ...mesh, points: mesh.points.filter((_, i) => i !== sel - 1) }, cs),
        "remove",
      );
    } else {
      writeEdit({ ...edit, stops: edit.stops.filter((_, i) => i !== sel) }, "remove");
    }
    setSel(Math.max(0, sel - 1));
  };

  // Track base fill prior to hue-slider scrubbing so hue shifts stay reversible and non-compounding
  const [hue, setHue] = useState(0);
  const hueBaseRef = useRef<BackgroundFill | null>(null);
  const ownRef = useRef<BackgroundFill | null>(null);
  useEffect(() => {
    if (fill !== ownRef.current) {
      setHue(0);
      hueBaseRef.current = null;
    }
  }, [fill]);

  const concrete: BackgroundFill = fill.kind === "auto" ? fromGradientEdit(edit) : fill;
  const colors = mesh ? meshColors(mesh) : edit.stops.map((s) => s.color);
  const selectedColor = colors[sel] ?? "#ff6f91";
  const suggestions = paletteStopSuggestions(palette).slice(0, 6);
  const barRef = useRef<HTMLDivElement>(null);

  return (
    <div className="space-y-3" data-testid="gradient-editor">
      {/* Mode selector: Linear / Radial / Conic / Mesh */}
      <div className="grid grid-cols-4 gap-1 rounded-xl p-0.5 border" style={{ background: "var(--sc-well)", borderColor: "var(--sc-line)" }}>
        {GRADIENT_TYPES.map((t) => {
          const active = fill.kind === t.id || (fill.kind !== "auto" && edit.type === t.id);
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setType(t.id)}
              className="py-1 rounded-lg text-[11px] font-semibold transition-colors"
              style={{
                background: active ? "var(--sc-surface)" : "transparent",
                color: active ? "var(--sc-ink)" : "var(--sc-ink-2)",
                boxShadow: active ? "var(--sc-shadow-raised)" : "none",
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Angle Dial + Draggable Gradient Stop Bar (or Mesh point swatches) */}
      <div className="flex items-center gap-3">
        {(edit.type === "linear" || edit.type === "conic") && !mesh && (
          <AngleDial value={edit.angle} onChange={(a) => writeEdit({ ...edit, angle: a }, "angle")} />
        )}

        <div className="flex-1 min-w-0 space-y-2">
          {mesh ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {colors.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setSel(i)}
                  className="w-6 h-6 rounded-full border transition-transform"
                  style={{
                    background: c,
                    borderColor: sel === i ? "var(--sc-ink)" : "rgba(0,0,0,0.2)",
                    transform: sel === i ? "scale(1.15)" : "scale(1)",
                    boxShadow: sel === i ? "0 0 0 2px var(--sc-accent-soft)" : "none",
                  }}
                  title={`Mesh color ${i + 1}: ${c}`}
                />
              ))}
              <button
                type="button"
                onClick={() => writeFill(shuffleMesh(mesh, Math.floor(Math.random() * 1e9)), "shuffle")}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold border"
                style={{ background: "var(--sc-well)", borderColor: "var(--sc-line)", color: "var(--sc-ink-2)" }}
                title="Randomize mesh color positions"
              >
                <Shuffle size={11} />
                Shuffle
              </button>
            </div>
          ) : (
            <div
              ref={barRef}
              className="relative h-6 rounded-full border cursor-pointer"
              style={{
                background: `linear-gradient(90deg, ${edit.stops.map((s) => `${s.color} ${(s.offset * 100).toFixed(1)}%`).join(", ")})`,
                borderColor: "var(--sc-line-strong)",
              }}
            >
              {edit.stops.map((s, i) => (
                <button
                  key={i}
                  type="button"
                  onPointerDown={(e) => {
                    setSel(i);
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (e.buttons !== 1 || !barRef.current) return;
                    const r = barRef.current.getBoundingClientRect();
                    const raw = (e.clientX - r.left) / Math.max(1, r.width);
                    const lo = i > 0 ? edit.stops[i - 1]!.offset + 0.02 : 0;
                    const hi = i < edit.stops.length - 1 ? edit.stops[i + 1]!.offset - 0.02 : 1;
                    const clamped = Math.round(Math.min(hi, Math.max(lo, raw)) * 1000) / 1000;
                    const stops = edit.stops.map((st, j) => (j === i ? { ...st, offset: clamped } : st));
                    writeFill(
                      edit.type === "linear"
                        ? { kind: "linear", angle: edit.angle, stops }
                        : fromGradientEdit({ ...edit, stops }),
                      `offset${i}`,
                    );
                  }}
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 rounded-full border-2 shadow-sm"
                  style={{
                    left: `${s.offset * 100}%`,
                    background: s.color,
                    borderColor: sel === i ? "#ffffff" : "rgba(255,255,255,0.75)",
                    boxShadow: sel === i ? "0 0 0 2px var(--sc-accent)" : "0 1px 3px rgba(0,0,0,0.4)",
                  }}
                  aria-label={`Color stop ${i + 1}`}
                />
              ))}
            </div>
          )}

          {/* Selected Stop Color Picker + Hex + Add/Remove/Reverse */}
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              value={selectedColor.slice(0, 7)}
              onChange={(e) => setStopColor(sel, e.target.value)}
              className="w-7 h-7 p-0 rounded-lg border cursor-pointer shrink-0"
              style={{ borderColor: "var(--sc-line-strong)" }}
              aria-label={`Pick color ${sel + 1}`}
            />
            <input
              type="text"
              value={selectedColor}
              onChange={(e) => {
                if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(e.target.value.trim())) {
                  setStopColor(sel, e.target.value.trim());
                }
              }}
              className="w-20 rounded-lg border px-2 py-1 mono text-[11px]"
              style={{ background: "var(--sc-well)", borderColor: "var(--sc-line)", color: "var(--sc-ink)" }}
            />
            <div className="flex-1" />
            {!mesh && (
              <button
                type="button"
                onClick={() =>
                  writeEdit(
                    {
                      ...edit,
                      stops: edit.stops
                        .slice()
                        .reverse()
                        .map((st, idx, arr) => ({
                          offset: edit.stops[arr.length - 1 - idx] ? 1 - st.offset : st.offset,
                          color: st.color,
                        })),
                    },
                    "reverse",
                  )
                }
                title="Reverse gradient stops"
                className="icon-btn sm"
              >
                <ArrowLeftRight size={12} />
              </button>
            )}
            <button
              type="button"
              disabled={count <= MIN_STOPS}
              onClick={removeStop}
              title="Remove selected stop"
              className="icon-btn sm"
            >
              <Minus size={12} />
            </button>
            <button
              type="button"
              disabled={count >= MAX_STOPS}
              onClick={addStop}
              title="Add gradient color stop"
              className="icon-btn sm"
            >
              <Plus size={12} />
            </button>
          </div>
        </div>
      </div>

      {/* Screenshot Color Suggestions */}
      {suggestions.length > 0 && (
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-medium shrink-0" style={{ color: "var(--sc-ink-3)" }}>
            From shot:
          </span>
          <div className="flex flex-wrap gap-1">
            {suggestions.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setStopColor(sel, c)}
                className="w-4 h-4 rounded-full border border-black/15 transition-transform hover:scale-110"
                style={{ background: c }}
                title={`Apply ${c} to stop ${sel + 1}`}
              />
            ))}
          </div>
        </div>
      )}

      {/* OKLCH Hue Shift */}
      <CandySlider
        label="Hue Shift"
        value={hue}
        min={-180}
        max={180}
        step={5}
        unit="°"
        onChange={(v) => {
          if (!hueBaseRef.current) hueBaseRef.current = concrete;
          setHue(v);
          const next = hueShiftFill(hueBaseRef.current, v);
          ownRef.current = next;
          writeFill(next, "hue");
        }}
      />
    </div>
  );
}
