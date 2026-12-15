/**
 * @file Interactive Multi-Screen Stage Overlay (`ScreensLayer.tsx`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Provides direct-manipulation hit-testing and visual slot feedback over multi-screen
 *   group compositions on the central Stage. Lets users click empty dashed placeholder
 *   slots to upload screenshots, drop image files directly onto any card slot, or drag
 *   one card onto another on the Stage to swap their slot positions.
 *
 * Architectural Pipeline Position:
 *   Rendered inside `StageShell` above the Canvas 2D surface and below `AnnotationLayer`.
 *   Reads computed perspective/rotated slot quads via `slotRects` and `slotAt` from
 *   `engine/render/render`, and dispatches `fillGroupSlot` / `swapGroupSlots` to `useStudioStore`.
 *
 * Coordinate Systems & Invariants:
 *   - `slotRects` returns bounding quads in unscaled logical canvas units; `polyPoints`
 *     multiplies each vertex by `scale` (`effectiveZoom`) to align the SVG overlay.
 *   - `clientToCanvasUnits` converts DOM client coordinates back to logical canvas units
 *     before invoking `slotAt` hit-testing.
 *   - The hit layer activates `pointer-events-auto` only when `activeTool === "select"` so
 *     annotation drawing tools pass uninterrupted to `AnnotationLayer`.
 *
 * Primary Exports:
 *   - `ScreensLayer`: SVG slot-outline and interactive pointer/DnD overlay component.
 */
import { useMemo, useRef, useState } from "react";
import type { Point } from "../../engine/math/geometry";
import { activeLayout } from "../../engine/scene/layouts";
import { slotAt, slotRects, type SlotRect } from "../../engine/render/render";
import { getEngineAssetResolver } from "../../state/assets";
import { useStudioStore } from "../../state/store";

/** Formats a 4-vertex quad into an SVG `<polygon points>` attribute scaled to CSS pixels. */
function polyPoints(quad: readonly Point[], scale: number): string {
  return quad.map((p) => `${(p.x * scale).toFixed(1)},${(p.y * scale).toFixed(1)}`).join(" ");
}

/**
 * Interactive stage overlay for multi-screen slot uploads, drag swaps, and file drops.
 *
 * @param props.scale - Current stage viewport zoom factor (`effectiveZoom`).
 * @param props.width - Scaled canvas CSS width in pixels.
 * @param props.height - Scaled canvas CSS height in pixels.
 * @returns SVG + hit-target overlay JSX, or `null` when single-screen mode is active.
 */
export function ScreensLayer({
  scale,
  width,
  height,
}: {
  scale: number;
  width: number;
  height: number;
}) {
  const scene = useStudioStore((s) => s.scene);
  const activeTool = useStudioStore((s) => s.activeTool);
  const assetsVersion = useStudioStore((s) => s.assetsVersion);
  const fillGroupSlot = useStudioStore((s) => s.fillGroupSlot);
  const swapGroupSlots = useStudioStore((s) => s.swapGroupSlots);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingSlotRef = useRef<number>(0);

  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);
  const [draggingSlot, setDraggingSlot] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<number | null>(null);

  const isGroup = Boolean(activeLayout(scene));
  const assets = useMemo(() => getEngineAssetResolver(), [assetsVersion]);
  const slots: SlotRect[] = useMemo(() => {
    if (!isGroup) return [];
    return slotRects(scene, assets);
  }, [isGroup, scene, assets]);

  if (!isGroup || slots.length === 0) return null;

  /** Maps DOM pointer coordinates back into unscaled scene canvas units for `slotAt`. */
  const clientToCanvasUnits = (clientX: number, clientY: number, el: Element): Point => {
    const r = el.getBoundingClientRect();
    return {
      x: (clientX - r.left) / Math.max(1e-6, scale),
      y: (clientY - r.top) / Math.max(1e-6, scale),
    };
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void fillGroupSlot(pendingSlotRef.current, f);
          e.target.value = "";
        }}
      />

      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="pointer-events-none absolute inset-0"
      >
        {slots.map((s) => {
          const highlighted =
            dropTarget === s.index ||
            draggingSlot === s.index ||
            (hoveredSlot === s.index && (s.empty || draggingSlot !== null));
          if (!highlighted && !s.empty) return null;
          return (
            <polygon
              key={s.index}
              points={polyPoints(s.quad, scale)}
              fill={
                dropTarget === s.index
                  ? "rgba(255, 92, 138, 0.16)"
                  : hoveredSlot === s.index
                    ? "rgba(255, 92, 138, 0.08)"
                    : "transparent"
              }
              stroke={
                dropTarget === s.index || hoveredSlot === s.index
                  ? "rgba(255, 92, 138, 0.85)"
                  : "rgba(255, 255, 255, 0.25)"
              }
              strokeWidth={dropTarget === s.index ? 2.5 : 1.5}
              strokeDasharray={s.empty ? "6 4" : undefined}
            />
          );
        })}
      </svg>

      {/* Interactive hit layer over cards (passes through while drawing annotations) */}
      <div
        className={`absolute inset-0 ${activeTool === "select" ? "pointer-events-auto" : "pointer-events-none"}`}
        onPointerMove={(e) => {
          const pt = clientToCanvasUnits(e.clientX, e.clientY, e.currentTarget);
          const hit = slotAt(scene, assets, pt.x, pt.y);
          setHoveredSlot(hit);
          if (draggingSlot !== null && hit !== null && hit !== draggingSlot) {
            setDropTarget(hit);
          } else if (draggingSlot !== null) {
            setDropTarget(null);
          }
        }}
        onPointerLeave={() => {
          setHoveredSlot(null);
          setDropTarget(null);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || e.altKey) return;
          const pt = clientToCanvasUnits(e.clientX, e.clientY, e.currentTarget);
          const hit = slotAt(scene, assets, pt.x, pt.y);
          if (hit === null) return;
          const slot = slots.find((s) => s.index === hit);
          if (slot?.empty) {
            e.stopPropagation();
            pendingSlotRef.current = hit;
            fileInputRef.current?.click();
            return;
          }
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDraggingSlot(hit);
        }}
        onPointerUp={(e) => {
          if (draggingSlot === null) return;
          const pt = clientToCanvasUnits(e.clientX, e.clientY, e.currentTarget);
          const hit = slotAt(scene, assets, pt.x, pt.y);
          if (hit !== null && hit !== draggingSlot) {
            swapGroupSlots(draggingSlot, hit);
          }
          setDraggingSlot(null);
          setDropTarget(null);
        }}
        onDragOver={(e) => {
          const pt = clientToCanvasUnits(e.clientX, e.clientY, e.currentTarget);
          const hit = slotAt(scene, assets, pt.x, pt.y);
          if (hit !== null) {
            e.preventDefault();
            e.stopPropagation();
            setDropTarget(hit);
          }
        }}
        onDrop={(e) => {
          const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
          if (!files.length) return;
          const pt = clientToCanvasUnits(e.clientX, e.clientY, e.currentTarget);
          const hit = slotAt(scene, assets, pt.x, pt.y);
          if (hit !== null) {
            e.preventDefault();
            e.stopPropagation();
            void fillGroupSlot(hit, files[0]!);
          }
          setDropTarget(null);
        }}
      />
    </>
  );
}
