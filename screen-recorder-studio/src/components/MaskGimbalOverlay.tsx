/**
 * @module components/MaskGimbalOverlay
 *
 * Interactive 4-corner perspective gimbal rendered directly inside projectively transformed
 * footage space using `footagePoint` and `footageAt` (`maskHomography.ts`). Supports moving
 * and dragging individual corner handles cleanly even when the footage is zoomed and 3D-tilted.
 */
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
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
      latestQuad: readonly [Point2D, Point2D, Point2D, Point2D];
    }
  | {
      maskId: string;
      kind: "corner";
      cornerIndex: 0 | 1 | 2 | 3;
      latestQuad: readonly [Point2D, Point2D, Point2D, Point2D];
    };

function isConvexClockwiseQuad(pts: readonly [Point2D, Point2D, Point2D, Point2D]): boolean {
  const minEdgeSq = 0.018 * 0.018;
  for (let i = 0; i < 4; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % 4]!;
    const c = pts[(i + 2) % 4]!;
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    if (abx * abx + aby * aby < minEdgeSq) return false;
    const bcx = c.x - b.x;
    const bcy = c.y - b.y;
    // Screen coordinates have +Y downward: clockwise winding requires strictly positive 2D cross product.
    const cross = abx * bcy - aby * bcx;
    if (cross <= 1e-4) return false;
  }
  return true;
}

/** Stage overlay exposing interactive 4-corner perspective drag handles for the active privacy mask. */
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
  const latestUpdateRef = useRef(onUpdateMaskQuad);
  latestUpdateRef.current = onUpdateMaskQuad;

  const visibleMasks = masks.filter((m) => timeMs >= m.startMs && timeMs <= m.endMs);

  // Flush final non-coalesced snapshot if component unmounts or mask leaves playhead range mid-drag.
  useEffect(() => {
    const active = dragRef.current;
    if (!active) return;
    const stillVisible = visibleMasks.some((m) => m.id === active.maskId);
    if (!stillVisible) {
      latestUpdateRef.current(active.maskId, active.latestQuad, false);
      dragRef.current = null;
    }
  }, [visibleMasks]);

  useEffect(
    () => () => {
      const active = dragRef.current;
      if (active) {
        latestUpdateRef.current(active.maskId, active.latestQuad, false);
        dragRef.current = null;
      }
    },
    []
  );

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
    const mask = masks.find((m) => m.id === drag.maskId);
    if (!mask) return;
    const [sx, sy] = clientToSourceUv(e);

    if (drag.kind === "move") {
      let minX = 1;
      let maxX = 0;
      let minY = 1;
      let maxY = 0;
      for (const p of drag.originQuad) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      const dx = Math.max(-minX, Math.min(1 - maxX, sx - drag.startUv[0]));
      const dy = Math.max(-minY, Math.min(1 - maxY, sy - drag.startUv[1]));
      const next = drag.originQuad.map((p) => ({
        x: p.x + dx,
        y: p.y + dy,
      })) as unknown as [Point2D, Point2D, Point2D, Point2D];
      drag.latestQuad = next;
      onUpdateMaskQuad(mask.id, next, true);
    } else {
      const next = mask.quad.map((p) => ({ ...p })) as [Point2D, Point2D, Point2D, Point2D];
      next[drag.cornerIndex] = {
        x: Math.max(0, Math.min(1, sx)),
        y: Math.max(0, Math.min(1, sy)),
      };
      if (isConvexClockwiseQuad(next)) {
        drag.latestQuad = next;
        onUpdateMaskQuad(mask.id, next, true);
      }
    }
  };

  const handlePointerUp = () => {
    if (!dragRef.current) return;
    const active = dragRef.current;
    dragRef.current = null;
    const mask = masks.find((m) => m.id === active.maskId);
    onUpdateMaskQuad(active.maskId, active.latestQuad ?? mask?.quad ?? [], false);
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
                  latestQuad: mask.quad,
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
                      latestQuad: mask.quad,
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
