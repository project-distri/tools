/**
 * Interactive 2D Tilt Joystick & Miniature 3x3 Snap / Tilt Stage Preview
 * Adapted from Screenshot Studio `tilt-joystick.tsx` & `RightSettingsPanel.tsx`
 * (Apache 2.0 License), styled cleanly in ShotCandy's tactile stone-well UI.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";

export interface TiltJoystickProps {
  rotateX: number;
  rotateY: number;
  onChange: (rotateX: number, rotateY: number) => void;
  onReset: () => void;
  maxAngle?: number;
  size?: number;
}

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

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (e: PointerEvent) => {
      e.preventDefault();
      updateFromClient(e.clientX, e.clientY);
    };
    const handleUp = () => setDragging(false);
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
  }, [dragging, updateFromClient]);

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

export interface TransformPreviewProps {
  rotateX: number;
  rotateY: number;
  rotateZ: number;
  perspective: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  onChangeTilt: (rotateX: number, rotateY: number) => void;
  onChangeOffset: (offsetX: number, offsetY: number) => void;
}

/**
 * Interactive 2D/3D Miniature Stage Box:
 * Switch between **Snap Offset (3×3 Magnetic Grid)** and **Direct 3D Tilt** drag.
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

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      e.preventDefault();
      handleMove(e.clientX, e.clientY);
    };
    const onUp = () => {
      setDragging(false);
      setSnappedKey(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dragging, handleMove]);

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
            <span className="w-1 h-1 rounded-full bg-rose-400" />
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
