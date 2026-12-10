import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface AvatarCropModalProps {
  sourceDataUrl: string | null;
  onCancel: () => void;
  onSaveCropped: (croppedDataUrl: string) => void;
}

export function AvatarCropModal({
  sourceDataUrl,
  onCancel,
  onSaveCropped,
}: AvatarCropModalProps) {
  const [zoom, setZoom] = useState(1.1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!sourceDataUrl) return;
    let cancelled = false;
    const draw = async () => {
      const img = new Image();
      img.src = sourceDataUrl;
      await img.decode();
      if (cancelled || !canvasRef.current) return;
      const ctx = canvasRef.current.getContext('2d');
      if (!ctx) return;

      const size = 256;
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
      ctx.clip();

      const coverScale = Math.max(size / img.naturalWidth, size / img.naturalHeight) * zoom;
      const dw = img.naturalWidth * coverScale;
      const dh = img.naturalHeight * coverScale;
      const dx = (size - dw) / 2 + offsetX;
      const dy = (size - dh) / 2 + offsetY;
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
    };
    void draw();
    return () => {
      cancelled = true;
    };
  }, [sourceDataUrl, zoom, offsetX, offsetY]);

  if (!sourceDataUrl) return null;

  const handleSave = () => {
    const out = canvasRef.current?.toDataURL('image/png');
    if (out) onSaveCropped(out);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div
        className="w-full max-w-sm rounded-2xl p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--surface-panel)',
          border: '1px solid var(--border-strong)',
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold">Crop Avatar (Local Base64)</h2>
          <button
            type="button"
            aria-label="Close avatar cropper"
            onClick={onCancel}
            className="rounded p-1 hover:opacity-80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex justify-center">
          <canvas
            ref={canvasRef}
            width={256}
            height={256}
            className="h-40 w-40 rounded-full border-2 border-indigo-400/50 bg-black/20"
          />
        </div>

        <div className="mt-4 space-y-2.5 text-xs">
          <label className="block">
            <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Zoom ({zoom.toFixed(1)}×)
            </span>
            <input
              type="range"
              min={1}
              max={2.6}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-full"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Horizontal Pan
            </span>
            <input
              type="range"
              min={-90}
              max={90}
              step={2}
              value={offsetX}
              onChange={(e) => setOffsetX(Number(e.target.value))}
              className="w-full"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Vertical Pan
            </span>
            <input
              type="range"
              min={-90}
              max={90}
              step={2}
              value={offsetY}
              onChange={(e) => setOffsetY(Number(e.target.value))}
              className="w-full"
            />
          </label>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--surface-raised)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg px-4 py-1.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-foreground)',
            }}
          >
            Save Avatar
          </button>
        </div>
      </div>
    </div>
  );
}
