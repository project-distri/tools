/**
 * @module components/MaskGimbalOverlay
 *
 * Interactive 4-corner perspective gimbal rendered directly inside projectively transformed
 * footage space using `footagePoint` and `footageAt` (`maskHomography.ts`). Supports moving
 * and dragging individual corner handles cleanly even when the footage is zoomed and 3D-tilted.
 */
import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import {
  footageAt,
  footagePoint,
  type FootageQuad,
} from "../compositor/maskHomography";
import type { SegmentBounds } from "../physics/cameraMath";
import type { MaskRegion, Point2D } from "../schema/project";

interface MaskGimbalOverlayProps {
  masks: readonly MaskRegion[];
  selectedMaskId: string | null;
  timeMs: number;
  cardQuad: FootageQuad;
  zoomBounds: SegmentBounds;
  onSelectMask: (id: string) => void;
  onUpdateMaskQuad: (
    id: string,
    quad: readonly [Point2D, Point2D, Point2D, Point2D],
    coalesce: boolean
  ) => void;
}

type DragState =
  | {
      maskId: string;
      kind: "move";
      startUv: [number, number];
      originQuad: readonly [Point2D, Point2D, Point2D, Point2D];
    }
  | {
      maskId: string;
      kind: "corner";
      cornerIndex: 0 | 1 | 2 | 3;
    };

export function MaskGimbalOverlay({
  masks,
  selectedMaskId,
  timeMs,
  cardQuad,
  zoomBounds,
  onSelectMask,
  onUpdateMaskQuad,
}: MaskGimbalOverlayProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<DragState | null>(null);

  const visibleMasks = masks.filter((m) => timeMs >= m.startMs && timeMs <= m.endMs);
  if (visibleMasks.length === 0) return null;

  const spanX = Math.max(1e-4, zoomBounds.bottomRight.x - zoomBounds.topLeft.x);
  const spanY = Math.max(1e-4, zoomBounds.bottomRight.y - zoomBounds.topLeft.y);
  const u0 = -zoomBounds.topLeft.x / spanX;
  const v0 = -zoomBounds.topLeft.y / spanY;
  const u1 = (1 - zoomBounds.topLeft.x) / spanX;
  const v1 = (1 - zoomBounds.topLeft.y) / spanY;

  const srcToStage = (sx: number, sy: number): [number, number] => {
    const cu = (sx - u0) / Math.max(1e-4, u1 - u0);
    const cv = (sy - v0) / Math.max(1e-4, v1 - v0);
    const [x, y] = footagePoint(cardQuad, cu, cv);
    return [x * 1000, y * 1000];
  };

  const clientToSourceUv = (e: ReactPointerEvent): [number, number] => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return [0.5, 0.5];
    const stageX = (e.clientX - rect.left) / rect.width;
    const stageY = (e.clientY - rect.top) / rect.height;
    const [cu, cv] = footageAt(cardQuad, stageX, stageY);
    return [
      Math.max(0, Math.min(1, u0 + cu * (u1 - u0))),
      Math.max(0, Math.min(1, v0 + cv * (v1 - v0))),
    ];
  };

  const handlePointerMove = (e: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const mask = visibleMasks.find((m) => m.id === drag.maskId);
    if (!mask) return;
    const [sx, sy] = clientToSourceUv(e);

    if (drag.kind === "move") {
      const dx = sx - drag.startUv[0];
      const dy = sy - drag.startUv[1];
      const next = drag.originQuad.map((p) => ({
        x: Math.max(0, Math.min(1, p.x + dx)),
        y: Math.max(0, Math.min(1, p.y + dy)),
      })) as unknown as [Point2D, Point2D, Point2D, Point2D];
      onUpdateMaskQuad(mask.id, next, true);
    } else {
      const next = [...mask.quad] as [Point2D, Point2D, Point2D, Point2D];
      next[drag.cornerIndex] = { x: sx, y: sy };
      onUpdateMaskQuad(mask.id, next, true);
    }
  };

  const handlePointerUp = () => {
    if (!dragRef.current) return;
    const mask = visibleMasks.find((m) => m.id === dragRef.current!.maskId);
    if (mask) {
      onUpdateMaskQuad(mask.id, mask.quad, false);
    }
    dragRef.current = null;
  };

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 z-20 h-full w-full"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {visibleMasks.map((mask) => {
        const pts = mask.quad.map((q) => srcToStage(q.x, q.y));
        const selected = mask.id === selectedMaskId;
        const pointsAttr = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
        return (
          <g key={mask.id} className="pointer-events-auto">
            <polygon
              points={pointsAttr}
              fill="transparent"
              stroke={selected ? "#34d399" : "rgba(255,255,255,0.65)"}
              strokeWidth={selected ? 3 : 2}
              strokeDasharray={selected ? undefined : "6 4"}
              className="cursor-move"
              onClick={(e) => {
                e.stopPropagation();
                onSelectMask(mask.id);
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectMask(mask.id);
                e.currentTarget.setPointerCapture?.(e.pointerId);
                dragRef.current = {
                  maskId: mask.id,
                  kind: "move",
                  startUv: clientToSourceUv(e),
                  originQuad: mask.quad,
                };
              }}
            />
            {selected &&
              pts.map(([cx, cy], idx) => (
                <circle
                  key={idx}
                  cx={cx}
                  cy={cy}
                  r={10}
                  fill="#10b981"
                  stroke="#ffffff"
                  strokeWidth={2.5}
                  className="cursor-grab active:cursor-grabbing"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    dragRef.current = {
                      maskId: mask.id,
                      kind: "corner",
                      cornerIndex: idx as 0 | 1 | 2 | 3,
                    };
                  }}
                />
              ))}
          </g>
        );
      })}
    </svg>
  );
}
