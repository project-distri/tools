/**
 * @module components/StageCropOverlay
 *
 * Interactive 8-handle source crop overlay positioned 1:1 over the uncropped video card on stage.
 * Supports interior box panning, corner/edge resizing with optional target aspect locking
 * (`Free`, `16:9`, `9:16`, `1:1`, `4:3`), rule-of-thirds alignment guides, and floating Done/Reset bar.
 */
import { Check, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import { clampCropRect, type CropRectNorm } from "../compositor/cropMath";

type DragHandle = "move" | "n" | "s" | "w" | "e" | "nw" | "ne" | "sw" | "se";

const ASPECT_LOCK_OPTIONS: readonly { id: string; label: string; ratio: number | null }[] = [
  { id: "free", label: "Free", ratio: null },
  { id: "16:9", label: "16:9", ratio: 16 / 9 },
  { id: "9:16", label: "9:16", ratio: 9 / 16 },
  { id: "1:1", label: "1:1", ratio: 1 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
];

/** Stage overlay providing draggable 8-handle framing crop guides with aspect lock presets. */
export function StageCropOverlay({
  cardRect,
  srcAspect,
  cropRect,
  onChangeCrop,
  onDone,
}: {
  cardRect: { x: number; y: number; width: number; height: number };
  srcAspect: number;
  cropRect: CropRectNorm;
  onChangeCrop: (next: CropRectNorm, coalesce: boolean) => void;
  onDone: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [lockedRatioId, setLockedRatioId] = useState<string>("free");
  const [draggingHandle, setDraggingHandle] = useState<DragHandle | null>(null);
  const dragRef = useRef<{
    handle: DragHandle;
    startClientX: number;
    startClientY: number;
    startCrop: CropRectNorm;
  } | null>(null);

  const crop = clampCropRect(cropRect);
  const activeLock = ASPECT_LOCK_OPTIONS.find((a) => a.id === lockedRatioId)?.ratio ?? null;

  const applyAspectPreset = (id: string, ratio: number | null) => {
    setLockedRatioId(id);
    if (!ratio) return;
    // Normalized crop aspect ratio in UV coordinates = ratio / srcAspect.
    const uvRatio = ratio / Math.max(0.1, srcAspect);
    let w = crop.w;
    let h = w / uvRatio;
    if (h > 1) {
      h = 1;
      w = Math.min(1, h * uvRatio);
    }
    const cx = crop.x + crop.w * 0.5;
    const cy = crop.y + crop.h * 0.5;
    const next = clampCropRect({
      x: Math.max(0, Math.min(1 - w, cx - w * 0.5)),
      y: Math.max(0, Math.min(1 - h, cy - h * 0.5)),
      w,
      h,
    });
    onChangeCrop(next, false);
  };

  const computeNextCrop = (
    handle: DragHandle,
    start: CropRectNorm,
    dx: number,
    dy: number
  ): CropRectNorm => {
    if (handle === "move") {
      return {
        ...start,
        x: Math.max(0, Math.min(1 - start.w, start.x + dx)),
        y: Math.max(0, Math.min(1 - start.h, start.y + dy)),
      };
    }

    let left = start.x;
    let right = start.x + start.w;
    let top = start.y;
    let bottom = start.y + start.h;

    if (handle.includes("w")) left = Math.max(0, Math.min(right - 0.08, start.x + dx));
    if (handle.includes("e")) right = Math.min(1, Math.max(left + 0.08, start.x + start.w + dx));
    if (handle.includes("n")) top = Math.max(0, Math.min(bottom - 0.08, start.y + dy));
    if (handle.includes("s")) bottom = Math.min(1, Math.max(top + 0.08, start.y + start.h + dy));

    if (activeLock) {
      const uvRatio = activeLock / Math.max(0.1, srcAspect);
      const minW = Math.max(0.08, 0.08 * uvRatio);
      const minH = minW / uvRatio;
      const isVerticalEdgeOnly =
        (handle === "n" || handle === "s") && !handle.includes("w") && !handle.includes("e");

      if (isVerticalEdgeOnly) {
        const maxHByBounds = handle === "n" ? bottom : 1 - top;
        const maxH = Math.min(maxHByBounds, 1 / uvRatio);
        const clampedH = Math.max(minH, Math.min(maxH, bottom - top));
        if (handle === "n") top = bottom - clampedH;
        else bottom = top + clampedH;

        const targetW = clampedH * uvRatio;
        const centerX = (left + right) * 0.5;
        left = Math.max(0, Math.min(1 - targetW, centerX - targetW * 0.5));
        right = left + targetW;
      } else {
        const maxWByBounds = handle.includes("w") && !handle.includes("e") ? right : 1 - left;
        const maxHByBounds = handle.includes("n") && !handle.includes("s") ? bottom : 1 - top;
        const maxW = Math.min(maxWByBounds, maxHByBounds * uvRatio, 1, uvRatio);
        const desiredW = Math.max(
          minW,
          Math.min(maxW, Math.max(right - left, (bottom - top) * uvRatio))
        );
        const desiredH = desiredW / uvRatio;

        if (handle.includes("w") && !handle.includes("e")) left = right - desiredW;
        else right = left + desiredW;

        if (handle.includes("n") && !handle.includes("s")) top = bottom - desiredH;
        else bottom = top + desiredH;
      }
    }

    return clampCropRect({
      x: left,
      y: top,
      w: right - left,
      h: bottom - top,
    });
  };

  const beginDrag = (e: React.PointerEvent, handle: DragHandle) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    setDraggingHandle(handle);
    dragRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCrop: crop,
    };
  };

  const moveDrag = (e: React.PointerEvent, coalesce: boolean) => {
    const drag = dragRef.current;
    const box = containerRef.current;
    if (!drag || !box) return;
    e.stopPropagation();
    const rect = box.getBoundingClientRect();
    const dx = (e.clientX - drag.startClientX) / Math.max(1, rect.width);
    const dy = (e.clientY - drag.startClientY) / Math.max(1, rect.height);
    onChangeCrop(computeNextCrop(drag.handle, drag.startCrop, dx, dy), coalesce);
  };

  const endDrag = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    moveDrag(e, false);
    dragRef.current = null;
    setDraggingHandle(null);
  };

  return (
    <div
      className="pointer-events-auto absolute inset-0 z-30"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        ref={containerRef}
        className="absolute"
        style={{
          left: `${cardRect.x * 100}%`,
          top: `${cardRect.y * 100}%`,
          width: `${cardRect.width * 100}%`,
          height: `${cardRect.height * 100}%`,
        }}
      >
        {/* Dimmed regions outside active crop window */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 bg-black/58"
          style={{ height: `${crop.y * 100}%` }}
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/58"
          style={{ height: `${Math.max(0, 1 - crop.y - crop.h) * 100}%` }}
        />
        <div
          className="pointer-events-none absolute left-0 bg-black/58"
          style={{
            top: `${crop.y * 100}%`,
            height: `${crop.h * 100}%`,
            width: `${crop.x * 100}%`,
          }}
        />
        <div
          className="pointer-events-none absolute right-0 bg-black/58"
          style={{
            top: `${crop.y * 100}%`,
            height: `${crop.h * 100}%`,
            width: `${Math.max(0, 1 - crop.x - crop.w) * 100}%`,
          }}
        />

        {/* Active Interactive Crop Window */}
        <div
          onPointerDown={(e) => beginDrag(e, "move")}
          onPointerMove={(e) => moveDrag(e, true)}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="absolute cursor-move border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
          style={{
            left: `${crop.x * 100}%`,
            top: `${crop.y * 100}%`,
            width: `${crop.w * 100}%`,
            height: `${crop.h * 100}%`,
          }}
        >
          {/* Rule-of-thirds overlay guides */}
          <div className="pointer-events-none absolute inset-0 opacity-60">
            <div className="absolute inset-y-0 left-1/3 w-px bg-white/40" />
            <div className="absolute inset-y-0 left-2/3 w-px bg-white/40" />
            <div className="absolute inset-x-0 top-1/3 h-px bg-white/40" />
            <div className="absolute inset-x-0 top-2/3 h-px bg-white/40" />
          </div>

          {draggingHandle && (
            <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
              {Math.round(crop.w * 100)}% × {Math.round(crop.h * 100)}%
            </div>
          )}

          {/* 4 Corner Handles */}
          {(
            [
              { h: "nw" as const, cls: "-left-1.5 -top-1.5 cursor-nwse-resize" },
              { h: "ne" as const, cls: "-right-1.5 -top-1.5 cursor-nesw-resize" },
              { h: "sw" as const, cls: "-left-1.5 -bottom-1.5 cursor-nesw-resize" },
              { h: "se" as const, cls: "-right-1.5 -bottom-1.5 cursor-nwse-resize" },
            ] as const
          ).map(({ h, cls }) => (
            <div
              key={h}
              onPointerDown={(e) => beginDrag(e, h)}
              onPointerMove={(e) => moveDrag(e, true)}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className={`absolute h-3 w-3 rounded-[3px] border border-slate-900 bg-white shadow ${cls}`}
            />
          ))}

          {/* 4 Edge Handles */}
          <div
            onPointerDown={(e) => beginDrag(e, "n")}
            onPointerMove={(e) => moveDrag(e, true)}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className="absolute -top-1 left-1/2 h-2 w-8 -translate-x-1/2 cursor-ns-resize rounded-full bg-white shadow"
          />
          <div
            onPointerDown={(e) => beginDrag(e, "s")}
            onPointerMove={(e) => moveDrag(e, true)}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className="absolute -bottom-1 left-1/2 h-2 w-8 -translate-x-1/2 cursor-ns-resize rounded-full bg-white shadow"
          />
          <div
            onPointerDown={(e) => beginDrag(e, "w")}
            onPointerMove={(e) => moveDrag(e, true)}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className="absolute top-1/2 -left-1 h-8 w-2 -translate-y-1/2 cursor-ew-resize rounded-full bg-white shadow"
          />
          <div
            onPointerDown={(e) => beginDrag(e, "e")}
            onPointerMove={(e) => moveDrag(e, true)}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className="absolute top-1/2 -right-1 h-8 w-2 -translate-y-1/2 cursor-ew-resize rounded-full bg-white shadow"
          />
        </div>
      </div>

      {/* Floating Crop Aspect & Confirmation Toolbar */}
      <div className="pointer-events-auto absolute bottom-3 left-1/2 z-40 flex max-w-[calc(100%-16px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-2xl border border-white/15 bg-zinc-950/92 px-2.5 py-1.5 shadow-2xl sm:rounded-full">
        {ASPECT_LOCK_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => applyAspectPreset(opt.id, opt.ratio)}
            className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold transition"
            style={{
              background: lockedRatioId === opt.id ? "var(--rs-accent)" : "transparent",
              color: lockedRatioId === opt.id ? "#ffffff" : "#cbd5e1",
            }}
          >
            {opt.label}
          </button>
        ))}
        <span className="mx-1 h-3.5 w-px bg-white/15" />
        <button
          type="button"
          onClick={() => {
            setLockedRatioId("free");
            onChangeCrop({ x: 0, y: 0, w: 1, h: 1 }, false);
          }}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold text-zinc-300 hover:bg-white/10"
        >
          <RotateCcw size={10.5} />
          <span>Reset</span>
        </button>
        <button
          type="button"
          onClick={onDone}
          className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-0.5 text-[10.5px] font-bold text-slate-950 hover:bg-emerald-400"
        >
          <Check size={11} />
          <span>Done</span>
        </button>
      </div>
    </div>
  );
}
