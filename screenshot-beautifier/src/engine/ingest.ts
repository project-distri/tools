/**
 * @module engine/ingest
 *
 * Binary PNG metadata inspection, EXIF/ICC-stripping bitmap decoding, and browser
 * screen-capture frame grabbing for imported screenshots.
 *
 * Role in app pipeline:
 * - Entry point for user-dropped, pasted, file-picked, or screen-captured images before
 *   they enter the asset map (`LoadedAssetEntry`) and IndexedDB persistence.
 * - Extracts Retina PPI (`144` / `192`) directly from PNG `pHYs` headers before the
 *   browser's `HTMLImageElement` decoder discards chunk metadata.
 *
 * Inputs / Outputs:
 * - Input: raw PNG `Uint8Array`, `Blob`, or `navigator.mediaDevices.getDisplayMedia` stream.
 * - Output: `{ canvas, width, height, declaredPpi }` or captured PNG `Blob`.
 *
 * Critical Invariants & Gotchas:
 * - Drawing the decoded `<img>` into a fresh `HTMLCanvasElement` intentionally strips all
 *   embedded EXIF, GPS location, camera serials, and non-sRGB ICC color profiles.
 * - PNG chunk headers are big-endian: `4-byte length + 4-byte ASCII type + <length> data + 4-byte CRC`.
 * - Screen capture (`captureScreenStreamFrame`) waits for one `requestAnimationFrame` after
 *   `video.play()` so video frame dimensions settle, and always stops all tracks in `finally`.
 */

/** Parsed intrinsic geometry and density extracted from a binary PNG file header. */
export interface ParsedPngMetadata {
  isPng: boolean;
  width: number;
  height: number;
  declaredPpi: number;
}

/** Standard 8-byte PNG magic file header (`\x89PNG\r\n\x1a\n`). */
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Parses binary IHDR and pHYs chunks from a raw PNG byte buffer (Section 2.1).
 * Automatically extracts macOS 144 PPI (5669 px/m) headers or defaults to 96 PPI.
 */
export function parsePngBinaryMetadata(bytes: Uint8Array): ParsedPngMetadata {
  // Minimum valid PNG header + IHDR chunk is 8 (sig) + 25 (IHDR) = 33 bytes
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
    // Big-endian chunk data length followed by 4-byte chunk FourCC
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
      // Unit === 1 denotes meters (`1 inch = 0.0254 m`); snap rounding jitter around 144/192 PPI
      if (unit === 1 && pxPerUnitX > 0) {
        const ppi = Math.round(pxPerUnitX * 0.0254);
        if (ppi >= 60 && ppi <= 600) {
          declaredPpi = Math.abs(ppi - 144) <= 2 ? 144 : Math.abs(ppi - 192) <= 2 ? 192 : ppi;
        }
      }
      break;
    } else if (type === 'IDAT' || type === 'IEND') {
      // PNG spec places pHYs prior to first IDAT; stop scanning once image payload begins
      break;
    }

    // Advance past 4-byte length + 4-byte type + payload + 4-byte CRC32
    offset += 12 + length;
  }

  return { isPng: true, width, height, declaredPpi };
}

/**
 * Decodes an uploaded/pasted image `Blob` into a clean, metadata-free offscreen
 * `HTMLCanvasElement` while preserving PNG `IHDR` dimensions and `pHYs` Retina PPI.
 */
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

/**
 * Captures a single still screenshot frame via the browser Screen Capture API
 * (`getDisplayMedia`) and encodes it as an uncompressed PNG `Blob`, returning
 * `null` in environments lacking display capture support.
 */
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

    // Yield one animation frame so the video element commits decoded width/height & first frame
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
    // Always terminate screen sharing indicator immediately after grabbing the frame
    stream.getTracks().forEach((t) => t.stop());
  }
}
