import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { ANNOTATION_COLORS } from '../data/presets';
import {
  computeDefaultCurvedControl,
  computeStraightMidpoint,
  getQuadraticBezierPoint,
  snapEndpointAngle,
} from '../lib/arrowRenderer';
import { canvasPointToImageNormalized, clampCropRect, imageNormalizedToCanvas } from '../lib/geometry';
import type {
  AnnotationItem,
  ArrowAnnotation,
  CropRect,
  RedactAnnotation,
  RenderLayoutMetrics,
  ToolMode,
} from '../types/studio';

interface AnnotationOverlayProps {
  layout: RenderLayoutMetrics;
  tiltDeg: number;
  toolMode: ToolMode;
  isCropping: boolean;
  draftCrop: CropRect;
  annotations: AnnotationItem[];
  selectedId: string | null;
  magneticX: boolean;
  magneticY: boolean;
  onSelect: (id: string | null) => void;
  onChangeAnnotations: (next: AnnotationItem[], commitHistory?: boolean) => void;
  onChangeCrop: (next: CropRect) => void;
  onFinishDrawTool: () => void;
  onDragMockupStart: (clientX: number, clientY: number) => void;
}

type DragSession =
  | {
      type: 'arrow-handle';
      id: string;
      handle: 'start' | 'control' | 'end';
      initial: ArrowAnnotation;
    }
  | {
      type: 'arrow-move';
      id: string;
      originNorm: { x: number; y: number };
      initial: ArrowAnnotation;
    }
  | {
      type: 'blur-move';
      id: string;
      originNorm: { x: number; y: number };
      initial: RedactAnnotation;
    }
  | {
      type: 'blur-resize';
      id: string;
      corner: 'nw' | 'ne' | 'sw' | 'se';
      initial: RedactAnnotation;
    }
  | {
      type: 'draw-arrow';
      startNorm: { x: number; y: number };
      currentNorm: { x: number; y: number };
      shiftKey: boolean;
    }
  | {
      type: 'draw-blur';
      startNorm: { x: number; y: number };
      currentNorm: { x: number; y: number };
    }
  | {
      type: 'crop-resize';
      corner: 'nw' | 'ne' | 'sw' | 'se' | 'move';
      originNorm: { x: number; y: number };
      initial: CropRect;
    };

