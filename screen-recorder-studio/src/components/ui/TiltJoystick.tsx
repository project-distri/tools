/**
 * @module components/ui/TiltJoystick
 *
 * Interactive 2D Tilt Joystick & Miniature CSS-3D Card Preview modeled directly after
 * DistriDash Screenshot Beautifier (`TiltJoystick` + `TransformPreview`), aligned 1:1 with
 * `computeProjectedFootageQuad` in the WebGPU / WebGL2 compositor pipeline.
 */
import { RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

function useCoalescedPointerDrag(
  dragging: boolean,
  onMoveClient: (clientX: number, clientY: number) => void,
  onEnd: () => void
): void {
  const moveRef = useRef(onMoveClient);
  moveRef.current = onMoveClient;
  const endRef = useRef(onEnd);
  endRef.current = onEnd;

  useEffect(() => {
    if (!dragging) return undefined;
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
    };
  }, [dragging]);
}

export interface TiltJoystickProps {
  tiltXDeg: number;
  tiltYDeg: number;
  onChange: (nextX: number, nextY: number, dragging: boolean) => void;
  onReset: () => void;
  maxAngle?: number;
  size?: number;
}

/**
 * Circular tactile 2D joystick pad controlling 3D orbit pitch (`tiltXDeg`) and yaw (`tiltYDeg`).
 * Dragging rightward turns the card toward the right (`tiltYDeg < 0`), and dragging upward leans
 * the top edge back (`tiltXDeg < 0`), matching the WebGPU/WebGL2 homography stage 1:1.
 */
export function TiltJoystick({
  tiltXDeg,
  tiltYDeg,
  onChange,
  onReset,
  maxAngle = 25,
  size = 104,
}: TiltJoystickProps) {
  const padRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const radius = size / 2 - 12;
  const knobX = Math.max(-radius, Math.min(radius, (-tiltYDeg / maxAngle) * radius));
  const knobY = Math.max(-radius, Math.min(radius, (tiltXDeg / maxAngle) * radius));

  const updateFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = padRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > radius) {
        dx = (dx / dist) * radius;
        dy = (dy / dist) * radius;
      }
      const nextY = -Math.round((dx / radius) * maxAngle);
      const nextX = Math.round((dy / radius) * maxAngle);
      onChange(nextX, nextY, true);
    },
    [maxAngle, onChange, radius]
  );

  useCoalescedPointerDrag(dragging, updateFromClient, () => {
    setDragging(false);
    onChange(tiltXDeg, tiltYDeg, false);
  });

  const isTilted = tiltXDeg !== 0 || tiltYDeg !== 0;

  return (
    <div className="flex flex-col items-center gap-1.5 select-none">
      <div
        ref={padRef}
        role="slider"
        tabIndex={0}
        aria-label="3D Tilt Joystick"
        aria-valuetext={`Pitch ${Math.round(tiltXDeg)} degrees, Yaw ${Math.round(tiltYDeg)} degrees`}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setDragging(true);
          updateFromClient(e.clientX, e.clientY);
        }}
        onDoubleClick={onReset}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 5 : 2;
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            onChange(tiltXDeg, Math.min(maxAngle, tiltYDeg + step), false);
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            onChange(tiltXDeg, Math.max(-maxAngle, tiltYDeg - step), false);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            onChange(Math.max(-maxAngle, tiltXDeg - step), tiltYDeg, false);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            onChange(Math.min(maxAngle, tiltXDeg + step), tiltYDeg, false);
          } else if (e.key === "0" || e.key === "Escape") {
            e.preventDefault();
            onReset();
          }
        }}
        className="relative flex touch-none items-center justify-center rounded-full outline-none focus-visible:ring-2"
        style={{
          width: size,
          height: size,
          cursor: dragging ? "grabbing" : "grab",
          background: "var(--rs-well)",
          boxShadow: "var(--rs-shadow-well)",
          border: "1px solid var(--rs-border)",
        }}
        title="Drag to tilt in 3D • Double-click to level"
      >
        <div
          className="pointer-events-none absolute inset-3 rounded-full"
          style={{ border: "1px dashed var(--rs-border)" }}
        />
        <div
          className="pointer-events-none absolute inset-x-3 h-px"
          style={{ background: "var(--rs-border)" }}
        />
        <div
          className="pointer-events-none absolute inset-y-3 w-px"
          style={{ background: "var(--rs-border)" }}
        />
        <div
          className="pointer-events-none h-1.5 w-1.5 rounded-full"
          style={{ background: isTilted ? "var(--rs-ink-4)" : "var(--rs-accent)" }}
        />

        {isTilted && (
          <svg
            width={size}
            height={size}
            viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
            className="pointer-events-none absolute inset-0"
          >
            <line
              x1={0}
              y1={0}
              x2={knobX}
              y2={knobY}
              stroke="var(--rs-accent)"
              strokeWidth={1.6}
              strokeOpacity={0.55}
              strokeLinecap="round"
            />
          </svg>
        )}

        <div
          className="pointer-events-none absolute flex h-5 w-5 items-center justify-center rounded-full"
          style={{
            transform: `translate(${knobX}px, ${knobY}px)`,
            transition: dragging ? "none" : "transform 120ms ease-out",
            background: "var(--rs-grad-knob)",
            boxShadow: "var(--rs-shadow-knob)",
            border: "1px solid var(--rs-border-strong)",
          }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ background: isTilted ? "var(--rs-accent)" : "var(--rs-ink-3)" }}
          />
        </div>
      </div>

      <div
        className="flex items-center gap-2 font-mono text-[10px]"
        style={{ color: "var(--rs-ink-3)" }}
      >
        <span>X:{Math.round(tiltXDeg)}°</span>
        <span>Y:{Math.round(tiltYDeg)}°</span>
        {isTilted && (
          <button
            type="button"
            onClick={onReset}
            className="rounded p-0.5 hover:opacity-80"
            style={{ color: "var(--rs-accent-text)" }}
            title="Reset Joystick"
            aria-label="Reset Joystick"
          >
            <RotateCcw size={10} />
          </button>
        )}
      </div>
    </div>
  );
}

