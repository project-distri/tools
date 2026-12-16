/**
 * Interactive 2D Tilt Joystick & Miniature 3x3 Snap / Tilt Stage Preview
 *
 * Architectural Role:
 * Direct-manipulation spatial controls used in the Frame & 3D left-rail tab of
 * DistriDash Screenshot Beautifier. Translates 2D pointer drags and keyboard nudges
 * into `Tilt3D` (`rotateX`, `rotateY`) and `Transform2D` (`offsetX`, `offsetY`) values
 * consumed by the scene projective homography pipeline.
 *
 * Coordinate Conventions:
 * - `rotateX` (pitch): Positive values tilt the top edge away (drag upward = `-dy` -> `+rotateX`).
 * - `rotateY` (yaw): Positive values turn toward the right (drag rightward = `+dx` -> `+rotateY`).
 * - `offsetX` / `offsetY`: Normalized card shifts clamped to `[-0.4, 0.4]`, snapping to a 3x3 grid
 *   at `{-0.18, 0, 0.18}` when within `0.04` normalized units.
 *
 * Primary Exports:
 * - `TiltJoystickProps`, `TiltJoystick`, `TransformPreviewProps`, `TransformPreview`
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { useStudioStore } from "../../state/store";

/**
 * Attaches rAF-coalesced `pointermove`, `pointerup`, and `pointercancel` window listeners
 * while `dragging` is active, keeping `useStudioStore.interacting` enabled for draft rendering.
 */
function useCoalescedDrag(
  dragging: boolean,
  onMoveClient: (clientX: number, clientY: number) => void,
  onEnd: () => void,
): void {
  const moveRef = useRef(onMoveClient);
  moveRef.current = onMoveClient;
  const endRef = useRef(onEnd);
  endRef.current = onEnd;

  useEffect(() => {
    if (!dragging) return;
    useStudioStore.getState().setInteracting(true);
    let rafId: number | null = null;
    let pendingPt: { x: number; y: number } | null = null;

    const flushPending = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      const pt = pendingPt;
      pendingPt = null;
      if (pt) moveRef.current(pt.x, pt.y);
    };

    const handleMove = (e: PointerEvent) => {
      e.preventDefault();
      pendingPt = { x: e.clientX, y: e.clientY };
      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          const pt = pendingPt;
          pendingPt = null;
          if (pt) moveRef.current(pt.x, pt.y);
        });
      }
    };

    const handleUp = () => {
      flushPending();
      useStudioStore.getState().setInteracting(false);
      endRef.current();
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      useStudioStore.getState().setInteracting(false);
    };
  }, [dragging]);
}

/**
 * Props accepted by the circular `TiltJoystick` control.
 */
export interface TiltJoystickProps {
  /** Current 3D pitch angle in degrees. */
  rotateX: number;
  /** Current 3D yaw angle in degrees. */
  rotateY: number;
  /** Callback fired on drag or arrow-key changes with rounded `(rotateX, rotateY)` degrees. */
  onChange: (rotateX: number, rotateY: number) => void;
  /** Callback fired on double-click, `0`/`Escape`, or clicking the reset button. */
  onReset: () => void;
  /** Maximum angular deflection in degrees along either axis (default `35`). */
  maxAngle?: number;
  /** Circular pad diameter in CSS pixels (default `112`). */
  size?: number;
}

/**
 * Circular tactile 2D joystick pad controlling 3D pitch (`rotateX`) and yaw (`rotateY`).
 * Clamps pointer travel to a circular travel radius (`size / 2 - 12`) and draws a live vector line.
 */
