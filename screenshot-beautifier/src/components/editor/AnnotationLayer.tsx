/**
 * Interactive Stage Annotation & Privacy Redaction SVG Overlay
 *
 * Architectural Role:
 * Provides interactive hit-testing, creation dragging, selection outlines, resize/curve handles,
 * live magnetic snap alignment guides, and inline `<textarea>` text editing overlaid directly
 * on top of the Canvas 2D stage in DistriDash Screenshot Beautifier.
 *
 * Coordinate Spaces & Invariants:
 * - Annotations live in normalized `0..1` UV coordinates relative to either `"content"`
 *   (the screenshot card inside 3D perspective/homography) or `"canvas"` (the 2D output frame).
 * - `stageGeometry.ts` maps between screen pixels and normalized anchor UVs (`toScreen`, `fromScreen`,
 *   `quad`) so hit targets and handles track tilted 3D cards accurately without duplicating render math.
 * - Pointer drags coalesce undo history via `drag:<id>:<handle>` or `create:<timestamp>` keys.
 * - Holding `Shift` constrains movement to horizontal/vertical axes, arrows to 15° increments,
 *   and boxes to squares; holding `Alt` bypasses magnetic snap alignment (`computeSnap`).
 *
 * Primary Exports:
 * - `AnnotationLayer`: SVG interaction layer + creation veil + `TextEditorOverlay`.
 * - `computeDragPatch`: Pure drag-delta solver used by pointer handlers (and unit tests).
 */
import { type PointerEvent as RPE, type RefObject, useEffect, useRef, useState } from "react";
import type { Point } from "../../engine/math/geometry";
import { fontStack } from "../../engine/render/fonts";
import type {
  Annotation,
  AnnotationAnchor,
  ArrowAnnotation,
  LoupeAnnotation,
  RectAnnotation,
  RedactAnnotation,
  StepAnnotation,
  TextAnnotation,
} from "../../engine/scene/types";
import { useStudioStore } from "../../state/store";
import {
  type Geo,
  type SnapGuide,
  anchorSize,
  annotationCenterUV,
  arrowPoints,
  computeSnap,
  curveFromMid,
  fromScreen,
  loupeBox,
  quad,
  stepBox,
  textBox,
  toScreen,
} from "./stageGeometry";

/** Interactive handle identifier for drag-to-move, resize, endpoint, or Bezier curve control. */
type Handle =
  | "move"
  | "p1"
  | "p2"
  | "mid"
  | "size"
  | "nw"
  | "n"
  | "ne"
  | "e"
  | "se"
  | "s"
  | "sw"
  | "w";

/** Active pointer drag state retained in a ref between `pointerdown`, `pointermove`, and `pointerup`. */
interface Drag {
  /** Annotation ID being dragged or created. */
  id: string;
  /** Which handle or region initiated the drag. */
  handle: Handle;
  /** Initial pointer position in stage-local CSS pixels. */
  start: Point;
  /** Snapshot of the annotation prior to starting the drag gesture. */
  orig: Annotation;
  /** Captured pointer ID to filter multi-touch or stray pointer events. */
  pointerId: number;
  /** True once pointer travel exceeds the 2px click-vs-drag deadzone. */
  moved: boolean;
  /** True when the drag started from an active creation tool rather than selection handles. */
  creating?: boolean;
  /** History coalescing key shared across the entire creation gesture. */
  createKey?: string;
}

/** Serialize polygon corner points into an SVG `<polygon points="..." />` attribute string. */
const ptsStr = (p: Point[]) => p.map((q) => `${q.x},${q.y}`).join(" ");

/**
 * Interactive SVG annotation overlay rendered cleanly above the Canvas 2D stage.
 * Handles tool-based creation (`text`, `arrow`, `rect`, `redact`, `step`, `loupe`),
 * selection/resize handles, live magnetic snap guides, and double-click inline text editing.
 */
