export interface ParsedPngMetadata {
  isPng: boolean;
  width: number;
  height: number;
  declaredPpi: number;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Parses binary IHDR and pHYs chunks from a raw PNG byte buffer (Section 2.1).
 * Automatically extracts macOS 144 PPI (5669 px/m) headers or defaults to 96 PPI.
 */
export function parsePngBinaryMetadata(bytes: Uint8Array): ParsedPngMetadata {
  if (bytes.length < 33) {
    return { isPng: false, width: 0, height: 0, declaredPpi: 96 };
  }
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIG[i]) {
      return { isPng: false, width: 0, height: 0, declaredPpi: 96 };
    }
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  let declaredPpi = 96;

  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      bytes[offset + 4] ?? 0,
      bytes[offset + 5] ?? 0,
      bytes[offset + 6] ?? 0,
      bytes[offset + 7] ?? 0
    );
    const dataStart = offset + 8;

    if (type === 'IHDR' && length >= 8 && dataStart + 8 <= bytes.length) {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
    } else if (type === 'pHYs' && length >= 9 && dataStart + 9 <= bytes.length) {
      const pxPerUnitX = view.getUint32(dataStart, false);
      const unit = bytes[dataStart + 8];
      if (unit === 1 && pxPerUnitX > 0) {
        const ppi = Math.round(pxPerUnitX * 0.0254);
        if (ppi >= 60 && ppi <= 600) {
          declaredPpi = Math.abs(ppi - 144) <= 2 ? 144 : Math.abs(ppi - 192) <= 2 ? 192 : ppi;
        }
      }
      break;
    } else if (type === 'IDAT' || type === 'IEND') {
      break;
    }

    offset += 12 + length;
  }

  return { isPng: true, width, height, declaredPpi };
}

export async function decodeImageBlobToCanvas(blob: Blob): Promise<{
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  declaredPpi: number;
}> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pngMeta = parsePngBinaryMetadata(bytes);

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unsupported or unreadable image format'));
      el.src = objectUrl;
    });

    const w = pngMeta.isPng && pngMeta.width > 0 ? pngMeta.width : img.naturalWidth;
    const h = pngMeta.isPng && pngMeta.height > 0 ? pngMeta.height : img.naturalHeight;

    // Decoding into a clean offscreen bitmap strips all EXIF, GPS, and ICC baggage
    const cleanCanvas = document.createElement('canvas');
    cleanCanvas.width = w;
    cleanCanvas.height = h;
    const ctx = cleanCanvas.getContext('2d');
    ctx?.drawImage(img, 0, 0, w, h);

    return {
      canvas: cleanCanvas,
      width: w,
      height: h,
      declaredPpi: pngMeta.declaredPpi,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function captureScreenStreamFrame(): Promise<Blob | null> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getDisplayMedia !== 'function'
  ) {
    return null;
  }

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 30 },
    audio: false,
  });

  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();

    await new Promise((r) => window.requestAnimationFrame(() => r(null)));

    const w = Math.max(1, video.videoWidth || 1280);
    const h = Math.max(1, video.videoHeight || 800);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')?.drawImage(video, 0, 0, w, h);

    return await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}