export function AnnotationOverlay({
  layout,
  tiltDeg,
  toolMode,
  isCropping,
  draftCrop,
  annotations,
  selectedId,
  magneticX,
  magneticY,
  onSelect,
  onChangeAnnotations,
  onChangeCrop,
  onFinishDrawTool,
  onDragMockupStart,
}: AnnotationOverlayProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<DragSession | null>(null);

  const clientToNorm = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0.5, y: 0.5 };
    const rect = svg.getBoundingClientRect();
    const cx = ((clientX - rect.left) / Math.max(1, rect.width)) * layout.canvasWidth;
    const cy = ((clientY - rect.top) / Math.max(1, rect.height)) * layout.canvasHeight;
    return canvasPointToImageNormalized(cx, cy, layout);
  };

  useEffect(() => {
    if (!drag) return;

    const handleMove = (e: PointerEvent) => {
      const norm = clientToNorm(e.clientX, e.clientY);

      if (drag.type === 'draw-arrow') {
        setDrag((prev) =>
          prev && prev.type === 'draw-arrow'
            ? { ...prev, currentNorm: norm, shiftKey: e.shiftKey }
            : prev
        );
        return;
      }

      if (drag.type === 'draw-blur') {
        setDrag((prev) =>
          prev && prev.type === 'draw-blur' ? { ...prev, currentNorm: norm } : prev
        );
        return;
      }

      if (drag.type === 'crop-resize') {
        const dx = norm.x - drag.originNorm.x;
        const dy = norm.y - drag.originNorm.y;
        const init = drag.initial;

        if (drag.corner === 'move') {
          onChangeCrop(
            clampCropRect({
              x: Math.max(0, Math.min(1 - init.width, init.x + dx)),
              y: Math.max(0, Math.min(1 - init.height, init.y + dy)),
              width: init.width,
              height: init.height,
            })
          );
          return;
        }

        let left = init.x;
        let top = init.y;
        let right = init.x + init.width;
        let bottom = init.y + init.height;

        if (drag.corner.includes('w')) left = Math.max(0, Math.min(right - 0.08, norm.x));
        if (drag.corner.includes('e')) right = Math.min(1, Math.max(left + 0.08, norm.x));
        if (drag.corner.includes('n')) top = Math.max(0, Math.min(bottom - 0.08, norm.y));
        if (drag.corner.includes('s')) bottom = Math.min(1, Math.max(top + 0.08, norm.y));

        onChangeCrop(
          clampCropRect({
            x: left,
            y: top,
            width: right - left,
            height: bottom - top,
          })
        );
        return;
      }

      if (drag.type === 'arrow-handle') {
        const nextList = annotations.map((item) => {
          if (item.id !== drag.id || item.kind !== 'arrow') return item;
          const updated = { ...item };

          if (drag.handle === 'start') {
            const target = e.shiftKey
              ? snapEndpointAngle(updated.endX, updated.endY, norm.x, norm.y)
              : norm;
            const prevStraight =
              Math.hypot(
                drag.initial.controlX - (drag.initial.startX + drag.initial.endX) / 2,
                drag.initial.controlY - (drag.initial.startY + drag.initial.endY) / 2
              ) < 0.015;
            updated.startX = target.x;
            updated.startY = target.y;
            if (prevStraight) {
              const mid = computeStraightMidpoint(updated.startX, updated.startY, updated.endX, updated.endY);
              updated.controlX = mid.controlX;
              updated.controlY = mid.controlY;
            }
          } else if (drag.handle === 'end') {
            const target = e.shiftKey
              ? snapEndpointAngle(updated.startX, updated.startY, norm.x, norm.y)
              : norm;
            const prevStraight =
              Math.hypot(
                drag.initial.controlX - (drag.initial.startX + drag.initial.endX) / 2,
                drag.initial.controlY - (drag.initial.startY + drag.initial.endY) / 2
              ) < 0.015;
            updated.endX = target.x;
            updated.endY = target.y;
            if (prevStraight) {
              const mid = computeStraightMidpoint(updated.startX, updated.startY, updated.endX, updated.endY);
              updated.controlX = mid.controlX;
              updated.controlY = mid.controlY;
            }
          } else {
            updated.controlX = norm.x;
            updated.controlY = norm.y;
          }
          return updated;
        });
        onChangeAnnotations(nextList, false);
        return;
      }

      if (drag.type === 'arrow-move') {
        const dx = norm.x - drag.originNorm.x;
        const dy = norm.y - drag.originNorm.y;
        const nextList = annotations.map((item) => {
          if (item.id !== drag.id || item.kind !== 'arrow') return item;
          return {
            ...item,
            startX: drag.initial.startX + dx,
            startY: drag.initial.startY + dy,
            controlX: drag.initial.controlX + dx,
            controlY: drag.initial.controlY + dy,
            endX: drag.initial.endX + dx,
            endY: drag.initial.endY + dy,
          };
        });
        onChangeAnnotations(nextList, false);
        return;
      }

      if (drag.type === 'blur-move') {
        const dx = norm.x - drag.originNorm.x;
        const dy = norm.y - drag.originNorm.y;
        const nextList = annotations.map((item) => {
          if (item.id !== drag.id || item.kind !== 'blur') return item;
          return {
            ...item,
            x: Math.max(0, Math.min(1 - drag.initial.width, drag.initial.x + dx)),
            y: Math.max(0, Math.min(1 - drag.initial.height, drag.initial.y + dy)),
          };
        });
        onChangeAnnotations(nextList, false);
        return;
      }

      if (drag.type === 'blur-resize') {
        const init = drag.initial;
        let left = init.x;
        let top = init.y;
        let right = init.x + init.width;
        let bottom = init.y + init.height;

        if (drag.corner.includes('w')) left = Math.max(0, Math.min(right - 0.03, norm.x));
        if (drag.corner.includes('e')) right = Math.min(1, Math.max(left + 0.03, norm.x));
        if (drag.corner.includes('n')) top = Math.max(0, Math.min(bottom - 0.03, norm.y));
        if (drag.corner.includes('s')) bottom = Math.min(1, Math.max(top + 0.03, norm.y));

        const nextList = annotations.map((item) => {
          if (item.id !== drag.id || item.kind !== 'blur') return item;
          return {
            ...item,
            x: left,
            y: top,
            width: right - left,
            height: bottom - top,
          };
        });
        onChangeAnnotations(nextList, false);
      }
    };

    const handleUp = () => {
      if (drag.type === 'draw-arrow') {
        const start = drag.startNorm;
        const end = drag.shiftKey
          ? snapEndpointAngle(start.x, start.y, drag.currentNorm.x, drag.currentNorm.y)
          : drag.currentNorm;
        const dist = Math.hypot(
          (end.x - start.x) * layout.imageWidth,
          (end.y - start.y) * layout.imageHeight
        );
        if (dist >= 14) {
          const ctrl = drag.shiftKey
            ? computeStraightMidpoint(start.x, start.y, end.x, end.y)
            : computeDefaultCurvedControl(start.x, start.y, end.x, end.y);
          const created: ArrowAnnotation = {
            id: `arrow-${Date.now().toString(36)}`,
            kind: 'arrow',
            startX: start.x,
            startY: start.y,
            controlX: ctrl.controlX,
            controlY: ctrl.controlY,
            endX: end.x,
            endY: end.y,
            color: '#EF4444',
            strokeWidth: 4,
            dashed: false,
          };
          onChangeAnnotations([...annotations, created], true);
          onSelect(created.id);
          onFinishDrawTool();
        }
      } else if (drag.type === 'draw-blur') {
        const x1 = Math.max(0, Math.min(1, drag.startNorm.x));
        const y1 = Math.max(0, Math.min(1, drag.startNorm.y));
        const x2 = Math.max(0, Math.min(1, drag.currentNorm.x));
        const y2 = Math.max(0, Math.min(1, drag.currentNorm.y));
        const rx = Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.abs(x2 - x1);
        const rh = Math.abs(y2 - y1);
        if (rw * layout.imageWidth >= 14 && rh * layout.imageHeight >= 10) {
          const created: RedactAnnotation = {
            id: `blur-${Date.now().toString(36)}`,
            kind: 'blur',
            x: rx,
            y: ry,
            width: rw,
            height: rh,
            mode: 'frosted',
            color: '#18181B',
          };
          onChangeAnnotations([...annotations, created], true);
          onSelect(created.id);
          onFinishDrawTool();
        }
      } else if (drag.type !== 'crop-resize') {
        onChangeAnnotations(annotations, true);
      }

      setDrag(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [
    drag,
    annotations,
    layout,
    onChangeAnnotations,
    onChangeCrop,
    onSelect,
    onFinishDrawTool,
  ]);

  const frameCenterX = layout.frameX + layout.frameWidth / 2;
  const frameCenterY = layout.frameY + layout.frameHeight / 2;
  const rotateTransform =
    tiltDeg !== 0 ? `rotate(${tiltDeg} ${frameCenterX} ${frameCenterY})` : undefined;

  const selectedItem = annotations.find((item) => item.id === selectedId) ?? null;

  const updateSelected = (patch: Partial<ArrowAnnotation> | Partial<RedactAnnotation>) => {
    if (!selectedItem) return;
    const next = annotations.map((item) =>
      item.id === selectedItem.id ? ({ ...item, ...patch } as AnnotationItem) : item
    );
    onChangeAnnotations(next, true);
  };

  const deleteSelected = () => {
    if (!selectedItem) return;
    onChangeAnnotations(
      annotations.filter((item) => item.id !== selectedItem.id),
      true
    );
    onSelect(null);
  };

  // Compute toolbar anchor % inside container
  let toolbarStyle: { leftPct: number; topPct: number } | null = null;
  if (selectedItem && !isCropping) {
    if (selectedItem.kind === 'arrow') {
      const pStart = imageNormalizedToCanvas(selectedItem.startX, selectedItem.startY, layout);
      const pCtrl = imageNormalizedToCanvas(selectedItem.controlX, selectedItem.controlY, layout);
      const pEnd = imageNormalizedToCanvas(selectedItem.endX, selectedItem.endY, layout);
      const midX = getQuadraticBezierPoint(0.5, pStart.x, pCtrl.x, pEnd.x);
      const minY = Math.min(pStart.y, pCtrl.y, pEnd.y);
      toolbarStyle = {
        leftPct: Math.max(14, Math.min(86, (midX / layout.canvasWidth) * 100)),
        topPct: Math.max(8, ((minY - 18) / layout.canvasHeight) * 100),
      };
    } else {
      const topLeft = imageNormalizedToCanvas(selectedItem.x, selectedItem.y, layout);
      const centerX = topLeft.x + (selectedItem.width * layout.imageWidth) / 2;
      toolbarStyle = {
        leftPct: Math.max(14, Math.min(86, (centerX / layout.canvasWidth) * 100)),
        topPct: Math.max(8, ((topLeft.y - 18) / layout.canvasHeight) * 100),
      };
    }
  }

  return (
    <div className="pointer-events-none absolute inset-0">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${layout.canvasWidth} ${layout.canvasHeight}`}
        className="pointer-events-auto h-full w-full touch-none select-none"
        style={{ cursor: toolMode === 'select' ? 'default' : 'crosshair' }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const norm = clientToNorm(e.clientX, e.clientY);

          if (isCropping) {
            return;
          }

          if (toolMode === 'arrow') {
            setDrag({
              type: 'draw-arrow',
              startNorm: norm,
              currentNorm: norm,
              shiftKey: e.shiftKey,
            });
            return;
          }

          if (toolMode === 'blur') {
            setDrag({
              type: 'draw-blur',
              startNorm: norm,
              currentNorm: norm,
            });
            return;
          }

          onSelect(null);
          onDragMockupStart(e.clientX, e.clientY);
        }}
      >
        {/* Magnetic centerlines during mockup repositioning */}
        {magneticX && (
          <line
            x1={layout.canvasWidth / 2}
            y1={0}
            x2={layout.canvasWidth / 2}
            y2={layout.canvasHeight}
            stroke="#5B8DEF"
            strokeWidth={1.5}
            strokeDasharray="6 6"
          />
        )}
        {magneticY && (
          <line
            x1={0}
            y1={layout.canvasHeight / 2}
            x2={layout.canvasWidth}
            y2={layout.canvasHeight / 2}
            stroke="#5B8DEF"
            strokeWidth={1.5}
            strokeDasharray="6 6"
          />
        )}

        <g transform={rotateTransform}>
          {/* Crop Overlay */}
          {isCropping && (
            <g>
              {(() => {
                const cx = layout.imageX + draftCrop.x * layout.imageWidth;
                const cy = layout.imageY + draftCrop.y * layout.imageHeight;
                const cw = draftCrop.width * layout.imageWidth;
                const ch = draftCrop.height * layout.imageHeight;
                const corners: Array<{ key: 'nw' | 'ne' | 'sw' | 'se'; x: number; y: number }> = [
                  { key: 'nw', x: cx, y: cy },
                  { key: 'ne', x: cx + cw, y: cy },
                  { key: 'sw', x: cx, y: cy + ch },
                  { key: 'se', x: cx + cw, y: cy + ch },
                ];
                return (
                  <>
                    <path
                      fill="rgba(0, 0, 0, 0.55)"
                      fillRule="evenodd"
                      d={`M ${layout.imageX} ${layout.imageY} H ${layout.imageX + layout.imageWidth} V ${layout.imageY + layout.imageHeight} H ${layout.imageX} Z M ${cx} ${cy} H ${cx + cw} V ${cy + ch} H ${cx} Z`}
                    />
                    <rect
                      x={cx}
                      y={cy}
                      width={cw}
                      height={ch}
                      fill="transparent"
                      stroke="#5B8DEF"
                      strokeWidth={2}
                      style={{ cursor: 'move' }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDrag({
                          type: 'crop-resize',
                          corner: 'move',
                          originNorm: clientToNorm(e.clientX, e.clientY),
                          initial: draftCrop,
                        });
                      }}
                    />
                    {corners.map((c) => (
                      <circle
                        key={c.key}
                        cx={c.x}
                        cy={c.y}
                        r={8}
                        fill="#ECEEF2"
                        stroke="#5B8DEF"
                        strokeWidth={2.5}
                        style={{ cursor: `${c.key}-resize` }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDrag({
                            type: 'crop-resize',
                            corner: c.key,
                            originNorm: clientToNorm(e.clientX, e.clientY),
                            initial: draftCrop,
                          });
                        }}
                      />
                    ))}
                  </>
                );
              })()}
            </g>
          )}

          {/* Hit targets for existing annotations */}
          {!isCropping &&
            annotations.map((item) => {
              const isSelected = item.id === selectedId;
              if (item.kind === 'blur') {
                const topLeft = imageNormalizedToCanvas(item.x, item.y, layout);
                const bw = item.width * layout.imageWidth;
                const bh = item.height * layout.imageHeight;
                const corners: Array<{ key: 'nw' | 'ne' | 'sw' | 'se'; x: number; y: number }> = [
                  { key: 'nw', x: topLeft.x, y: topLeft.y },
                  { key: 'ne', x: topLeft.x + bw, y: topLeft.y },
                  { key: 'sw', x: topLeft.x, y: topLeft.y + bh },
                  { key: 'se', x: topLeft.x + bw, y: topLeft.y + bh },
                ];

                return (
                  <g key={item.id}>
                    <rect
                      x={topLeft.x}
                      y={topLeft.y}
                      width={bw}
                      height={bh}
                      rx={6}
                      fill="transparent"
                      stroke={isSelected ? '#5B8DEF' : 'transparent'}
                      strokeWidth={isSelected ? 2 : 0}
                      strokeDasharray={isSelected ? '5 4' : undefined}
                      style={{ cursor: toolMode === 'select' ? 'move' : 'crosshair' }}
                      onPointerDown={(e) => {
                        if (toolMode !== 'select') return;
                        e.stopPropagation();
                        onSelect(item.id);
                        setDrag({
                          type: 'blur-move',
                          id: item.id,
                          originNorm: clientToNorm(e.clientX, e.clientY),
                          initial: item,
                        });
                      }}
                    />
                    {isSelected &&
                      corners.map((c) => (
                        <circle
                          key={c.key}
                          cx={c.x}
                          cy={c.y}
                          r={6.5}
                          fill="#ECEEF2"
                          stroke="#5B8DEF"
                          strokeWidth={2}
                          style={{ cursor: `${c.key}-resize` }}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDrag({
                              type: 'blur-resize',
                              id: item.id,
                              corner: c.key,
                              initial: item,
                            });
                          }}
                        />
                      ))}
                  </g>
                );
              }

              const start = imageNormalizedToCanvas(item.startX, item.startY, layout);
              const ctrl = imageNormalizedToCanvas(item.controlX, item.controlY, layout);
              const end = imageNormalizedToCanvas(item.endX, item.endY, layout);
              const midVisual = {
                x: getQuadraticBezierPoint(0.5, start.x, ctrl.x, end.x),
                y: getQuadraticBezierPoint(0.5, start.y, ctrl.y, end.y),
              };

              return (
                <g key={item.id}>
                  <path
                    d={`M ${start.x} ${start.y} Q ${ctrl.x} ${ctrl.y} ${end.x} ${end.y}`}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={24}
                    style={{ cursor: toolMode === 'select' ? 'move' : 'crosshair' }}
                    onPointerDown={(e) => {
                      if (toolMode !== 'select') return;
                      e.stopPropagation();
                      onSelect(item.id);
                      setDrag({
                        type: 'arrow-move',
                        id: item.id,
                        originNorm: clientToNorm(e.clientX, e.clientY),
                        initial: item,
                      });
                    }}
                  />

                  {isSelected && (
                    <>
                      <line
                        x1={start.x}
                        y1={start.y}
                        x2={ctrl.x}
                        y2={ctrl.y}
                        stroke="rgba(91, 141, 239, 0.45)"
                        strokeWidth={1.25}
                        strokeDasharray="4 4"
                      />
                      <line
                        x1={end.x}
                        y1={end.y}
                        x2={ctrl.x}
                        y2={ctrl.y}
                        stroke="rgba(91, 141, 239, 0.45)"
                        strokeWidth={1.25}
                        strokeDasharray="4 4"
                      />
                      <circle
                        cx={start.x}
                        cy={start.y}
                        r={7}
                        fill="#ECEEF2"
                        stroke="#5B8DEF"
                        strokeWidth={2}
                        style={{ cursor: 'grab' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDrag({ type: 'arrow-handle', id: item.id, handle: 'start', initial: item });
                        }}
                      />
                      <circle
                        cx={end.x}
                        cy={end.y}
                        r={7}
                        fill="#ECEEF2"
                        stroke="#5B8DEF"
                        strokeWidth={2}
                        style={{ cursor: 'grab' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDrag({ type: 'arrow-handle', id: item.id, handle: 'end', initial: item });
                        }}
                      />
                      <circle
                        cx={midVisual.x}
                        cy={midVisual.y}
                        r={7.5}
                        fill="#5B8DEF"
                        stroke="#ECEEF2"
                        strokeWidth={2}
                        style={{ cursor: 'grab' }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          const mid = computeStraightMidpoint(
                            item.startX,
                            item.startY,
                            item.endX,
                            item.endY
                          );
                          updateSelected(mid);
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDrag({ type: 'arrow-handle', id: item.id, handle: 'control', initial: item });
                        }}
                      >
                        <title>Drag to curve · Double-click to straighten</title>
                      </circle>
                    </>
                  )}
                </g>
              );
            })}

          {/* Live drawing preview for arrow or blur */}
          {drag?.type === 'draw-arrow' &&
            (() => {
              const s = imageNormalizedToCanvas(drag.startNorm.x, drag.startNorm.y, layout);
              const target = drag.shiftKey
                ? snapEndpointAngle(
                    drag.startNorm.x,
                    drag.startNorm.y,
                    drag.currentNorm.x,
                    drag.currentNorm.y
                  )
                : drag.currentNorm;
              const ePt = imageNormalizedToCanvas(target.x, target.y, layout);
              const ctrl = drag.shiftKey
                ? computeStraightMidpoint(s.x, s.y, ePt.x, ePt.y)
                : computeDefaultCurvedControl(s.x, s.y, ePt.x, ePt.y);
              return (
                <path
                  d={`M ${s.x} ${s.y} Q ${ctrl.controlX} ${ctrl.controlY} ${ePt.x} ${ePt.y}`}
                  fill="none"
                  stroke="#EF4444"
                  strokeWidth={4}
                  strokeLinecap="round"
                  strokeDasharray="6 4"
                />
              );
            })()}

          {drag?.type === 'draw-blur' &&
            (() => {
              const p1 = imageNormalizedToCanvas(
                Math.min(drag.startNorm.x, drag.currentNorm.x),
                Math.min(drag.startNorm.y, drag.currentNorm.y),
                layout
              );
              const w = Math.abs(drag.currentNorm.x - drag.startNorm.x) * layout.imageWidth;
              const h = Math.abs(drag.currentNorm.y - drag.startNorm.y) * layout.imageHeight;
              return (
                <rect
                  x={p1.x}
                  y={p1.y}
                  width={w}
                  height={h}
                  rx={6}
                  fill="rgba(91, 141, 239, 0.16)"
                  stroke="#5B8DEF"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
              );
            })()}
        </g>
      </svg>

      {/* Contextual Floating Mini-Toolbar above selected annotation */}
      {selectedItem && toolbarStyle && !isCropping && (
        <div
          className="pointer-events-auto absolute z-20 flex -translate-x-1/2 -translate-y-full items-center gap-1.5 rounded-xl px-2 py-1.5 shadow-xl"
          style={{
            left: `${toolbarStyle.leftPct}%`,
            top: `${toolbarStyle.topPct}%`,
            backgroundColor: 'var(--bg-popover)',
            border: '1px solid var(--border-strong)',
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {selectedItem.kind === 'arrow' ? (
            <>
              <div className="flex items-center gap-1 pr-1">
                {ANNOTATION_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => updateSelected({ color })}
                    aria-label={`Arrow color ${color}`}
                    className="studio-focus h-5 w-5 rounded-full transition"
                    style={{
                      backgroundColor: color,
                      border:
                        selectedItem.color === color
                          ? '2px solid var(--accent-primary)'
                          : '1px solid var(--border-strong)',
                    }}
                  />
                ))}
              </div>
              <div className="h-4 w-px" style={{ backgroundColor: 'var(--border-hairline)' }} />
              {([3, 5, 7] as const).map((weight, i) => (
                <button
                  key={weight}
                  type="button"
                  onClick={() => updateSelected({ strokeWidth: weight })}
                  className="studio-focus h-6 rounded px-1.5 text-[11px] font-medium"
                  style={{
                    backgroundColor:
                      selectedItem.strokeWidth === weight ? 'var(--bg-control)' : 'transparent',
                    color:
                      selectedItem.strokeWidth === weight
                        ? 'var(--text-primary)'
                        : 'var(--text-secondary)',
                  }}
                >
                  {['S', 'M', 'L'][i]}
                </button>
              ))}
              <button
                type="button"
                onClick={() => updateSelected({ dashed: !selectedItem.dashed })}
                className="studio-focus h-6 rounded px-1.5 text-[11px] font-medium"
                style={{
                  backgroundColor: selectedItem.dashed ? 'var(--bg-control)' : 'transparent',
                  color: selectedItem.dashed ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                Dashed
              </button>
            </>
          ) : (
            <>
              {(['frosted', 'solid'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updateSelected({ mode })}
                  className="studio-focus h-6 rounded px-2 text-[11px] font-medium capitalize"
                  style={{
                    backgroundColor:
                      selectedItem.mode === mode ? 'var(--bg-control)' : 'transparent',
                    color:
                      selectedItem.mode === mode
                        ? 'var(--text-primary)'
                        : 'var(--text-secondary)',
                  }}
                >
                  {mode}
                </button>
              ))}
              {selectedItem.mode === 'solid' && (
                <div className="flex items-center gap-1 pl-1">
                  {['#18181B', '#0F172A', '#ECEEF2', '#2563EB'].map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => updateSelected({ color })}
                      aria-label={`Solid redaction color ${color}`}
                      className="studio-focus h-5 w-5 rounded-full"
                      style={{
                        backgroundColor: color,
                        border:
                          selectedItem.color === color
                            ? '2px solid var(--accent-primary)'
                            : '1px solid var(--border-strong)',
                      }}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          <div className="h-4 w-px" style={{ backgroundColor: 'var(--border-hairline)' }} />
          <button
            type="button"
            onClick={deleteSelected}
            aria-label="Delete selected annotation"
            title="Delete (Backspace)"
            className="studio-focus inline-flex h-6 w-6 items-center justify-center rounded text-rose-400 transition hover:bg-rose-500/15"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