export function TiltJoystick({
  rotateX,
  rotateY,
  onChange,
  onReset,
  maxAngle = 35,
  size = 112,
}: TiltJoystickProps) {
  const padRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const radius = size / 2 - 12;
  const knobX = Math.max(-radius, Math.min(radius, (rotateY / maxAngle) * radius));
  // Invert vertical axis so positive pitch (`rotateX > 0`) maps upward on the pad.
  const knobY = Math.max(-radius, Math.min(radius, (-rotateX / maxAngle) * radius));

  const updateFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = padRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      // Project points outside the circular boundary back onto the pad perimeter.
      const dist = Math.hypot(dx, dy);
      if (dist > radius) {
        dx = (dx / dist) * radius;
        dy = (dy / dist) * radius;
      }
      const nextY = Math.round((dx / radius) * maxAngle);
      const nextX = Math.round((-dy / radius) * maxAngle);
      onChange(nextX, nextY);
    },
    [maxAngle, onChange, radius],
  );

  useCoalescedDrag(dragging, updateFromClient, () => setDragging(false));

  const isTilted = rotateX !== 0 || rotateY !== 0;

  return (
    <div className="flex flex-col items-center gap-1.5 select-none">
      <div
        ref={padRef}
        role="slider"
        tabIndex={0}
        aria-label="3D Tilt Joystick"
        aria-valuetext={`Pitch ${rotateX} degrees, Yaw ${rotateY} degrees`}
        onPointerDown={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
          useStudioStore.getState().setInteracting(true);
          setDragging(true);
          updateFromClient(e.clientX, e.clientY);
        }}
        onDoubleClick={onReset}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 5 : 2;
          if (e.key === "ArrowLeft") onChange(rotateX, Math.max(-maxAngle, rotateY - step));
          if (e.key === "ArrowRight") onChange(rotateX, Math.min(maxAngle, rotateY + step));
          if (e.key === "ArrowUp") onChange(Math.min(maxAngle, rotateX + step), rotateY);
          if (e.key === "ArrowDown") onChange(Math.max(-maxAngle, rotateX - step), rotateY);
          if (e.key === "0" || e.key === "Escape") onReset();
        }}
        className="relative rounded-full flex items-center justify-center touch-none outline-none focus-visible:ring-2"
        style={{
          width: size,
          height: size,
          cursor: dragging ? "grabbing" : "grab",
          background: "var(--sc-well)",
          boxShadow: "var(--sc-shadow-well)",
          border: "1px solid var(--sc-line)",
        }}
        title="Drag to tilt in 3D • Double-click to level"
      >
        {/* Inner Concentric Track */}
        <div
          className="absolute inset-3 rounded-full pointer-events-none"
          style={{
            border: "1px dashed var(--sc-line)",
          }}
        />
        {/* Crosshair Axes */}
        <div
          className="absolute inset-x-3 h-px pointer-events-none"
          style={{ background: "var(--sc-line)" }}
        />
        <div
          className="absolute inset-y-3 w-px pointer-events-none"
          style={{ background: "var(--sc-line)" }}
        />
        {/* Origin Detent */}
        <div
          className="w-1.5 h-1.5 rounded-full pointer-events-none"
          style={{ background: isTilted ? "var(--sc-ink-4)" : "var(--sc-accent)" }}
        />

        {/* Vector Line from Center to Knob */}
        {isTilted && (
          <svg
            width={size}
            height={size}
            viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
            className="absolute inset-0 pointer-events-none"
          >
            <line
              x1={0}
              y1={0}
              x2={knobX}
              y2={knobY}
              stroke="var(--sc-accent)"
              strokeWidth={1.6}
              strokeOpacity={0.55}
              strokeLinecap="round"
            />
          </svg>
        )}

        {/* Tactile Stone Knob */}
        <div
          className="absolute w-5 h-5 rounded-full pointer-events-none flex items-center justify-center"
          style={{
            transform: `translate(${knobX}px, ${knobY}px)`,
            transition: dragging ? "none" : "transform 120ms ease-out",
            background: "var(--sc-grad-knob)",
            boxShadow: "var(--sc-shadow-knob)",
            border: "1px solid var(--sc-line-strong)",
          }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ background: isTilted ? "var(--sc-accent)" : "var(--sc-ink-3)" }}
          />
        </div>
      </div>

      <div className="flex items-center gap-2 text-[10px] font-mono" style={{ color: "var(--sc-ink-3)" }}>
        <span>X:{rotateX}°</span>
        <span>Y:{rotateY}°</span>
        {isTilted && (
          <button
            type="button"
            onClick={onReset}
            className="p-0.5 rounded hover:opacity-80"
            style={{ color: "var(--sc-accent-text)" }}
            title="Reset Joystick"
          >
            <RotateCcw size={10} />
          </button>
        )}
      </div>
    </div>
  );
}