export function AnnotationLayer({
  geo,
  containerRef,
}: {
  geo: Geo;
  containerRef: RefObject<HTMLDivElement | null>;
}) {
  const annotations = useStudioStore((s) => s.scene.annotations);
  const selection = useStudioStore((s) => s.selection);
  const activeTool = useStudioStore((s) => s.activeTool);
  const editingTextId = useStudioStore((s) => s.editingTextId);

  const setSelection = useStudioStore((s) => s.setSelection);
  const setActiveTool = useStudioStore((s) => s.setActiveTool);
  const setEditingTextId = useStudioStore((s) => s.setEditingTextId);
  const addAnnotation = useStudioStore((s) => s.addAnnotation);
  const updateAnnotation = useStudioStore((s) => s.updateAnnotation);

  const drag = useRef<Drag | null>(null);
  const moveRafRef = useRef<number | null>(null);
  const pendingMoveRef = useRef<{ p: Point; shift: boolean; alt: boolean } | null>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);

  const W = geo.layout.canvas.width * geo.zoom;
  const H = geo.layout.canvas.height * geo.zoom;

  /** Convert viewport client coordinates into CSS pixel coordinates relative to `containerRef`. */
  const localPoint = (e: { clientX: number; clientY: number }): Point => {
    const r = containerRef.current?.getBoundingClientRect();
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: 0, y: 0 };
  };

  /** Solve incremental patch + magnetic snap guides for the active drag and push to store. */
  const applyDragMove = (d: Drag, p: Point, shift: boolean, alt: boolean) => {
    const { patch, guides } = computeDragPatch(geo, d, p, shift, alt, annotations);
    setSnapGuides(guides);
    if (patch) {
      updateAnnotation(
        d.id,
        patch,
        d.creating ? d.createKey : `drag:${d.id}:${d.handle}`,
      );
    }
  };
  const applyDragMoveRef = useRef(applyDragMove);
  applyDragMoveRef.current = applyDragMove;

  /** Coalesces annotation drag updates to one store update per animation frame. */
  const scheduleMove = (p: Point, shift: boolean, alt: boolean) => {
    pendingMoveRef.current = { p, shift, alt };
    if (moveRafRef.current === null) {
      moveRafRef.current = requestAnimationFrame(() => {
        moveRafRef.current = null;
        const d = drag.current;
        const next = pendingMoveRef.current;
        pendingMoveRef.current = null;
        if (d && next) applyDragMoveRef.current(d, next.p, next.shift, next.alt);
      });
    }
  };

  /** Clean up queued drag frame and reset transient draft state on unmount. */
  useEffect(() => {
    return () => {
      if (moveRafRef.current !== null) {
        cancelAnimationFrame(moveRafRef.current);
        moveRafRef.current = null;
      }
      if (drag.current?.moved) {
        useStudioStore.getState().setInteracting(false);
      }
    };
  }, []);

  /** Start moving or resizing an existing annotation when `activeTool === "select"`. */
  const beginHandleDrag = (e: RPE<Element>, a: Annotation, handle: Handle) => {
    if (e.button !== 0 || activeTool !== "select") return;
    e.stopPropagation();
    e.preventDefault();
    setSelection(a.id);
    if (editingTextId && editingTextId !== a.id) setEditingTextId(null);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = {
      id: a.id,
      handle,
      start: localPoint(e),
      orig: a,
      pointerId: e.pointerId,
      moved: false,
    };
  };

  const onMove = (e: RPE<Element>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const p = localPoint(e);
    // Require >=2px pointer travel before mutating state so simple clicks remain clean selections.
    if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) < 2) return;
    if (!d.moved) {
      d.moved = true;
      useStudioStore.getState().setInteracting(true);
    }
    scheduleMove(p, e.shiftKey, e.altKey);
  };

  const onUp = (e: RPE<Element>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (moveRafRef.current !== null) {
      cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
    const pending = pendingMoveRef.current;
    pendingMoveRef.current = null;
    if (pending) applyDragMoveRef.current(d, pending.p, pending.shift, pending.alt);
    drag.current = null;
    setSnapGuides([]);
    useStudioStore.getState().setInteracting(false);
    if (d.creating) {
      finishCreate(d, localPoint(e));
    }
  };

  /** Finalize drag-created arrows/boxes; expand tiny single-click drops (<10px) to sensible defaults. */
  const finishCreate = (d: Drag, p: Point) => {
    const current = useStudioStore.getState().scene.annotations.find((x) => x.id === d.id);
    if (!current) return;
    const tiny = Math.hypot(p.x - d.start.x, p.y - d.start.y) < 10;
    if (tiny) {
      if (current.kind === "arrow") {
        updateAnnotation(
          current.id,
          { x2: current.x1 + 0.18, y2: current.y1 + 0.14 } as Partial<Annotation>,
          d.createKey,
        );
      } else if (current.kind === "rect" || current.kind === "redact") {
        const w = current.kind === "redact" ? 0.24 : 0.28;
        const h = current.kind === "redact" ? 0.07 : 0.16;
        updateAnnotation(
          current.id,
          {
            x: Math.max(0.02, current.x - w / 2),
            y: Math.max(0.02, current.y - h / 2),
            w,
            h,
          } as Partial<Annotation>,
          d.createKey,
        );
      }
    }
    setActiveTool("select");
    setSelection(current.id);
  };

  /** Handle pointer-down on the creation veil: places single-click tools or initiates drag-to-draw. */
  const onCreateDown = (e: RPE<HTMLDivElement>) => {
    if (e.button !== 0 || activeTool === "select") return;
    e.preventDefault();
    e.stopPropagation();
    const p = localPoint(e);
    const c = fromScreen(geo, "content", p.x, p.y);
    const inside = Boolean(c && c.x >= 0 && c.x <= 1 && c.y >= 0 && c.y <= 1);
    // Place text/arrow/step annotations in "canvas" space automatically when clicked outside the card.
    let anchor: AnnotationAnchor = "content";
    if (!inside && (activeTool === "text" || activeTool === "arrow" || activeTool === "step")) {
      anchor = "canvas";
    }
    const n = fromScreen(geo, anchor, p.x, p.y);
    if (!n) return;

    const clampedX = anchor === "content" ? Math.min(0.98, Math.max(0.02, n.x)) : n.x;
    const clampedY = anchor === "content" ? Math.min(0.98, Math.max(0.02, n.y)) : n.y;

    if (activeTool === "text") {
      const id = addAnnotation("text", { anchor, x: clampedX, y: clampedY });
      setActiveTool("select");
      setSelection(id);
      setEditingTextId(id);
      return;
    }

    if (activeTool === "step") {
      addAnnotation("step", { anchor, x: clampedX, y: clampedY });
      return;
    }

    if (activeTool === "loupe") {
      const id = addAnnotation("loupe", { anchor: "content", x: clampedX, y: clampedY });
      setActiveTool("select");
      setSelection(id);
      return;
    }

    const createKey = `create:${Date.now()}`;
    let id: string;
    if (activeTool === "arrow") {
      id = addAnnotation(
        "arrow",
        { anchor, x1: clampedX, y1: clampedY, x2: clampedX, y2: clampedY },
        { coalesce: createKey },
      );
    } else {
      id = addAnnotation(
        activeTool === "redact" ? "redact" : "rect",
        { anchor: "content", x: clampedX, y: clampedY, w: 0, h: 0 },
        { coalesce: createKey },
      );
    }

    const created = useStudioStore.getState().scene.annotations.find((a) => a.id === id);
    if (!created) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    useStudioStore.getState().setInteracting(true);
    drag.current = {
      id,
      handle: activeTool === "arrow" ? "p2" : "se",
      start: p,
      orig: created,
      pointerId: e.pointerId,
      moved: true,
      creating: true,
      createKey,
    };
  };

  const onCreateMove = (e: RPE<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !d.creating || d.pointerId !== e.pointerId) return;
    scheduleMove(localPoint(e), e.shiftKey, e.altKey);
  };

  const hs = 14;

  return (
    <>
      {activeTool !== "select" && (
        <div
          className="absolute inset-0 z-20"
          style={{ cursor: activeTool === "text" ? "text" : "crosshair" }}
          onPointerDown={onCreateDown}
          onPointerMove={onCreateMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onLostPointerCapture={onUp}
          aria-hidden="true"
        />
      )}

      <svg
        className="sc-ann-layer"
        style={{ left: 0, top: 0, width: W, height: H, pointerEvents: "none" }}
        width={W}
        height={H}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onLostPointerCapture={onUp}
        aria-hidden="true"
      >
        {/* Snap alignment guides shown actively during move drags */}
        {snapGuides.map((g, i) => {
          const p0 =
            g.axis === "x"
              ? toScreen(geo, g.anchor, g.pos, 0)
              : toScreen(geo, g.anchor, 0, g.pos);
          const p1 =
            g.axis === "x"
              ? toScreen(geo, g.anchor, g.pos, 1)
              : toScreen(geo, g.anchor, 1, g.pos);
          return (
            <line
              key={i}
              className="sc-snap-line"
              x1={p0.x}
              y1={p0.y}
              x2={p1.x}
              y2={p1.y}
            />
          );
        })}

        {annotations.map((a) => {
          const sel = a.id === selection;
          if (editingTextId === a.id) return null;
          if (a.kind === "arrow") {
            return (
              <ArrowShape
                key={a.id}
                a={a}
                geo={geo}
                sel={sel}
                tool={activeTool}
                begin={beginHandleDrag}
                hs={hs}
              />
            );
          }
          if (a.kind === "text") {
            return (
              <TextShape
                key={a.id}
                a={a}
                geo={geo}
                sel={sel}
                tool={activeTool}
                begin={beginHandleDrag}
                onDoubleClick={() => setEditingTextId(a.id)}
                hs={hs}
              />
            );
          }
          if (a.kind === "step") {
            return (
              <StepShape
                key={a.id}
                a={a}
                geo={geo}
                sel={sel}
                tool={activeTool}
                begin={beginHandleDrag}
                hs={hs}
              />
            );
          }
          if (a.kind === "loupe") {
            return (
              <LoupeShape
                key={a.id}
                a={a}
                geo={geo}
                sel={sel}
                tool={activeTool}
                begin={beginHandleDrag}
                hs={hs}
              />
            );
          }
          return (
            <BoxShape
              key={a.id}
              a={a}
              geo={geo}
              sel={sel}
              tool={activeTool}
              begin={beginHandleDrag}
              hs={hs}
            />
          );
        })}
      </svg>

      {editingTextId && (
        <TextEditorOverlay
          key={editingTextId}
          geo={geo}
          annotation={annotations.find((x) => x.id === editingTextId) as TextAnnotation | undefined}
        />
      )}
    </>
  );
}