const GUIDE_DOTS: readonly { x: number; y: number }[] = [
  { x: -0.22, y: -0.22 },
  { x: 0, y: -0.22 },
  { x: 0.22, y: -0.22 },
  { x: -0.22, y: 0 },
  { x: 0, y: 0 },
  { x: 0.22, y: 0 },
  { x: -0.22, y: 0.22 },
  { x: 0, y: 0.22 },
  { x: 0.22, y: 0.22 },
];

/**
 * Interactive miniature CSS-3D window stage card matching Screenshot Beautifier's
 * `TransformPreview`: renders a crisp elevated macOS frame card inside real CSS
 * perspective (`260px`) and lets you drag directly on the card box to orbit X/Y pitch/yaw.
 */
export function TiltStagePreview({
  tiltXDeg,
  tiltYDeg,
  maxAngle = 25,
  onChange,
  onReset,
}: {
  tiltXDeg: number;
  tiltYDeg: number;
  maxAngle?: number;
  onChange: (nextX: number, nextY: number, dragging: boolean) => void;
  onReset: () => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef({ clientX: 0, clientY: 0, rX: 0, rY: 0 });

  const handleMove = useCallback(
    (clientX: number, clientY: number) => {
      const box = boxRef.current;
      if (!box) return;
      const rect = box.getBoundingClientRect();
      const dxNorm = (clientX - startRef.current.clientX) / Math.max(1, rect.width);
      const dyNorm = (clientY - startRef.current.clientY) / Math.max(1, rect.height);
      const nextY = Math.max(
        -maxAngle,
        Math.min(maxAngle, Math.round(startRef.current.rY - dxNorm * 65))
      );
      const nextX = Math.max(
        -maxAngle,
        Math.min(maxAngle, Math.round(startRef.current.rX + dyNorm * 65))
      );
      onChange(nextX, nextY, true);
    },
    [maxAngle, onChange]
  );

  useCoalescedPointerDrag(dragging, handleMove, () => {
    setDragging(false);
    onChange(tiltXDeg, tiltYDeg, false);
  });

  const isTilted = tiltXDeg !== 0 || tiltYDeg !== 0;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 select-none">
      <div
        ref={boxRef}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          startRef.current = {
            clientX: e.clientX,
            clientY: e.clientY,
            rX: tiltXDeg,
            rY: tiltYDeg,
          };
          setDragging(true);
        }}
        onDoubleClick={onReset}
        className="relative flex h-[104px] w-full touch-none items-center justify-center overflow-hidden rounded-xl"
        style={{
          cursor: dragging ? "grabbing" : "grab",
          background: "linear-gradient(145deg, var(--rs-well), var(--rs-paper))",
          border: "1px solid var(--rs-border)",
          boxShadow: "var(--rs-shadow-well)",
          perspective: "260px",
        }}
        title="Drag 3D stage preview to orbit • Double-click to level"
      >
        {GUIDE_DOTS.map((pt) => (
          <span
            key={`${pt.x},${pt.y}`}
            className="pointer-events-none absolute h-1 w-1 rounded-full"
            style={{
              left: `${50 + pt.x * 110}%`,
              top: `${50 + pt.y * 110}%`,
              transform: "translate(-50%, -50%)",
              background: "var(--rs-ink-4)",
              opacity: 0.35,
            }}
          />
        ))}

        {/* Miniature CSS-3D Window Frame Card matching GPU projection 1:1 */}
        <div
          className="pointer-events-none flex h-10 w-16 flex-col justify-between rounded-[6px] p-1.5"
          style={{
            background: "var(--rs-surface)",
            border: isTilted ? "1px solid var(--rs-accent)" : "1px solid var(--rs-border-strong)",
            boxShadow: "var(--rs-shadow-card-sm)",
            transform: `rotateX(${-tiltXDeg}deg) rotateY(${-tiltYDeg}deg)`,
            transition: dragging ? "none" : "transform 130ms ease-out",
          }}
        >
          <div className="flex items-center justify-between">
            <div className="flex gap-0.5">
              <span className="h-1 w-1 rounded-full bg-indigo-400" />
              <span className="h-1 w-1 rounded-full bg-amber-400" />
              <span className="h-1 w-1 rounded-full bg-emerald-400" />
            </div>
            <span
              className="h-1 w-4 rounded-full"
              style={{ background: isTilted ? "var(--rs-accent)" : "var(--rs-ink-4)", opacity: 0.6 }}
            />
          </div>
          <div
            className="h-2.5 w-full rounded-[3px]"
            style={{
              background: isTilted
                ? "linear-gradient(90deg, var(--rs-accent-soft), rgba(99,102,241,0.32))"
                : "var(--rs-well)",
            }}
          />
        </div>
      </div>

      <div className="text-center text-[10px] font-medium" style={{ color: "var(--rs-ink-3)" }}>
        Drag Card to Orbit
      </div>
    </div>
  );
}