/** Magnetic 3x3 normalized offset grid targets rendered in `Snap 3×3` mode. */
const SNAP_POINTS: readonly { x: number; y: number }[] = [
  { x: -0.18, y: -0.18 },
  { x: 0, y: -0.18 },
  { x: 0.18, y: -0.18 },
  { x: -0.18, y: 0 },
  { x: 0, y: 0 },
  { x: 0.18, y: 0 },
  { x: -0.18, y: 0.18 },
  { x: 0, y: 0.18 },
  { x: 0.18, y: 0.18 },
];

/**
 * Props accepted by the interactive `TransformPreview` miniature 3D card stage box.
 */
export interface TransformPreviewProps {
  /** Pitch angle in degrees. */
  rotateX: number;
  /** Yaw angle in degrees. */
  rotateY: number;
  /** Roll angle in degrees. */
  rotateZ: number;
  /** Perspective strength factor mapped onto CSS `perspective` for the miniature card. */
  perspective: number;
  /** Normalized horizontal card offset (`-0.4`..`0.4`). */
  offsetX: number;
  /** Normalized vertical card offset (`-0.4`..`0.4`). */
  offsetY: number;
  /** Uniform 2D scale factor applied to the miniature card preview. */
  scale: number;
  /** Callback invoked during `Drag Tilt` mode or double-click reset. */
  onChangeTilt: (rotateX: number, rotateY: number) => void;
  /** Callback invoked during `Snap 3×3` mode or double-click recenter. */
  onChangeOffset: (offsetX: number, offsetY: number) => void;
}

/**
 * Interactive 2D/3D Miniature Stage Box:
 * Switch between **Snap 3×3 (Magnetic Offset Grid)** and **Drag Tilt (3D Pitch/Yaw)** drag.
 * Double-clicking resets the active drag dimension back to origin `(0, 0)`.
 */
