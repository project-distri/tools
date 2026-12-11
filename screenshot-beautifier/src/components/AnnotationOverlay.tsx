/**
 * @module AnnotationOverlay
 * Interactive DOM/SVG gesture overlay layered above the Stage `<canvas>` at `z-20`.
 *
 * Role in app pipeline:
 * - Translates pointer gestures on the stage into:
 *   - Subject framing drag (`move-subject`) and double-click non-destructive Crop HUD (`crop-handle`).
 *   - Creating new annotation layers (`create-arrow`, `create-box`, `text`, `step-badge`, `loupe`).
 *   - Direct manipulation of existing layers (`move-layer`, `resize-box`, `arrow-handle`, `loupe-handle`).
 *   - Inline `<textarea>` text editing, worst-pixel WCAG contrast inspection, and the
 *     per-layer contextual floating mini-toolbar.
 *
 * Coordinate Spaces & Conversions:
 * - **Client px** (`e.clientX`, `e.clientY`): DOM pointer events relative to viewport.
 * - **Canvas 1× px** (`cx`, `cy` in `0..canvasWidth × 0..canvasHeight`): SVG `viewBox` units
 *   matching `computeSubjectLayout(subject, doc, 1)`.
 * - **Normalized image-local** (`nx`, `ny` typically `0..1`, arrows allow `-0.15..1.15`):
 *   `(cx - subjectBox.imageX) / subjectBox.imageWidth`. Stored inside `doc.layers` so annotations
 *   stay anchored to the screenshot content even if canvas padding, platform ratio, or frame changes.
 * - **Subject anchor** (`subject.position.x/y` in `-1..1`): fraction of free canvas margin.
 * - **Crop rect** (`subject.crop.{x,y,w,h}` in `0..1`): normalized slice of source asset pixels.
 *
 * Critical Invariants & Gotchas:
 * - **Single-Undo-Step Coalescing**:
 *   - Creation tools (`create-arrow`, `create-box`, `loupe`) call `addLayer(...)` first (recording
 *     the creation step), then immediately call `temporal.pause()` with `committedGesture: true`
 *     so dragging out dimensions mutates that new layer without flooding the 100-step undo history.
 *   - Edit/move drags (`move-layer`, `resize-box`, `arrow-handle`, `loupe-handle`, `move-subject`,
 *     `crop-handle`) start with `committedGesture: false` so bare clicks create zero history steps;
 *     `applyWithSingleUndoStep` runs the first move while tracking is active, then calls
 *     `temporal.pause()` until `pointerup`/`pointercancel` (or unmount) calls `resume()`.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Copy,
  Layers,
  Minus,
  Trash2,
} from 'lucide-react';
import type {
  AnnotationLayer,
  AnnotationToolId,
  MockupSubject,
} from '../types/studio';
import {
  clampCrop,
  computeBezierMidpoint,
  computeChordBezierControl,
  computeCurveOffsetFromMidpoint,
  type SubjectRenderBox,
} from '../engine/geometry';
import { measureWorstPixelWcagContrast } from '../engine/analysis';
import { useStudioStore } from '../state/store';

/** Props for {@link AnnotationOverlay}. */
interface AnnotationOverlayProps {
  /** Logical 1× canvas width in design pixels (defines SVG `viewBox` width). */
  canvasWidth: number;
  /** Logical 1× canvas height in design pixels (defines SVG `viewBox` height). */
  canvasHeight: number;
  /** Computed frame, screen, and image rects in 1× canvas coordinates. */
  subjectBox: SubjectRenderBox;
  /** Active subject whose `position` and `crop` can be manipulated directly on the overlay. */
  subject: MockupSubject;
  /** Ordered annotation layer list from `doc.layers`. */
  layers: AnnotationLayer[];
  /** Currently selected layer IDs (`doc.ui.selectedLayerIds`). */
  selectedLayerIds: string[];
  /** Currently armed pointer tool (`doc.ui.activeTool`). */
  activeTool: AnnotationToolId;
  /** When true, hides annotation handles and displays the 8-handle rule-of-thirds crop HUD. */
  isCropping: boolean;
  /** Ref to the live stage `<canvas>` sampled by `measureWorstPixelWcagContrast`. */
  displayCanvasRef: React.RefObject<HTMLCanvasElement | null>;
}

/** Quick-pick hex palette rendered in the floating contextual mini-toolbar. */
const SWATCHES = ['#FF3B30', '#F59E0B', '#34D399', '#4A9EFF', '#A855F7', '#FFFFFF', '#18181B'];

/**
 * Discriminated union describing the active pointer-drag state machine between `pointerdown` and `pointerup`.
 */
type DragState =
  | {
      kind: 'create-box';
      tool: 'spotlight' | 'redact' | 'rect' | 'ellipse' | 'loupe';
      startNx: number;
      startNy: number;
      layerId: string;
      committedGesture: boolean;
    }
  | {
      kind: 'create-arrow';
      startNx: number;
      startNy: number;
      layerId: string;
      committedGesture: boolean;
    }
  | {
      kind: 'move-layer';
      layerId: string;
      startNx: number;
      startNy: number;
      origSnapshot: AnnotationLayer;
      committedGesture: boolean;
    }
  | {
      kind: 'resize-box';
      layerId: string;
      handle: 'nw' | 'ne' | 'se' | 'sw';
      startNx: number;
      startNy: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      isSpotlight?: boolean;
      committedGesture: boolean;
    }
  | {
      kind: 'arrow-handle';
      layerId: string;
      part: 'start' | 'end' | 'mid';
      origX1: number;
      origY1: number;
      origX2: number;
      origY2: number;
      origCurve: number;
      committedGesture: boolean;
    }
  | {
      kind: 'loupe-handle';
      layerId: string;
      part: 'source' | 'target' | 'radius';
      origSourceX: number;
      origSourceY: number;
      origTargetX: number;
      origTargetY: number;
      origRadius: number;
      committedGesture: boolean;
    }
  | {
      kind: 'move-subject';
      startClientX: number;
      startClientY: number;
      origPosX: number;
      origPosY: number;
      committedGesture: boolean;
    }
  | {
      kind: 'crop-handle';
      handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';
      startClientX: number;
      startClientY: number;
      origScreenImgW: number;
      origScreenImgH: number;
      origCrop: { x: number; y: number; w: number; h: number };
      committedGesture: boolean;
    };