type BeginFn = (e: RPE<Element>, a: Annotation, h: Handle) => void;

/** Circular interactive SVG handle for arrow endpoints, curve midpoints, and corner scale grips. */
function Dot({
  p,
  hs,
  mid,
  onDown,
  label,
}: {
  p: Point;
  hs: number;
  mid?: boolean;
  onDown: (e: RPE<Element>) => void;
  label: string;
}) {
  const r = mid ? 5.5 : hs / 2;
  return (
    <circle
      className={`sc-ann-handle${mid ? " mid" : ""}`}
      cx={p.x}
      cy={p.y}
      r={r}
      onPointerDown={onDown}
      style={{ cursor: mid ? "grab" : "crosshair" }}
    >
      <title>{label}</title>
    </circle>
  );
}

/** SVG hit target and 3-handle control overlay (`p1` start, `p2` tip, `mid` quadratic Bezier bend) for `ArrowAnnotation`. */
function ArrowShape({
  a,
  geo,
  sel,
  tool,
  begin,
  hs,
}: {
  a: ArrowAnnotation;
  geo: Geo;
  sel: boolean;
  tool: string;
  begin: BeginFn;
  hs: number;
}) {
  const ap = arrowPoints(geo, a);
  const S = ap.S;
  const sc = (q: Point) => toScreen(geo, a.anchor, q.x / S.w, q.y / S.h);
  const p1 = sc(ap.p1);
  const p2 = sc(ap.p2);
  const c = sc(ap.ctrl);
  const m = sc(ap.mid);
  const d = `M${p1.x} ${p1.y} Q${c.x} ${c.y} ${p2.x} ${p2.y}`;
  const strokeW = Math.max(16, a.width * geo.layout.k * geo.zoom + 10);

  return (
    <g>
      {tool === "select" && (
        <path
          className="sc-ann-hit-line"
          d={d}
          strokeWidth={strokeW}
          strokeLinecap="round"
          onPointerDown={(e) => begin(e, a, "move")}
        />
      )}
      {sel && (
        <>
          <Dot p={p1} hs={hs} onDown={(e) => begin(e, a, "p1")} label="Arrow start" />
          <Dot p={p2} hs={hs} onDown={(e) => begin(e, a, "p2")} label="Arrow tip" />
          <Dot p={m} hs={hs} mid onDown={(e) => begin(e, a, "mid")} label="Curve arrow" />
        </>
      )}
    </g>
  );
}