export function TransformPreview({
  rotateX,
  rotateY,
  rotateZ,
  perspective,
  offsetX,
  offsetY,
  scale,
  onChangeTilt,
  onChangeOffset,
}: TransformPreviewProps) {
  const [dragMode, setDragMode] = useState<"offset" | "tilt">("offset");
  const [dragging, setDragging] = useState(false);
  const [snappedKey, setSnappedKey] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const startRef = useRef({ clientX: 0, clientY: 0, oX: 0, oY: 0, rX: 0, rY: 0 });

  const handleMove = useCallback(
    (clientX: number, clientY: number) => {
      const box = boxRef.current;
      if (!box) return;
      const rect = box.getBoundingClientRect();
      const dxNorm = (clientX - startRef.current.clientX) / Math.max(1, rect.width);
      const dyNorm = (clientY - startRef.current.clientY) / Math.max(1, rect.height);

      if (dragMode === "offset") {
        let nx = Math.max(-0.4, Math.min(0.4, startRef.current.oX + dxNorm * 0.85));
        let ny = Math.max(-0.4, Math.min(0.4, startRef.current.oY + dyNorm * 0.85));
        // Magnetic snap when dragging within 0.04 normalized units of a 3x3 grid point.
        let hit: string | null = null;
        for (const pt of SNAP_POINTS) {
          if (Math.abs(nx - pt.x) < 0.04 && Math.abs(ny - pt.y) < 0.04) {
            nx = pt.x;
            ny = pt.y;
            hit = `${pt.x},${pt.y}`;
            break;
          }
        }
        setSnappedKey(hit);
        onChangeOffset(Math.round(nx * 100) / 100, Math.round(ny * 100) / 100);
      } else {
        const nextY = Math.max(-40, Math.min(40, Math.round(startRef.current.rY + dxNorm * 75)));
        const nextX = Math.max(-35, Math.min(35, Math.round(startRef.current.rX - dyNorm * 75)));
        onChangeTilt(nextX, nextY);
      }
    },
    [dragMode, onChangeOffset, onChangeTilt],
  );

  useCoalescedDrag(dragging, handleMove, () => {
    setDragging(false);
    setSnappedKey(null);
  });

  return (
    <div className="space-y-1.5 select-none flex-1 min-w-0">
      <div
        className="flex rounded-lg p-0.5 text-[10px] font-semibold"
        style={{ background: "var(--sc-well)", boxShadow: "var(--sc-shadow-well)" }}
      >
        <button
          type="button"
          onClick={() => setDragMode("offset")}
          className="flex-1 py-1 rounded-md transition-all"
          style={{
            background: dragMode === "offset" ? "var(--sc-surface)" : "transparent",
            boxShadow: dragMode === "offset" ? "var(--sc-shadow-raised)" : "none",
            color: dragMode === "offset" ? "var(--sc-ink)" : "var(--sc-ink-3)",
          }}
        >
          Snap 3×3
        </button>
        <button
          type="button"
          onClick={() => setDragMode("tilt")}
          className="flex-1 py-1 rounded-md transition-all"
          style={{
            background: dragMode === "tilt" ? "var(--sc-surface)" : "transparent",
            boxShadow: dragMode === "tilt" ? "var(--sc-shadow-raised)" : "none",
            color: dragMode === "tilt" ? "var(--sc-ink)" : "var(--sc-ink-3)",
          }}
        >
          Drag Tilt
        </button>
      </div>

      <div
        ref={boxRef}
        onPointerDown={(e) => {
          e.preventDefault();
          startRef.current = {
            clientX: e.clientX,
            clientY: e.clientY,
            oX: offsetX,
            oY: offsetY,
            rX: rotateX,
            rY: rotateY,
          };
          useStudioStore.getState().setInteracting(true);
          setDragging(true);
        }}
        onDoubleClick={() => {
          if (dragMode === "offset") onChangeOffset(0, 0);
          else onChangeTilt(0, 0);
        }}
        className="relative w-full h-[94px] rounded-xl overflow-hidden touch-none flex items-center justify-center"
        style={{
          cursor: dragging ? "grabbing" : "grab",
          background: "linear-gradient(145deg, var(--sc-well), var(--sc-bg))",
          border: "1px solid var(--sc-line)",
          boxShadow: "var(--sc-shadow-well)",
          perspective: `${Math.round(perspective * 110)}px`,
        }}
        title={
          dragMode === "offset"
            ? "Drag card with magnetic 3×3 grid snap • Double-click to center"
            : "Drag to adjust 3D pitch & yaw • Double-click to level"
        }
      >
        {/* 3x3 Snap Grid Guide Dots */}
        {dragMode === "offset" &&
          SNAP_POINTS.map((pt) => {
            const key = `${pt.x},${pt.y}`;
            const isActive = snappedKey === key || (Math.abs(offsetX - pt.x) < 0.01 && Math.abs(offsetY - pt.y) < 0.01);
            return (
              <span
                key={key}
                className="absolute w-1.5 h-1.5 rounded-full pointer-events-none transition-transform"
                style={{
                  left: `${50 + pt.x * 110}%`,
                  top: `${50 + pt.y * 110}%`,
                  transform: `translate(-50%, -50%) scale(${isActive ? 1.45 : 1})`,
                  background: isActive ? "var(--sc-accent)" : "var(--sc-ink-4)",
                  opacity: isActive ? 0.95 : 0.45,
                }}
              />
            );
          })}

        {/* Miniature 3D Card Representation */}
        <div
          className="w-14 h-9 rounded-md pointer-events-none flex flex-col justify-between p-1"
          style={{
            background: "var(--sc-surface)",
            border: "1px solid var(--sc-accent)",
            boxShadow: "var(--sc-shadow-card-sm)",
            transform: `translate(${offsetX * 95}px, ${offsetY * 60}px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) rotateZ(${rotateZ}deg) scale(${scale})`,
            transition: dragging ? "none" : "transform 130ms ease-out",
          }}
        >
          <div className="flex gap-0.5">
            <span className="w-1 h-1 rounded-full bg-indigo-400" />
            <span className="w-1 h-1 rounded-full bg-amber-400" />
            <span className="w-1 h-1 rounded-full bg-emerald-400" />
          </div>
          <div
            className="h-2 w-full rounded-[2px]"
            style={{ background: "var(--sc-accent-soft)" }}
          />
        </div>
      </div>
    </div>
  );
}