/** Generates a collision-resistant client ID for newly created annotation layers. */
function newLayerId(): string {
  return `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Interactive vector/DOM overlay supporting annotation creation, manipulation, cropping,
 * inline text editing, WCAG contrast auditing, and floating per-layer controls.
 */
export function AnnotationOverlay({
  canvasWidth,
  canvasHeight,
  subjectBox,
  subject,
  layers,
  selectedLayerIds,
  activeTool,
  isCropping,
  displayCanvasRef,
}: AnnotationOverlayProps) {
  const selectLayer = useStudioStore((s) => s.selectLayer);
  const addLayer = useStudioStore((s) => s.addLayer);
  const updateLayer = useStudioStore((s) => s.updateLayer);
  const duplicateLayer = useStudioStore((s) => s.duplicateLayer);
  const deleteSelectedLayers = useStudioStore((s) => s.deleteSelectedLayers);
  const updateActiveSubject = useStudioStore((s) => s.updateActiveSubject);
  const setUi = useStudioStore((s) => s.setUi);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);

  const primarySelectedId =
    selectedLayerIds.length === 1 ? selectedLayerIds[0] : null;
  const selectedLayer = useMemo(
    () => (primarySelectedId ? layers.find((l) => l.id === primarySelectedId) ?? null : null),
    [layers, primarySelectedId]
  );

  // Focus inline textarea immediately when editing text
  useEffect(() => {
    if (editingTextId && textAreaRef.current) {
      textAreaRef.current.focus();
      textAreaRef.current.select();
    }
  }, [editingTextId]);

  // Enter opens inline text edit for selected text layer OR toggles crop if mockup active
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (editingTextId) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'Enter' && selectedLayer?.type === 'text') {
        e.preventDefault();
        setEditingTextId(selectedLayer.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingTextId, selectedLayer]);

  // Ensure temporal tracking never remains paused after unmount
  useEffect(() => {
    return () => {
      useStudioStore.temporal.getState().resume();
    };
  }, []);

  /**
   * Projects DOM viewport coordinates (`clientX`, `clientY`) into both:
   * - `cx, cy`: 1× logical canvas pixels (`0..canvasWidth × 0..canvasHeight`)
   * - `nx, ny`: normalized image-local fractions (`0..1` inside `subjectBox.image*`)
   */
  const toCanvasCoords = (clientX: number, clientY: number) => {
    const el = overlayRef.current;
    if (!el) return { cx: 0, cy: 0, nx: 0, ny: 0 };
    const rect = el.getBoundingClientRect();
    const cx = ((clientX - rect.left) / Math.max(1, rect.width)) * canvasWidth;
    const cy = ((clientY - rect.top) / Math.max(1, rect.height)) * canvasHeight;
    const nx = (cx - subjectBox.imageX) / Math.max(1, subjectBox.imageWidth);
    const ny = (cy - subjectBox.imageY) / Math.max(1, subjectBox.imageHeight);
    return { cx, cy, nx, ny };
  };

  /** Marks an active drag gesture as having pushed its single undo snapshot. */
  const commitFirstGestureMove = (state: DragState): DragState => {
    if (!state.committedGesture) {
      return { ...state, committedGesture: true };
    }
    return state;
  };

  /**
   * Executes `fn` against the store, ensuring the first move records one undo step before
   * pausing `zundo` temporal recording for all remaining drag frames.
   */
  const applyWithSingleUndoStep = (d: DragState, fn: () => void): DragState => {
    const wasCommitted = d.committedGesture;
    fn();
    if (!wasCommitted) {
      useStudioStore.temporal.getState().pause();
      return commitFirstGestureMove(d);
    }
    return d;
  };

  // Global window pointermove/up/cancel loop while any drag state is active.
  useEffect(() => {
    if (!drag) return;

    const handlePointerMove = (e: PointerEvent) => {
      const { nx, ny } = toCanvasCoords(e.clientX, e.clientY);

      if (drag.kind === 'create-arrow') {
        // Allow arrows to originate or terminate slightly outside image edges (-0.15..1.15).
        let tx = Math.max(-0.15, Math.min(1.15, nx));
        let ty = Math.max(-0.15, Math.min(1.15, ny));
        if (e.shiftKey) {
          // Snap arrow vector to nearest 45-degree octant (PI/4 radians).
          const dx = tx - drag.startNx;
          const dy = ty - drag.startNy;
          const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const dist = Math.hypot(dx, dy);
          tx = drag.startNx + Math.cos(angle) * dist;
          ty = drag.startNy + Math.sin(angle) * dist;
        }
        setDrag((prev) =>
          prev
            ? applyWithSingleUndoStep(prev, () =>
                updateLayer(drag.layerId, { x2: tx, y2: ty })
              )
            : null
        );
        return;
      }

      if (drag.kind === 'create-box') {
        if (drag.tool === 'loupe') {
          // Drag distance from source point sets lens radius (`0.06..0.24`), while offsetting callout upper-right.
          const dist = Math.hypot(nx - drag.startNx, ny - drag.startNy);
          const radius = Math.max(0.06, Math.min(0.24, dist));
          setDrag((prev) =>
            prev
              ? applyWithSingleUndoStep(prev, () =>
                  updateLayer(drag.layerId, {
                    radius,
                    targetX: Math.min(0.92, drag.startNx + 0.18),
                    targetY: Math.max(0.08, drag.startNy - 0.16),
                  })
                )
              : null
          );
          return;
        }
        // Normalize drag in any quadrant by taking min corner and clamping min span to 0.02 (2%).
        const x = Math.min(drag.startNx, nx);
        const y = Math.min(drag.startNy, ny);
        const w = Math.max(0.02, Math.abs(nx - drag.startNx));
        const h = Math.max(0.02, Math.abs(ny - drag.startNy));
        setDrag((prev) =>
          prev
            ? applyWithSingleUndoStep(prev, () => {
                if (drag.tool === 'spotlight') {
                  updateLayer(drag.layerId, {
                    regions: [{ x, y, w, h, radius: 12 }],
                  });
                } else {
                  updateLayer(drag.layerId, { x, y, w, h });
                }
              })
            : null
        );
        return;
      }

      if (drag.kind === 'move-layer') {
        const dx = nx - drag.startNx;
        const dy = ny - drag.startNy;
        // Holding Shift constrains motion along whichever orthogonal axis has greater travel.
        const snapDx = e.shiftKey && Math.abs(dx) < Math.abs(dy) ? 0 : dx;
        const snapDy = e.shiftKey && Math.abs(dy) <= Math.abs(dx) ? 0 : dy;
        const snap = drag.origSnapshot;

        setDrag((prev) =>
          prev
            ? applyWithSingleUndoStep(prev, () => {
                if (snap.type === 'arrow') {
                  updateLayer(snap.id, {
                    x1: snap.x1 + snapDx,
                    y1: snap.y1 + snapDy,
                    x2: snap.x2 + snapDx,
                    y2: snap.y2 + snapDy,
                  });
                } else if (snap.type === 'spotlight') {
                  updateLayer(snap.id, {
                    regions: snap.regions.map((r) => ({
                      ...r,
                      x: r.x + snapDx,
                      y: r.y + snapDy,
                    })),
                  });
                } else if (snap.type === 'loupe') {
                  updateLayer(snap.id, {
                    sourceX: snap.sourceX + snapDx,
                    sourceY: snap.sourceY + snapDy,
                    targetX: snap.targetX + snapDx,
                    targetY: snap.targetY + snapDy,
                  });
                } else {
                  // Magnetic center snapping within 1.5% (`0.015`) of horizontal/vertical image centerlines.
                  const centerX = snap.x + snap.w / 2 + snapDx;
                  const centerY = snap.y + snap.h / 2 + snapDy;
                  const nearX = Math.abs(centerX - 0.5) < 0.015;
                  const nearY = Math.abs(centerY - 0.5) < 0.015;
                  setSnapGuides({ x: nearX, y: nearY });
                  updateLayer(snap.id, {
                    x: nearX ? 0.5 - snap.w / 2 : snap.x + snapDx,
                    y: nearY ? 0.5 - snap.h / 2 : snap.y + snapDy,
                  });
                }
              })
            : null
        );
        return;
      }

      if (drag.kind === 'resize-box') {
        let { origX: x, origY: y, origW: w, origH: h } = drag;
        const dx = nx - drag.startNx;
        const dy = ny - drag.startNy;
        // East/south edge handles expand outward from origin; west/north shift origin to keep opposite edge pinned.
        if (drag.handle.includes('e')) w = Math.max(0.025, drag.origW + dx);
        if (drag.handle.includes('s')) h = Math.max(0.025, drag.origH + dy);
        if (drag.handle.includes('w')) {
          const nw = Math.max(0.025, drag.origW - dx);
          x = drag.origX + (drag.origW - nw);
          w = nw;
        }
        if (drag.handle.includes('n')) {
          const nh = Math.max(0.025, drag.origH - dy);
          y = drag.origY + (drag.origH - nh);
          h = nh;
        }
        setDrag((prev) =>
          prev
            ? applyWithSingleUndoStep(prev, () => {
                if (drag.isSpotlight) {
                  updateLayer(drag.layerId, {
                    regions: [{ x, y, w, h, radius: 12 }],
                  });
                } else {
                  updateLayer(drag.layerId, { x, y, w, h });
                }
              })
            : null
        );
        return;
      }

      if (drag.kind === 'arrow-handle') {
        setDrag((prev) =>
          prev
            ? applyWithSingleUndoStep(prev, () => {
                if (drag.part === 'start') {
                  updateLayer(drag.layerId, { x1: nx, y1: ny });
                } else if (drag.part === 'end') {
                  let tx = nx;
                  let ty = ny;
                  if (e.shiftKey) {
                    const dx = tx - drag.origX1;
                    const dy = ty - drag.origY1;
                    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
                    const dist = Math.hypot(dx, dy);
                    tx = drag.origX1 + Math.cos(angle) * dist;
                    ty = drag.origY1 + Math.sin(angle) * dist;
                  }
                  updateLayer(drag.layerId, { x2: tx, y2: ty });
                } else {
                  // Solve normalized chord-perpendicular Bezier offset from the dragged curve midpoint B(0.5),
                  // snapping near-straight curves (`|offset| < 0.025`) cleanly back to 0.
                  const px1 = subjectBox.imageX + drag.origX1 * subjectBox.imageWidth;
                  const py1 = subjectBox.imageY + drag.origY1 * subjectBox.imageHeight;
                  const px2 = subjectBox.imageX + drag.origX2 * subjectBox.imageWidth;
                  const py2 = subjectBox.imageY + drag.origY2 * subjectBox.imageHeight;
                  const pmx = subjectBox.imageX + nx * subjectBox.imageWidth;
                  const pmy = subjectBox.imageY + ny * subjectBox.imageHeight;
                  const rawOffset = computeCurveOffsetFromMidpoint(px1, py1, px2, py2, pmx, pmy);
                  const clamped = Math.max(-0.85, Math.min(0.85, Math.abs(rawOffset) < 0.025 ? 0 : rawOffset));
                  updateLayer(drag.layerId, { curveOffset: Number(clamped.toFixed(3)) });
                }
              })
            : null
        );
        return;
      }

      if (drag.kind === 'loupe-handle') {
        setDrag((prev) =>
          prev
            ? applyWithSingleUndoStep(prev, () => {
                if (drag.part === 'source') {
                  updateLayer(drag.layerId, {
                    sourceX: Math.max(0.05, Math.min(0.95, nx)),
                    sourceY: Math.max(0.05, Math.min(0.95, ny)),
                  });
                } else if (drag.part === 'target') {
                  updateLayer(drag.layerId, {
                    targetX: Math.max(0.05, Math.min(0.95, nx)),
                    targetY: Math.max(0.05, Math.min(0.95, ny)),
                  });
                } else {
                  // Convert pointer distance from target lens center in 1× canvas px into normalized radius [0.06..0.28].
                  const targetPxX = subjectBox.imageX + drag.origTargetX * subjectBox.imageWidth;
                  const targetPxY = subjectBox.imageY + drag.origTargetY * subjectBox.imageHeight;
                  const ptrPx = toCanvasCoords(e.clientX, e.clientY);
                  const distPx = Math.hypot(ptrPx.cx - targetPxX, ptrPx.cy - targetPxY);
                  const normR = distPx / Math.max(1, Math.min(subjectBox.imageWidth, subjectBox.imageHeight));
                  updateLayer(drag.layerId, {
                    radius: Math.max(0.06, Math.min(0.28, Number(normR.toFixed(3)))),
                  });
                }
              })
            : null
        );
        return;
      }

      if (drag.kind === 'move-subject') {
        const el = overlayRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        // Scale delta by 2.2 so dragging across the stage reaches [-1..+1] anchor extremes comfortably.
        const dxNorm = ((e.clientX - drag.startClientX) / Math.max(1, rect.width)) * 2.2;
        const dyNorm = ((e.clientY - drag.startClientY) / Math.max(1, rect.height)) * 2.2;
        let nextX = Math.max(-1, Math.min(1, drag.origPosX + (e.shiftKey && Math.abs(dxNorm) < Math.abs(dyNorm) ? 0 : dxNorm)));
        let nextY = Math.max(-1, Math.min(1, drag.origPosY + (e.shiftKey && Math.abs(dyNorm) <= Math.abs(dxNorm) ? 0 : dyNorm)));
        // Magnetic deadzone around exact canvas center (0, 0) within ±0.03.
        const snapX = Math.abs(nextX) < 0.03;
        const snapY = Math.abs(nextY) < 0.03;
        if (snapX) nextX = 0;
        if (snapY) nextY = 0;
        setSnapGuides({ x: snapX, y: snapY });
        setDrag((prev) =>
          prev
            ? applyWithSingleUndoStep(prev, () => {
                updateActiveSubject({
                  position: { ...subject.position, x: nextX, y: nextY },
                });
              })
            : null
        );
        return;
      }

      if (drag.kind === 'crop-handle') {
        // Scale client pointer delta against current displayed screen image pixels (`origScreenImgW/H`)
        // multiplied by `origCrop.{w,h}` so crop handles track the pointer 1:1 in source space.
        const dxCrop = ((e.clientX - drag.startClientX) / Math.max(1, drag.origScreenImgW)) * drag.origCrop.w;
        const dyCrop = ((e.clientY - drag.startClientY) / Math.max(1, drag.origScreenImgH)) * drag.origCrop.h;
        const o = drag.origCrop;
        let next = { ...o };
        if (drag.handle === 'move') {
          next = clampCrop({ x: o.x + dxCrop, y: o.y + dyCrop, w: o.w, h: o.h });
        } else {
          let left = o.x;
          let top = o.y;
          let right = o.x + o.w;
          let bottom = o.y + o.h;
          if (drag.handle.includes('w')) left = Math.max(0, Math.min(right - 0.08, o.x + dxCrop));
          if (drag.handle.includes('e')) right = Math.min(1, Math.max(left + 0.08, o.x + o.w + dxCrop));
          if (drag.handle.includes('n')) top = Math.max(0, Math.min(bottom - 0.08, o.y + dyCrop));
          if (drag.handle.includes('s')) bottom = Math.min(1, Math.max(top + 0.08, o.y + o.h + dyCrop));
          next = clampCrop({ x: left, y: top, w: right - left, h: bottom - top });
        }
        setDrag((prev) =>
          prev
            ? applyWithSingleUndoStep(prev, () => {
                updateActiveSubject({ crop: next });
              })
            : null
        );
      }
    };

    const handlePointerUp = () => {
      useStudioStore.temporal.getState().resume();
      setDrag(null);
      setSnapGuides({ x: false, y: false });
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [drag, subject.position, subjectBox, updateActiveSubject, updateLayer, canvasWidth, canvasHeight]);

  /**
   * Handles bare stage pointer-down: initiates subject dragging in `'select'` mode, or spawns
   * and enters drag-to-size mode for active annotation tools (`arrow`, `text`, `step-badge`,
   * `loupe`, `spotlight`, `redact`, `rect`, `ellipse`).
   */
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isCropping) return;
    if (editingTextId) {
      setEditingTextId(null);
      return;
    }

    const { cx, cy, nx, ny } = toCanvasCoords(e.clientX, e.clientY);

    if (activeTool === 'select') {
      // Check if clicking inside subject frame to drag subject position
      if (
        cx >= subjectBox.frameX &&
        cx <= subjectBox.frameX + subjectBox.frameWidth &&
        cy >= subjectBox.frameY &&
        cy <= subjectBox.frameY + subjectBox.frameHeight
      ) {
        selectLayer(null);
        setDrag({
          kind: 'move-subject',
          startClientX: e.clientX,
          startClientY: e.clientY,
          origPosX: subject.position.x,
          origPosY: subject.position.y,
          committedGesture: false,
        });
      } else {
        selectLayer(null);
      }
      return;
    }

    if (activeTool === 'arrow') {
      const id = newLayerId();
      addLayer({
        id,
        name: 'Curved Arrow',
        type: 'arrow',
        zPlacement: 'above',
        visible: true,
        locked: false,
        x1: nx,
        y1: ny,
        x2: nx + 0.08,
        y2: ny + 0.06,
        curveOffset: 0,
        color: '#FF3B30',
        strokeWidth: 4,
        dashed: false,
        headStart: false,
        headEnd: true,
      });
      useStudioStore.temporal.getState().pause();
      setDrag({
        kind: 'create-arrow',
        startNx: nx,
        startNy: ny,
        layerId: id,
        committedGesture: true,
      });
      return;
    }

    if (activeTool === 'text') {
      const id = newLayerId();
      addLayer({
        id,
        name: 'Text Callout',
        type: 'text',
        zPlacement: 'above',
        visible: true,
        locked: false,
        x: Math.max(0.02, Math.min(0.8, nx - 0.1)),
        y: Math.max(0.02, Math.min(0.88, ny - 0.03)),
        w: 0.24,
        h: 0.07,
        text: 'Key insight',
        fontSize: 22,
        fontWeight: 700,
        color: '#FFFFFF',
        backgroundFill: '#09090B',
        radius: 10,
      });
      setEditingTextId(id);
      return;
    }

    if (activeTool === 'step-badge') {
      const count = layers.filter((l) => l.type === 'step-badge').length + 1;
      const id = newLayerId();
      addLayer({
        id,
        name: `Step ${count}`,
        type: 'step-badge',
        zPlacement: 'above',
        visible: true,
        locked: false,
        x: nx - 0.025,
        y: ny - 0.03,
        w: 0.05,
        h: 0.06,
        stepNumber: count,
        color: '#FFFFFF',
        backgroundFill: '#3B82F6',
      });
      return;
    }

    if (activeTool === 'loupe') {
      const id = newLayerId();
      addLayer({
        id,
        name: 'Zoom Loupe',
        type: 'loupe',
        zPlacement: 'above',
        visible: true,
        locked: false,
        sourceX: Math.max(0.08, Math.min(0.92, nx)),
        sourceY: Math.max(0.08, Math.min(0.92, ny)),
        targetX: Math.min(0.88, nx + 0.16),
        targetY: Math.max(0.12, ny - 0.14),
        radius: 0.1,
        shape: 'circle',
        zoom: 2.0,
        borderColor: '#FFFFFF',
        showConnector: true,
      });
      useStudioStore.temporal.getState().pause();
      setDrag({
        kind: 'create-box',
        tool: 'loupe',
        startNx: nx,
        startNy: ny,
        layerId: id,
        committedGesture: true,
      });
      return;
    }

    if (activeTool === 'spotlight' || activeTool === 'redact' || activeTool === 'rect' || activeTool === 'ellipse') {
      const id = newLayerId();
      if (activeTool === 'spotlight') {
        addLayer({
          id,
          name: 'Spotlight Dimmer',
          type: 'spotlight',
          zPlacement: 'above',
          visible: true,
          locked: false,
          regions: [{ x: nx, y: ny, w: 0.14, h: 0.12, radius: 12 }],
          dimOpacity: 0.62,
        });
      } else if (activeTool === 'redact') {
        addLayer({
          id,
          name: 'Redacted Region',
          type: 'redact',
          zPlacement: 'above',
          visible: true,
          locked: false,
          x: nx,
          y: ny,
          w: 0.14,
          h: 0.05,
          style: 'frosted',
          solidColor: '#18181B',
          seed: Math.floor(Math.random() * 1000000),
          detectedKind: 'manual',
        });
      } else {
        addLayer({
          id,
          name: activeTool === 'ellipse' ? 'Highlight Oval' : 'Highlight Box',
          type: activeTool,
          zPlacement: 'above',
          visible: true,
          locked: false,
          x: nx,
          y: ny,
          w: 0.14,
          h: 0.1,
          color: '#3B82F6',
          strokeColor: '#3B82F6',
          strokeWidth: 4,
          backgroundFill: null,
          radius: 10,
        });
      }
      useStudioStore.temporal.getState().pause();
      setDrag({
        kind: 'create-box',
        tool: activeTool,
        startNx: nx,
        startNy: ny,
        layerId: id,
        committedGesture: true,
      });
    }
  };

  // Live worst-pixel WCAG meter for selected text layer (falls back cleanly when pill covers background)
  const selectedTextWcag = useMemo(() => {
    if (!selectedLayer || selectedLayer.type !== 'text') return null;
    const ctx = displayCanvasRef.current?.getContext('2d');
    const px = subjectBox.imageX + selectedLayer.x * subjectBox.imageWidth;
    const py = subjectBox.imageY + selectedLayer.y * subjectBox.imageHeight;
    const pw = Math.max(40, selectedLayer.w * subjectBox.imageWidth);
    const ph = Math.max(24, selectedLayer.h * subjectBox.imageHeight);
    if (!ctx) return null;
    return measureWorstPixelWcagContrast(
      ctx,
      px,
      py,
      pw,
      ph,
      selectedLayer.color,
      selectedLayer.backgroundFill
    );
  }, [selectedLayer, subjectBox, displayCanvasRef]);

  // CSS percentage helpers relative to full 1× canvas (`toPct*`) vs active screenshot image (`toImgPct*`).
  const toPctX = (canvasX: number) => `${(canvasX / Math.max(1, canvasWidth)) * 100}%`;
  const toPctY = (canvasY: number) => `${(canvasY / Math.max(1, canvasHeight)) * 100}%`;
  const toImgPctX = (nx: number) => toPctX(subjectBox.imageX + nx * subjectBox.imageWidth);
  const toImgPctY = (ny: number) => toPctY(subjectBox.imageY + ny * subjectBox.imageHeight);

  // Floating mini-toolbar anchor in % clamped inside 18..82% horizontally and 10..88% vertically so edges stay on-stage.
  const toolbarPos = useMemo(() => {
    if (!selectedLayer) return null;
    let anchorX = 0.5;
    let anchorY = 0.12;
    if (selectedLayer.type === 'arrow') {
      anchorX = (selectedLayer.x1 + selectedLayer.x2) / 2;
      anchorY = Math.min(selectedLayer.y1, selectedLayer.y2);
    } else if (selectedLayer.type === 'spotlight') {
      const r = selectedLayer.regions[0];
      if (r) {
        anchorX = r.x + r.w / 2;
        anchorY = r.y;
      }
    } else if (selectedLayer.type === 'loupe') {
      anchorX = selectedLayer.targetX;
      anchorY = selectedLayer.targetY - selectedLayer.radius;
    } else {
      anchorX = selectedLayer.x + selectedLayer.w / 2;
      anchorY = selectedLayer.y;
    }
    const cx = subjectBox.imageX + anchorX * subjectBox.imageWidth;
    const cy = subjectBox.imageY + anchorY * subjectBox.imageHeight;
    const leftPct = Math.max(18, Math.min(82, (cx / canvasWidth) * 100));
    const topPct = Math.max(10, Math.min(88, (cy / canvasHeight) * 100));
    return { leftPct, topPct };
  }, [selectedLayer, subjectBox, canvasWidth, canvasHeight]);

  return (
    <div
      ref={overlayRef}
      onPointerDown={handleStagePointerDown}
      onDoubleClick={(e) => {
        if (activeTool !== 'select' || isCropping) return;
        const { cx, cy } = toCanvasCoords(e.clientX, e.clientY);
        if (
          cx >= subjectBox.frameX &&
          cx <= subjectBox.frameX + subjectBox.frameWidth &&
          cy >= subjectBox.frameY &&
          cy <= subjectBox.frameY + subjectBox.frameHeight
        ) {
          setUi({ isCropping: true });
        }
      }}
      className="absolute inset-0 z-20 select-none"
      style={{
        cursor: activeTool === 'select' ? 'default' : 'crosshair',
      }}
    >
      {/* Magnetic alignment centerlines during active drag */}
      {snapGuides.x && (
        <div
          className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2"
          style={{ backgroundColor: 'var(--accent-primary)' }}
        />
      )}
      {snapGuides.y && (
        <div
          className="pointer-events-none absolute right-0 left-0 top-1/2 h-px -translate-y-1/2"
          style={{ backgroundColor: 'var(--accent-primary)' }}
        />
      )}

      {/* Non-destructive Crop HUD */}
      {isCropping && (
        <div
          className="absolute border-2 border-dashed"
          style={{
            left: toPctX(subjectBox.imageX),
            top: toPctY(subjectBox.imageY),
            width: toPctX(subjectBox.imageWidth),
            height: toPctY(subjectBox.imageHeight),
            borderColor: 'var(--accent-primary)',
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.35)',
          }}
        >
          {/* Rule of thirds lines */}
          <div className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/30" />
          <div className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/30" />
          <div className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/30" />
          <div className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/30" />

          {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const).map((h) => {
            const posClass =
              h === 'nw'
                ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                : h === 'n'
                  ? '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize'
                  : h === 'ne'
                    ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                    : h === 'e'
                      ? 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize'
                      : h === 'se'
                        ? '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                        : h === 's'
                          ? '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize'
                          : h === 'sw'
                            ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                            : 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize';
            return (
              <div
                key={h}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const overlayRect = overlayRef.current?.getBoundingClientRect();
                  const origScreenImgW =
                    ((subjectBox.imageWidth / Math.max(1, canvasWidth)) * (overlayRect?.width ?? canvasWidth));
                  const origScreenImgH =
                    ((subjectBox.imageHeight / Math.max(1, canvasHeight)) * (overlayRect?.height ?? canvasHeight));
                  setDrag({
                    kind: 'crop-handle',
                    handle: h,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origScreenImgW,
                    origScreenImgH,
                    origCrop: { ...subject.crop },
                    committedGesture: false,
                  });
                }}
                className={`absolute h-3 w-3 rounded-sm border border-zinc-950 bg-white shadow ${posClass}`}
              />
            );
          })}
        </div>
      )}

      {/* Interactive SVG Hit Areas & Handles for Annotations */}
      {!isCropping && (
        <svg
          viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
          className="absolute inset-0 h-full w-full overflow-visible"
        >
          {layers.map((layer) => {
            if (!layer.visible) return null;
            const isSelected = selectedLayerIds.includes(layer.id);

            if (layer.type === 'arrow') {
              // Convert normalized endpoints to 1× SVG coordinates and derive Bezier control/midpoint handles.
              const x1 = subjectBox.imageX + layer.x1 * subjectBox.imageWidth;
              const y1 = subjectBox.imageY + layer.y1 * subjectBox.imageHeight;
              const x2 = subjectBox.imageX + layer.x2 * subjectBox.imageWidth;
              const y2 = subjectBox.imageY + layer.y2 * subjectBox.imageHeight;
              const { cx, cy } = computeChordBezierControl(x1, y1, x2, y2, layer.curveOffset);
              const { mx, my } = computeBezierMidpoint(x1, y1, cx, cy, x2, y2);

              return (
                <g key={layer.id}>
                  {/* Wide transparent stroke (28px) provides a generous pointer hit target around thin arrows */}
                  <path
                    d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={28}
                    style={{ cursor: layer.locked ? 'not-allowed' : 'move', pointerEvents: 'stroke' }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      selectLayer(layer.id, e.shiftKey);
                      if (layer.locked) return;
                      const { nx, ny } = toCanvasCoords(e.clientX, e.clientY);
                      setDrag({
                        kind: 'move-layer',
                        layerId: layer.id,
                        startNx: nx,
                        startNy: ny,
                        origSnapshot: JSON.parse(JSON.stringify(layer)),
                        committedGesture: false,
                      });
                    }}
                  />
                  {isSelected && (
                    <>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={cx}
                        y2={cy}
                        stroke="rgba(74,158,255,0.45)"
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                      />
                      <line
                        x1={x2}
                        y1={y2}
                        x2={cx}
                        y2={cy}
                        stroke="rgba(74,158,255,0.45)"
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                      />
                      <circle
                        cx={x1}
                        cy={y1}
                        r={8}
                        fill="#FFFFFF"
                        stroke="#4A9EFF"
                        strokeWidth={2.5}
                        style={{ cursor: 'grab', pointerEvents: 'all' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (layer.locked) return;
                          setDrag({
                            kind: 'arrow-handle',
                            layerId: layer.id,
                            part: 'start',
                            origX1: layer.x1,
                            origY1: layer.y1,
                            origX2: layer.x2,
                            origY2: layer.y2,
                            origCurve: layer.curveOffset,
                            committedGesture: false,
                          });
                        }}
                      />
                      <circle
                        cx={x2}
                        cy={y2}
                        r={8}
                        fill="#FFFFFF"
                        stroke="#4A9EFF"
                        strokeWidth={2.5}
                        style={{ cursor: 'grab', pointerEvents: 'all' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (layer.locked) return;
                          setDrag({
                            kind: 'arrow-handle',
                            layerId: layer.id,
                            part: 'end',
                            origX1: layer.x1,
                            origY1: layer.y1,
                            origX2: layer.x2,
                            origY2: layer.y2,
                            origCurve: layer.curveOffset,
                            committedGesture: false,
                          });
                        }}
                      />
                      <circle
                        cx={mx}
                        cy={my}
                        r={7.5}
                        fill="#4A9EFF"
                        stroke="#FFFFFF"
                        strokeWidth={2}
                        style={{ cursor: 'pointer', pointerEvents: 'all' }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          updateLayer(layer.id, { curveOffset: 0 });
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (layer.locked) return;
                          setDrag({
                            kind: 'arrow-handle',
                            layerId: layer.id,
                            part: 'mid',
                            origX1: layer.x1,
                            origY1: layer.y1,
                            origX2: layer.x2,
                            origY2: layer.y2,
                            origCurve: layer.curveOffset,
                            committedGesture: false,
                          });
                        }}
                      />
                    </>
                  )}
                </g>
              );
            }

            if (layer.type === 'loupe') {
              // Project loupe source sample point, magnified lens center, and radius scaled against min image side.
              const sx = subjectBox.imageX + layer.sourceX * subjectBox.imageWidth;
              const sy = subjectBox.imageY + layer.sourceY * subjectBox.imageHeight;
              const tx = subjectBox.imageX + layer.targetX * subjectBox.imageWidth;
              const ty = subjectBox.imageY + layer.targetY * subjectBox.imageHeight;
              const tr = layer.radius * Math.min(subjectBox.imageWidth, subjectBox.imageHeight);

              return (
                <g key={layer.id}>
                  <circle
                    cx={tx}
                    cy={ty}
                    r={Math.max(24, tr)}
                    fill="transparent"
                    stroke={isSelected ? '#4A9EFF' : 'transparent'}
                    strokeWidth={2}
                    strokeDasharray="6 4"
                    style={{ cursor: layer.locked ? 'not-allowed' : 'move', pointerEvents: 'all' }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      selectLayer(layer.id, e.shiftKey);
                      if (layer.locked) return;
                      const { nx, ny } = toCanvasCoords(e.clientX, e.clientY);
                      setDrag({
                        kind: 'move-layer',
                        layerId: layer.id,
                        startNx: nx,
                        startNy: ny,
                        origSnapshot: JSON.parse(JSON.stringify(layer)),
                        committedGesture: false,
                      });
                    }}
                  />
                  {isSelected && (
                    <>
                      <circle
                        cx={sx}
                        cy={sy}
                        r={10}
                        fill="rgba(74, 158, 255, 0.25)"
                        stroke="#4A9EFF"
                        strokeWidth={2.5}
                        style={{ cursor: 'grab', pointerEvents: 'all' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (layer.locked) return;
                          setDrag({
                            kind: 'loupe-handle',
                            layerId: layer.id,
                            part: 'source',
                            origSourceX: layer.sourceX,
                            origSourceY: layer.sourceY,
                            origTargetX: layer.targetX,
                            origTargetY: layer.targetY,
                            origRadius: layer.radius,
                            committedGesture: false,
                          });
                        }}
                      />
                      <circle
                        cx={tx}
                        cy={ty}
                        r={7}
                        fill="#FFFFFF"
                        stroke="#4A9EFF"
                        strokeWidth={2.5}
                        style={{ cursor: 'grab', pointerEvents: 'all' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (layer.locked) return;
                          setDrag({
                            kind: 'loupe-handle',
                            layerId: layer.id,
                            part: 'target',
                            origSourceX: layer.sourceX,
                            origSourceY: layer.sourceY,
                            origTargetX: layer.targetX,
                            origTargetY: layer.targetY,
                            origRadius: layer.radius,
                            committedGesture: false,
                          });
                        }}
                      />
                      <circle
                        cx={tx + tr}
                        cy={ty}
                        r={6.5}
                        fill="#4A9EFF"
                        stroke="#FFFFFF"
                        strokeWidth={2}
                        style={{ cursor: 'ew-resize', pointerEvents: 'all' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (layer.locked) return;
                          setDrag({
                            kind: 'loupe-handle',
                            layerId: layer.id,
                            part: 'radius',
                            origSourceX: layer.sourceX,
                            origSourceY: layer.sourceY,
                            origTargetX: layer.targetX,
                            origTargetY: layer.targetY,
                            origRadius: layer.radius,
                            committedGesture: false,
                          });
                        }}
                      />
                    </>
                  )}
                </g>
              );
            }

            // Box-based layers (spotlight, redact, text, rect, ellipse, step-badge, image)
            const box =
              layer.type === 'spotlight'
                ? layer.regions[0] ?? { x: 0.25, y: 0.25, w: 0.3, h: 0.2 }
                : layer;

            const bx = subjectBox.imageX + box.x * subjectBox.imageWidth;
            const by = subjectBox.imageY + box.y * subjectBox.imageHeight;
            const bw = Math.max(24, box.w * subjectBox.imageWidth);
            const bh = Math.max(24, box.h * subjectBox.imageHeight);

            return (
              <g key={layer.id}>
                <rect
                  x={bx}
                  y={by}
                  width={bw}
                  height={bh}
                  fill="transparent"
                  stroke={isSelected ? '#4A9EFF' : 'transparent'}
                  strokeWidth={2}
                  strokeDasharray={isSelected ? '5 3' : undefined}
                  style={{ cursor: layer.locked ? 'not-allowed' : 'move', pointerEvents: 'all' }}
                  onDoubleClick={(e) => {
                    if (layer.type === 'text') {
                      e.stopPropagation();
                      setEditingTextId(layer.id);
                    }
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    selectLayer(layer.id, e.shiftKey);
                    if (layer.locked) return;
                    const { nx, ny } = toCanvasCoords(e.clientX, e.clientY);
                    setDrag({
                      kind: 'move-layer',
                      layerId: layer.id,
                      startNx: nx,
                      startNy: ny,
                      origSnapshot: JSON.parse(JSON.stringify(layer)),
                      committedGesture: false,
                    });
                  }}
                />
                {isSelected && !layer.locked && layer.type !== 'step-badge' && (
                  <>
                    {(
                      [
                        { h: 'nw', cx: bx, cy: by },
                        { h: 'ne', cx: bx + bw, cy: by },
                        { h: 'se', cx: bx + bw, cy: by + bh },
                        { h: 'sw', cx: bx, cy: by + bh },
                      ] as const
                    ).map((pt) => (
                      <rect
                        key={pt.h}
                        x={pt.cx - 5.5}
                        y={pt.cy - 5.5}
                        width={11}
                        height={11}
                        rx={2.5}
                        fill="#FFFFFF"
                        stroke="#4A9EFF"
                        strokeWidth={2}
                        style={{
                          cursor: pt.h === 'nw' || pt.h === 'se' ? 'nwse-resize' : 'nesw-resize',
                          pointerEvents: 'all',
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          const { nx, ny } = toCanvasCoords(e.clientX, e.clientY);
                          setDrag({
                            kind: 'resize-box',
                            layerId: layer.id,
                            handle: pt.h,
                            startNx: nx,
                            startNy: ny,
                            origX: box.x,
                            origY: box.y,
                            origW: box.w,
                            origH: box.h,
                            isSpotlight: layer.type === 'spotlight',
                            committedGesture: false,
                          });
                        }}
                      />
                    ))}
                  </>
                )}
              </g>
            );
          })}
        </svg>
      )}

      {/* Inline Text Editor overlay (Section 5.3 & 6.2 #5 Escape / Enter) */}
      {editingTextId &&
        (() => {
          const tLayer = layers.find((l) => l.id === editingTextId && l.type === 'text');
          if (!tLayer || tLayer.type !== 'text') return null;
          return (
            <textarea
              ref={textAreaRef}
              value={tLayer.text ?? ''}
              onChange={(e) => updateLayer(tLayer.id, { text: e.target.value })}
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault();
                  setEditingTextId(null);
                }
              }}
              onBlur={() => setEditingTextId(null)}
              rows={2}
              style={{
                left: toImgPctX(tLayer.x),
                top: toImgPctY(tLayer.y),
                minWidth: '160px',
                color: tLayer.color,
                backgroundColor: tLayer.backgroundFill ?? 'rgba(12, 12, 16, 0.88)',
                border: '2px solid var(--accent-primary)',
              }}
              className="absolute z-30 rounded-lg px-2.5 py-1.5 text-sm font-semibold shadow-xl outline-none"
            />
          );
        })()}

      {/* Contextual Floating Mini-Toolbar above (or below when near top) */}
      {selectedLayer && toolbarPos && !editingTextId && !isCropping && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: `${toolbarPos.leftPct}%`,
            top: `${toolbarPos.topPct}%`,
            transform:
              toolbarPos.topPct < 24
                ? 'translate(-50%, 16px)'
                : 'translate(-50%, calc(-100% - 12px))',
            backgroundColor: 'var(--surface-popover)',
            border: '1px solid var(--border-strong)',
            color: 'var(--text-primary)',
          }}
          className="absolute z-30 flex flex-wrap items-center gap-1 rounded-xl px-2 py-1 shadow-2xl"
        >
          {/* Arrow controls */}
          {selectedLayer.type === 'arrow' && (
            <>
              <button
                type="button"
                onClick={() => updateLayer(selectedLayer.id, { headStart: !selectedLayer.headStart })}
                className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: selectedLayer.headStart ? 'var(--accent-primary)' : 'var(--surface-raised)',
                  color: selectedLayer.headStart ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                }}
                title="Toggle Start Arrowhead"
              >
                <ArrowLeftRight className="inline h-3 w-3" /> Start
              </button>
              <button
                type="button"
                onClick={() => updateLayer(selectedLayer.id, { headEnd: !selectedLayer.headEnd })}
                className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: selectedLayer.headEnd ? 'var(--accent-primary)' : 'var(--surface-raised)',
                  color: selectedLayer.headEnd ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                }}
                title="Toggle End Arrowhead"
              >
                End
              </button>
              <button
                type="button"
                onClick={() => updateLayer(selectedLayer.id, { dashed: !selectedLayer.dashed })}
                className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: selectedLayer.dashed ? 'var(--accent-primary)' : 'var(--surface-raised)',
                  color: selectedLayer.dashed ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                }}
                title="Dashed Line"
              >
                <Minus className="inline h-3 w-3" /> Dash
              </button>
              <select
                value={selectedLayer.strokeWidth}
                onChange={(e) => updateLayer(selectedLayer.id, { strokeWidth: Number(e.target.value) })}
                aria-label="Arrow stroke width"
                className="h-6 rounded px-1 font-mono text-[11px]"
                style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--text-primary)' }}
              >
                {[2, 4, 6, 8].map((w) => (
                  <option key={w} value={w}>
                    {w}px
                  </option>
                ))}
              </select>
            </>
          )}

          {/* Redact style switcher */}
          {selectedLayer.type === 'redact' && (
            <>
              {(['frosted', 'solid', 'mosaic'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => updateLayer(selectedLayer.id, { style: st })}
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium capitalize"
                  style={{
                    backgroundColor: selectedLayer.style === st ? 'var(--accent-primary)' : 'var(--surface-raised)',
                    color: selectedLayer.style === st ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                  }}
                >
                  {st}
                </button>
              ))}
              {selectedLayer.style === 'solid' && (
                <input
                  type="color"
                  value={selectedLayer.solidColor}
                  onChange={(e) => updateLayer(selectedLayer.id, { solidColor: e.target.value })}
                  aria-label="Solid redaction color"
                  className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                />
              )}
            </>
          )}

          {/* Spotlight controls */}
          {selectedLayer.type === 'spotlight' && (
            <div className="flex items-center gap-1 px-1 text-[11px]">
              <span style={{ color: 'var(--text-muted)' }}>Dim</span>
              {[0.38, 0.62, 0.8].map((op) => (
                <button
                  key={op}
                  type="button"
                  onClick={() => updateLayer(selectedLayer.id, { dimOpacity: op })}
                  className="rounded px-1.5 py-0.5 font-mono"
                  style={{
                    backgroundColor:
                      Math.abs(selectedLayer.dimOpacity - op) < 0.05
                        ? 'var(--accent-primary)'
                        : 'var(--surface-raised)',
                    color:
                      Math.abs(selectedLayer.dimOpacity - op) < 0.05
                        ? 'var(--accent-foreground)'
                        : 'var(--text-secondary)',
                  }}
                >
                  {Math.round(op * 100)}%
                </button>
              ))}
            </div>
          )}

          {/* Loupe controls */}
          {selectedLayer.type === 'loupe' && (
            <>
              <button
                type="button"
                onClick={() =>
                  updateLayer(selectedLayer.id, {
                    shape: selectedLayer.shape === 'circle' ? 'rounded-rect' : 'circle',
                  })
                }
                className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--text-primary)' }}
              >
                {selectedLayer.shape === 'circle' ? 'Circle' : 'Rounded'}
              </button>
              {[1.5, 2, 2.5, 3].map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => updateLayer(selectedLayer.id, { zoom: z })}
                  className="rounded px-1.5 py-0.5 font-mono text-[11px]"
                  style={{
                    backgroundColor: selectedLayer.zoom === z ? 'var(--accent-primary)' : 'var(--surface-raised)',
                    color: selectedLayer.zoom === z ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                  }}
                >
                  {z}x
                </button>
              ))}
            </>
          )}

          {/* Text Callout controls + Worst-Pixel WCAG contrast meter */}
          {selectedLayer.type === 'text' && (
            <>
              <button
                type="button"
                onClick={() => setEditingTextId(selectedLayer.id)}
                className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--text-primary)' }}
              >
                Edit
              </button>
              <select
                value={selectedLayer.fontSize ?? 22}
                onChange={(e) => updateLayer(selectedLayer.id, { fontSize: Number(e.target.value) })}
                aria-label="Text font size"
                className="h-6 rounded px-1 font-mono text-[11px]"
                style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--text-primary)' }}
              >
                {[16, 18, 22, 26, 32, 40].map((s) => (
                  <option key={s} value={s}>
                    {s}px
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  updateLayer(selectedLayer.id, {
                    backgroundFill: selectedLayer.backgroundFill ? null : '#09090B',
                  })
                }
                className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: selectedLayer.backgroundFill ? 'var(--accent-primary)' : 'var(--surface-raised)',
                  color: selectedLayer.backgroundFill ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                }}
              >
                Pill
              </button>
              {selectedTextWcag !== null && (
                <button
                  type="button"
                  onClick={() =>
                    updateLayer(selectedLayer.id, {
                      color: '#FFFFFF',
                      backgroundFill: '#09090B',
                    })
                  }
                  title="Worst-pixel WCAG contrast ratio against underlying pixels (click to auto-fix >= 4.5:1)"
                  className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                  style={{
                    backgroundColor:
                      selectedTextWcag >= 4.5
                        ? 'rgba(52, 211, 153, 0.16)'
                        : 'rgba(245, 158, 11, 0.2)',
                    color: selectedTextWcag >= 4.5 ? 'var(--status-success)' : '#F59E0B',
                  }}
                >
                  WCAG {selectedTextWcag}:1
                </button>
              )}
            </>
          )}

          {/* Rect / Ellipse stroke & fill tint */}
          {(selectedLayer.type === 'rect' || selectedLayer.type === 'ellipse') && (
            <>
              <button
                type="button"
                onClick={() =>
                  updateLayer(selectedLayer.id, {
                    backgroundFill: selectedLayer.backgroundFill ? null : `${selectedLayer.color}2E`,
                  })
                }
                className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: selectedLayer.backgroundFill ? 'var(--accent-primary)' : 'var(--surface-raised)',
                  color: selectedLayer.backgroundFill ? 'var(--accent-foreground)' : 'var(--text-secondary)',
                }}
              >
                Fill
              </button>
              <select
                value={selectedLayer.strokeWidth ?? 4}
                onChange={(e) => updateLayer(selectedLayer.id, { strokeWidth: Number(e.target.value) })}
                aria-label="Shape stroke width"
                className="h-6 rounded px-1 font-mono text-[11px]"
                style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--text-primary)' }}
              >
                {[2, 4, 6, 8].map((w) => (
                  <option key={w} value={w}>
                    {w}px
                  </option>
                ))}
              </select>
            </>
          )}

          {/* Step badge number stepper */}
          {selectedLayer.type === 'step-badge' && (
            <div className="flex items-center gap-1 px-0.5 text-[11px]">
              <button
                type="button"
                onClick={() =>
                  updateLayer(selectedLayer.id, {
                    stepNumber: Math.max(1, (selectedLayer.stepNumber ?? 1) - 1),
                  })
                }
                className="h-5 w-5 rounded font-mono"
                style={{ backgroundColor: 'var(--surface-raised)' }}
              >
                -
              </button>
              <span className="font-mono font-semibold">#{selectedLayer.stepNumber ?? 1}</span>
              <button
                type="button"
                onClick={() =>
                  updateLayer(selectedLayer.id, {
                    stepNumber: Math.min(99, (selectedLayer.stepNumber ?? 1) + 1),
                  })
                }
                className="h-5 w-5 rounded font-mono"
                style={{ backgroundColor: 'var(--surface-raised)' }}
              >
                +
              </button>
            </div>
          )}

          {/* Shared Color Swatches where applicable */}
          {selectedLayer.type !== 'spotlight' && selectedLayer.type !== 'redact' && (
            <div className="flex items-center gap-0.5 px-1">
              {SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => {
                    if (selectedLayer.type === 'loupe') {
                      updateLayer(selectedLayer.id, { borderColor: hex });
                    } else if (selectedLayer.type === 'rect' || selectedLayer.type === 'ellipse') {
                      updateLayer(selectedLayer.id, { color: hex, strokeColor: hex });
                    } else if (selectedLayer.type === 'step-badge') {
                      updateLayer(selectedLayer.id, { backgroundFill: hex });
                    } else {
                      updateLayer(selectedLayer.id, { color: hex });
                    }
                  }}
                  aria-label={`Color ${hex}`}
                  className="h-4 w-4 rounded-full border border-white/25 transition hover:scale-110"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          )}

          {/* Frame Tuck (Above/Below) + Duplicate + Delete */}
          {(selectedLayer.type === 'arrow' ||
            selectedLayer.type === 'text' ||
            selectedLayer.type === 'rect' ||
            selectedLayer.type === 'ellipse' ||
            selectedLayer.type === 'step-badge' ||
            selectedLayer.type === 'image') && (
            <button
              type="button"
              onClick={() =>
                updateLayer(selectedLayer.id, {
                  zPlacement: selectedLayer.zPlacement === 'below' ? 'above' : 'below',
                })
              }
              title="Toggle Above / Below Mockup Frame"
              className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium"
              style={{
                backgroundColor:
                  selectedLayer.zPlacement === 'below' ? 'var(--accent-primary)' : 'var(--surface-raised)',
                color:
                  selectedLayer.zPlacement === 'below'
                    ? 'var(--accent-foreground)'
                    : 'var(--text-secondary)',
              }}
            >
              <Layers className="h-3 w-3" />
              <span>{selectedLayer.zPlacement === 'below' ? 'Behind' : 'Above'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => duplicateLayer(selectedLayer.id)}
            title="Duplicate Layer"
            className="inline-flex h-6 w-6 items-center justify-center rounded hover:opacity-85"
            style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--text-secondary)' }}
          >
            <Copy className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={deleteSelectedLayers}
            title="Delete Selected (Del)"
            className="inline-flex h-6 w-6 items-center justify-center rounded hover:opacity-85"
            style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--status-danger)' }}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      )}
    </div>
  );
}