/** SVG hit quad, selection outline, and proportional resize grip for `TextAnnotation`. */
function TextShape({
  a,
  geo,
  sel,
  tool,
  begin,
  onDoubleClick,
  hs,
}: {
  a: TextAnnotation;
  geo: Geo;
  sel: boolean;
  tool: string;
  begin: BeginFn;
  onDoubleClick: () => void;
  hs: number;
}) {
  const box = textBox(geo, a);
  const q = quad(geo, a.anchor, box);
  return (
    <g>
      {tool === "select" && (
        <polygon
          className="sc-ann-hit"
          points={ptsStr(q)}
          onPointerDown={(e) => begin(e, a, "move")}
          onDoubleClick={onDoubleClick}
        />
      )}
      {sel && (
        <>
          <polygon className="sc-ann-outline" points={ptsStr(q)} />
          <Dot p={q[2]} hs={hs - 2} onDown={(e) => begin(e, a, "size")} label="Resize text" />
        </>
      )}
    </g>
  );
}

/** SVG hit quad, selection outline, and radius scale grip for `StepAnnotation`. */
function StepShape({
  a,
  geo,
  sel,
  tool,
  begin,
  hs,
}: {
  a: StepAnnotation;
  geo: Geo;
  sel: boolean;
  tool: string;
  begin: BeginFn;
  hs: number;
}) {
  const box = stepBox(geo, a);
  const q = quad(geo, a.anchor, box);
  return (
    <g>
      {tool === "select" && (
        <polygon className="sc-ann-hit" points={ptsStr(q)} onPointerDown={(e) => begin(e, a, "move")} />
      )}
      {sel && (
        <>
          <polygon className="sc-ann-outline" points={ptsStr(q)} />
          <Dot p={q[2]} hs={hs - 2} onDown={(e) => begin(e, a, "size")} label="Resize badge" />
        </>
      )}
    </g>
  );
}

