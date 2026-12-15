/**
 * Interactive Screenshot Cropper Modal
 * Drag corners or move the crop rectangle over the full source image, pick aspect locks
 * (`Free`, `16:9`, `4:3`, `1:1`, `9:16`), and apply normalized `[0..1]` `CropRect`.
 */
import { Crop, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CropRect } from "../../engine/scene/types";
import { getLoadedAsset } from "../../state/assets";
import { useStudioStore } from "../../state/store";

const FULL_CROP: CropRect = { x: 0, y: 0, width: 1, height: 1 };
const ASPECT_OPTIONS: { id: string; label: string; ratio: number | null }[] = [
  { id: "free", label: "Free", ratio: null },
  { id: "16:9", label: "16:9", ratio: 16 / 9 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
  { id: "1:1", label: "1:1", ratio: 1 },
  { id: "9:16", label: "9:16", ratio: 9 / 16 },
];

type DragMode = "move" | "nw" | "ne" | "sw" | "se";

export function CropModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const scene = useStudioStore((s) => s.scene);
  const updateScene = useStudioStore((s) => s.updateScene);
  const pushToast = useStudioStore((s) => s.pushToast);

  const assetId = scene.content.kind === "image" ? scene.content.assetId : null;
  const asset = getLoadedAsset(assetId);
  const initial = scene.content.kind === "image" && scene.content.crop ? scene.content.crop : FULL_CROP;
  const [crop, setCrop] = useState<CropRect>(initial);
  const [aspectId, setAspectId] = useState<string>("free");
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: DragMode;
    sx: number;
    sy: number;
    orig: CropRect;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setCrop(scene.content.kind === "image" && scene.content.crop ? scene.content.crop : FULL_CROP);
    }
  }, [open, scene.content]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !asset) return null;

  const lockRatio = ASPECT_OPTIONS.find((a) => a.id === aspectId)?.ratio ?? null;

  const applyAspect = (ratio: number | null) => {
    if (!ratio) return;
    const imgAspect = asset.width / Math.max(1, asset.height);
    // Normalized height = normalized width * (imgAspect / targetAspect)
    let nw = crop.width;
    let nh = (nw * imgAspect) / ratio;
    if (nh > 1) {
      nh = 1;
      nw = Math.min(1, (nh * ratio) / imgAspect);
    }
    const nx = Math.min(1 - nw, Math.max(0, crop.x + (crop.width - nw) / 2));
    const ny = Math.min(1 - nh, Math.max(0, crop.y + (crop.height - nh) / 2));
    setCrop({ x: nx, y: ny, width: nw, height: nh });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    const box = containerRef.current;
    if (!d || !box) return;
    const rect = box.getBoundingClientRect();
    const dx = (e.clientX - d.sx) / Math.max(1, rect.width);
    const dy = (e.clientY - d.sy) / Math.max(1, rect.height);
    const o = d.orig;
    const minSize = 0.08;

    if (d.mode === "move") {
      setCrop({
        ...o,
        x: Math.min(1 - o.width, Math.max(0, o.x + dx)),
        y: Math.min(1 - o.height, Math.max(0, o.y + dy)),
      });
      return;
    }

    let x0 = o.x;
    let y0 = o.y;
    let x1 = o.x + o.width;
    let y1 = o.y + o.height;

    if (d.mode === "nw" || d.mode === "sw") x0 = Math.min(x1 - minSize, Math.max(0, o.x + dx));
    if (d.mode === "ne" || d.mode === "se") x1 = Math.max(x0 + minSize, Math.min(1, o.x + o.width + dx));
    if (d.mode === "nw" || d.mode === "ne") y0 = Math.min(y1 - minSize, Math.max(0, o.y + dy));
    if (d.mode === "sw" || d.mode === "se") y1 = Math.max(y0 + minSize, Math.min(1, o.y + o.height + dy));

    let w = x1 - x0;
    let h = y1 - y0;
    if (lockRatio) {
      const imgAspect = asset.width / Math.max(1, asset.height);
      h = Math.min(1 - y0, (w * imgAspect) / lockRatio);
      w = (h * lockRatio) / imgAspect;
    }

    setCrop({
      x: Math.max(0, x0),
      y: Math.max(0, y0),
      width: Math.min(1 - Math.max(0, x0), w),
      height: Math.min(1 - Math.max(0, y0), h),
    });
  };

  const commitCrop = () => {
    const isFull =
      crop.x < 0.004 && crop.y < 0.004 && crop.width > 0.992 && crop.height > 0.992;
    updateScene((prev) => {
      if (prev.content.kind !== "image") return prev;
      const nextContent = { ...prev.content };
      if (isFull) delete nextContent.crop;
      else nextContent.crop = crop;
      return { ...prev, content: nextContent };
    });
    pushToast(
      isFull
        ? "Reset screenshot crop to full image"
        : `Cropped to ${Math.round(crop.width * asset.width)} × ${Math.round(crop.height * asset.height)} px`,
      "success",
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-3xl rounded-2xl border overflow-hidden shadow-2xl flex flex-col max-h-[88vh]"
        style={{ background: "var(--sc-surface)", borderColor: "var(--sc-line-strong)" }}
      >
        <div
          className="flex items-center justify-between px-4 py-3 border-b"
          style={{ borderColor: "var(--sc-line)" }}
        >
          <div className="flex items-center gap-2 text-sm font-bold" style={{ color: "var(--sc-ink)" }}>
            <Crop size={15} style={{ color: "var(--sc-accent-text)" }} />
            Crop Screenshot
            <span className="mono text-xs font-normal" style={{ color: "var(--sc-ink-3)" }}>
              ({Math.round(crop.width * asset.width)} × {Math.round(crop.height * asset.height)} px)
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {ASPECT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setAspectId(opt.id);
                  applyAspect(opt.ratio);
                }}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold"
                style={{
                  background: aspectId === opt.id ? "var(--sc-ink)" : "var(--sc-well)",
                  color: aspectId === opt.id ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                }}
              >
                {opt.label}
              </button>
            ))}
            <button type="button" onClick={onClose} className="icon-btn sm ml-1" aria-label="Close cropper">
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="flex-1 p-5 flex items-center justify-center overflow-hidden bg-zinc-950/90 select-none">
          <div
            ref={containerRef}
            className="relative inline-block max-h-[58vh]"
            onPointerMove={handlePointerMove}
            onPointerUp={() => {
              dragRef.current = null;
            }}
          >
            <img
              src={asset.objectUrl}
              alt="Crop source"
              draggable={false}
              className="block max-h-[58vh] max-w-full object-contain opacity-45"
            />
            {/* Highlighted active crop window */}
            <div
              className="absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.52)] cursor-move"
              style={{
                left: `${crop.x * 100}%`,
                top: `${crop.y * 100}%`,
                width: `${crop.width * 100}%`,
                height: `${crop.height * 100}%`,
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                dragRef.current = { mode: "move", sx: e.clientX, sy: e.clientY, orig: crop };
              }}
            >
              {(["nw", "ne", "sw", "se"] as const).map((corner) => (
                <button
                  key={corner}
                  type="button"
                  aria-label={`Resize ${corner}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    containerRef.current?.setPointerCapture(e.pointerId);
                    dragRef.current = { mode: corner, sx: e.clientX, sy: e.clientY, orig: crop };
                  }}
                  className="absolute w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white shadow"
                  style={{
                    left: corner.includes("w") ? "-7px" : undefined,
                    right: corner.includes("e") ? "-7px" : undefined,
                    top: corner.includes("n") ? "-7px" : undefined,
                    bottom: corner.includes("s") ? "-7px" : undefined,
                    cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize",
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        <div
          className="flex items-center justify-between px-4 py-3 border-t"
          style={{ borderColor: "var(--sc-line)" }}
        >
          <button
            type="button"
            onClick={() => {
              setAspectId("free");
              setCrop(FULL_CROP);
            }}
            className="btn-ghost text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RotateCcw size={13} />
            Reset to Full Image
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-ghost text-xs font-semibold">
              Cancel
            </button>
            <button type="button" onClick={commitCrop} className="btn btn-primary text-xs">
              Apply Crop
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
