/**
 * Interactive Stage Annotation & Privacy Redaction SVG Overlay
 * Adapted from ShotCandy `AnnotationLayer.tsx` (MIT License) with Step Badges,
 * Zoom Loupes, double-click inline text editing, and live Magnetic Snap Guides.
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

interface Drag {
  id: string;
  handle: Handle;
  start: Point;
  orig: Annotation;
  pointerId: number;
  moved: boolean;
  creating?: boolean;
  createKey?: string;
}

const ptsStr = (p: Point[]) => p.map((q) => `${q.x},${q.y}`).join(" ");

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
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);

  const W = geo.layout.canvas.width * geo.zoom;
  const H = geo.layout.canvas.height * geo.zoom;

  const localPoint = (e: { clientX: number; clientY: number }): Point => {
    const r = containerRef.current?.getBoundingClientRect();
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: 0, y: 0 };
  };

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
    if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) < 2) return;
    d.moved = true;
    applyDragMove(d, p, e.shiftKey, e.altKey);
  };

  const onUp = (e: RPE<Element>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    setSnapGuides([]);
    if (d.creating) {
      finishCreate(d, localPoint(e));
    }
  };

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

  const onCreateDown = (e: RPE<HTMLDivElement>) => {
    if (e.button !== 0 || activeTool === "select") return;
    e.preventDefault();
    e.stopPropagation();
    const p = localPoint(e);
    const c = fromScreen(geo, "content", p.x, p.y);
    const inside = Boolean(c && c.x >= 0 && c.x <= 1 && c.y >= 0 && c.y <= 1);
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
    applyDragMove(d, localPoint(e), e.shiftKey, e.altKey);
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