/** SVG hit quad, selection outline, and magnification radius grip for `LoupeAnnotation`. */
function LoupeShape({
  a,
  geo,
  sel,
  tool,
  begin,
  hs,
}: {
  a: LoupeAnnotation;
  geo: Geo;
  sel: boolean;
  tool: string;
  begin: BeginFn;
  hs: number;
}) {
  const box = loupeBox(geo, a);
  const q = quad(geo, a.anchor, box);
  return (
    <g>
      {tool === "select" && (
        <polygon className="sc-ann-hit" points={ptsStr(q)} onPointerDown={(e) => begin(e, a, "move")} />
      )}
      {sel && (
        <>
          <polygon className="sc-ann-outline" points={ptsStr(q)} />
          <Dot p={q[2]} hs={hs - 2} onDown={(e) => begin(e, a, "size")} label="Resize zoom loupe" />
        </>
      )}
    </g>
  );
}

/**
 * SVG hit quad, dashed/accent selection border, and 8-handle corner/edge resize grips
 * shared by `RectAnnotation` highlights and `RedactAnnotation` privacy masks.
 */
function BoxShape({
  a,
  geo,
  sel,
  tool,
  begin,
}: {
  a: RectAnnotation | RedactAnnotation;
  geo: Geo;
  sel: boolean;
  tool: string;
  begin: BeginFn;
  hs: number;
}) {
  const S = anchorSize(geo, a.anchor);
  const r = { left: a.x * S.w, top: a.y * S.h, width: a.w * S.w, height: a.h * S.h };
  const q = quad(geo, a.anchor, r);
  const mid = (i: number, j: number): Point => ({
    x: (q[i]!.x + q[j]!.x) / 2,
    y: (q[i]!.y + q[j]!.y) / 2,
  });

  const handles: [Handle, Point][] = [
    ["nw", q[0]],
    ["n", mid(0, 1)],
    ["ne", q[1]],
    ["e", mid(1, 2)],
    ["se", q[2]],
    ["s", mid(2, 3)],
    ["sw", q[3]],
    ["w", mid(3, 0)],
  ];
  const cursors: Record<string, string> = {
    nw: "nwse-resize",
    se: "nwse-resize",
    ne: "nesw-resize",
    sw: "nesw-resize",
    n: "ns-resize",
    s: "ns-resize",
    e: "ew-resize",
    w: "ew-resize",
  };

  return (
    <g>
      {tool === "select" && (
        <polygon className="sc-ann-hit" points={ptsStr(q)} onPointerDown={(e) => begin(e, a, "move")} />
      )}
      {(sel || a.kind === "redact") && (
        <polygon
          className={`sc-ann-outline${a.kind === "redact" ? " redact" : ""}${sel ? "" : " idle"}`}
          points={ptsStr(q)}
        />
      )}
      {sel &&
        handles.map(([h, p]) => (
          <rect
            key={h}
            className="sc-ann-handle"
            x={p.x - 5}
            y={p.y - 5}
            width={10}
            height={10}
            rx={3}
            style={{ cursor: cursors[h] }}
            onPointerDown={(e) => begin(e, a, h)}
          />
        ))}
    </g>
  );
}

/**
 * Floating inline `<textarea>` editor positioned at the screen-space center of a `TextAnnotation`.
 * Auto-selects initial text on mount and deletes empty text items upon blur.
 */
function TextEditorOverlay({
  geo,
  annotation,
}: {
  geo: Geo;
  annotation: TextAnnotation | undefined;
}) {
  const updateAnnotation = useStudioStore((s) => s.updateAnnotation);
  const setEditingTextId = useStudioStore((s) => s.setEditingTextId);
  const deleteAnnotation = useStudioStore((s) => s.deleteAnnotation);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  if (!annotation) return null;
  const center = toScreen(geo, annotation.anchor, annotation.x, annotation.y);
  const sizePx = Math.max(12, annotation.size * geo.layout.k * geo.zoom);

  return (
    <textarea
      ref={ref}
      value={annotation.text}
      onChange={(e) => updateAnnotation(annotation.id, { text: e.target.value }, `text:${annotation.id}`)}
      onBlur={() => {
        if (!annotation.text.trim()) deleteAnnotation(annotation.id);
        setEditingTextId(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
      className="fixed z-40 px-2.5 py-1.5 rounded-lg outline-none resize-none border-2"
      style={{
        left: center.x,
        top: center.y,
        transform: "translate(-50%, -50%)",
        position: "absolute",
        minWidth: 140,
        textAlign: annotation.align,
        font: `${annotation.weight} ${sizePx}px/1.22 ${fontStack(annotation.font)}`,
        color: annotation.color,
        background: annotation.background || "rgba(255,255,255,0.92)",
        borderColor: "var(--sc-accent)",
        boxShadow: "var(--sc-shadow-float)",
      }}
      rows={Math.max(1, annotation.text.split("\n").length)}
    />
  );
}

/**
 * Pure geometric drag solver mapping screen-pixel pointer motion into a normalized `Annotation` patch
 * and optional magnetic snap alignment guides (`SnapGuide[]`).
 *
 * @param geo Current stage layout + zoom geometry projection.
 * @param d Active drag snapshot containing initial pointer position, handle, and original annotation.
 * @param p Current pointer coordinates relative to the stage container.
 * @param shift When `true`, locks move to dominant axis, snaps arrows to 15° steps, and forces square boxes.
 * @param alt When `true`, bypasses magnetic center/rule-of-thirds/sibling snapping.
 * @param allAnnotations Sibling annotations checked for magnetic center alignment.
 * @returns An incremental `patch` to apply to the annotation plus active `guides` to render.
 */
export function computeDragPatch(
  geo: Geo,
  d: Drag,
  p: Point,
  shift: boolean,
  alt: boolean,
  allAnnotations: readonly Annotation[],
): { patch: Partial<Annotation> | null; guides: SnapGuide[] } {
  const a = d.orig;
  const anchor = a.anchor;
  const S = anchorSize(geo, anchor);
  const cur = fromScreen(geo, anchor, p.x, p.y);
  const st = fromScreen(geo, anchor, d.start.x, d.start.y);
  if (!cur || !st) return { patch: null, guides: [] };

  let du = cur.x - st.x;
  let dv = cur.y - st.y;

  if (d.handle === "move") {
    // Shift locks translational drags to whichever screen-space axis has larger travel.
    if (shift) {
      if (Math.abs(du * S.w) > Math.abs(dv * S.h)) dv = 0;
      else du = 0;
    }
    const baseCenter = annotationCenterUV(a);
    let snapDx = 0;
    let snapDy = 0;
    let guides: SnapGuide[] = [];
    if (!alt) {
      const snap = computeSnap(
        a.id,
        anchor,
        { x: baseCenter.x + du, y: baseCenter.y + dv },
        allAnnotations,
      );
      snapDx = snap.dx;
      snapDy = snap.dy;
      guides = snap.guides;
    }
    if (a.kind === "arrow") {
      return {
        patch: {
          x1: a.x1 + du + snapDx,
          y1: a.y1 + dv + snapDy,
          x2: a.x2 + du + snapDx,
          y2: a.y2 + dv + snapDy,
        } as Partial<Annotation>,
        guides,
      };
    }
    return {
      patch: { x: a.x + du + snapDx, y: a.y + dv + snapDy } as Partial<Annotation>,
      guides,
    };
  }

  if (a.kind === "arrow") {
    if (d.handle === "mid") {
      const ap = arrowPoints(geo, a);
      const mid = { x: ap.mid.x + du * S.w, y: ap.mid.y + dv * S.h };
      return {
        patch: { curve: Number(curveFromMid(ap.p1, ap.p2, mid).toFixed(3)) } as Partial<Annotation>,
        guides: [],
      };
    }
    const fixed = d.handle === "p1" ? { x: a.x2, y: a.y2 } : { x: a.x1, y: a.y1 };
    let nx = (d.handle === "p1" ? a.x1 : a.x2) + du;
    let ny = (d.handle === "p1" ? a.y1 : a.y2) + dv;
    if (d.creating) {
      nx = cur.x;
      ny = cur.y;
    }
    // Snap arrow angle to multiples of 15 degrees (PI / 12 rad) when Shift is held.
    if (shift) {
      const vx = (nx - fixed.x) * S.w;
      const vy = (ny - fixed.y) * S.h;
      const len = Math.hypot(vx, vy);
      const ang = Math.round(Math.atan2(vy, vx) / (Math.PI / 12)) * (Math.PI / 12);
      nx = fixed.x + (Math.cos(ang) * len) / S.w;
      ny = fixed.y + (Math.sin(ang) * len) / S.h;
    }
    return {
      patch: (d.handle === "p1" ? { x1: nx, y1: ny } : { x2: nx, y2: ny }) as Partial<Annotation>,
      guides: [],
    };
  }

  if (a.kind === "text" || a.kind === "step" || a.kind === "loupe") {
    if (d.handle === "size") {
      const box =
        a.kind === "text"
          ? textBox(geo, a)
          : a.kind === "step"
            ? stepBox(geo, a)
            : loupeBox(geo, a);
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      // Scale size proportionally to radial distance from the annotation center.
      const r0 = Math.hypot(st.x * S.w - cx, st.y * S.h - cy) || 1;
      const r1 = Math.hypot(cur.x * S.w - cx, cur.y * S.h - cy);
      const ratio = r1 / r0;
      if (a.kind === "loupe") {
        return {
          patch: { radius: Math.max(0.05, Math.min(0.45, Number((a.radius * ratio).toFixed(3)))) },
          guides: [],
        };
      }
      return {
        patch: { size: Math.max(12, Math.min(280, Math.round(a.size * ratio))) },
        guides: [],
      };
    }
    return { patch: null, guides: [] };
  }

  // Rect & Redact boxes: edge/corner drag
  const b = a as RectAnnotation | RedactAnnotation;
  let x0 = b.x * S.w;
  let y0 = b.y * S.h;
  let x1 = (b.x + b.w) * S.w;
  let y1 = (b.y + b.h) * S.h;
  const h = d.handle;
  const dx = du * S.w;
  const dy = dv * S.h;

  if (d.creating) {
    x1 = cur.x * S.w;
    y1 = cur.y * S.h;
  } else {
    if (h.includes("w")) x0 += dx;
    if (h.includes("e")) x1 += dx;
    if (h.includes("n")) y0 += dy;
    if (h.includes("s")) y1 += dy;
  }

  if (shift) {
    const side = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    x1 = x0 + (x1 >= x0 ? side : -side);
    y1 = y0 + (y1 >= y0 ? side : -side);
  }

  const minX = Math.min(x0, x1);
  const minY = Math.min(y0, y1);
  const maxX = Math.max(x0, x1);
  const maxY = Math.max(y0, y1);
  return {
    patch: {
      x: minX / S.w,
      y: minY / S.h,
      w: Math.max(0.008, (maxX - minX) / S.w),
      h: Math.max(0.008, (maxY - minY) / S.h),
    } as Partial<Annotation>,
    guides: [],
  };
}
