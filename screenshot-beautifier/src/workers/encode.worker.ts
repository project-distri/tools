/**
 * @module encode.worker
 * Pure Client-Side Image Binary Encoders (24-bit Store PNG with pHYs DPI + WASM WebP).
 *
 * Architectural Role:
 * - App Store Connect and Google Play Console reject screenshots containing alpha transparency
 *   (PNG Color Type 6 / RGBA), even when every pixel has alpha = 255. `encodeStore24BitRgbPng`
 *   constructs a compliant PNG Color Type 2 (24-bit RGB, zero alpha channel) from raw RGBA
 *   canvas pixels using `fflate.deflateSync` and injects valid `pHYs` DPI metadata.
 * - `injectPngPhysDpi` splices high-DPI print/Retina headers (`192`/`288` PPI) directly into
 *   native browser-encoded `canvas.toBlob('image/png')` buffers.
 * - `encodeWebpWasm` lazy-loads `@jsquash/webp/encode` (libwebp WASM) as a Safari fallback
 *   and for multi-pass byte-budget compression (`target_size`).
 */
import { deflateSync } from 'fflate';

/** Controls WASM libwebp compression quality, lossless mode, and target file size budget. */
export interface WebpWorkerEncodeOptions {
  quality: number;
  lossless: boolean;
  targetMaxBytes: number;
}

/**
 * Composites RGBA pixels onto an opaque RGB matte (white default) and resets alpha to 255
 * in-place, deliberately avoiding premultiplied double-rounding drift.
 *
 * @param imageData - Mutable ImageData buffer whose pixels will be flattened onto `matte`.
 * @param matte - Background `[R, G, B]` tuple used behind translucent edge pixels.
 */
export function flattenAlphaOntoMatte(
  imageData: ImageData,
  matte: [number, number, number] = [255, 255, 255]
): ImageData {
  const px = imageData.data;
  const [mr, mg, mb] = matte;
  for (let i = 3; i < px.length; i += 4) {
    const a = px[i] ?? 255;
    if (a === 255) continue;
    const inv = 255 - a;
    px[i - 3] = ((px[i - 3] ?? 0) * a + mr * inv) / 255;
    px[i - 2] = ((px[i - 2] ?? 0) * a + mg * inv) / 255;
    px[i - 1] = ((px[i - 1] ?? 0) * a + mb * inv) / 255;
    px[i] = 255;
  }
  return imageData;
}

/** Precomputed IEEE-802.3 CRC32 lookup table required by PNG chunk trailers. */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

/** Computes standard unsigned 32-bit CRC checksum over a PNG chunk type+payload slice. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Splices a 21-byte W3C PNG `pHYs` chunk at byte offset 33 (immediately after signature + IHDR).
 * Ensures Retina (`2x`/`3x`) PNGs declare physical resolution (`192`/`288` PPI) so Figma,
 * Word, and macOS Preview display physical print dimensions rather than blowing up to 200%.
 *
 * Conversion: `pixelsPerMeter = Math.round((96 * scale) / 0.0254)`.
 */
export function injectPngPhysDpi(pngBytes: Uint8Array, scale: number): Uint8Array {
  // Valid PNG needs at least 8-byte signature + 25-byte IHDR chunk = 33 bytes
  if (pngBytes.length < 33) return pngBytes;
  const ppm = Math.round((96 * scale) / 0.0254);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9, false); // payload length = 9
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // ASCII "pHYs"
  view.setUint32(8, ppm, false); // X pixels per unit
  view.setUint32(12, ppm, false); // Y pixels per unit
  chunk[16] = 1; // unit specifier: 1 = meter
  // CRC covers bytes [4..16] (chunk type + data)
  view.setUint32(17, crc32(chunk.subarray(4, 17)), false);

  const out = new Uint8Array(pngBytes.length + 21);
  out.set(pngBytes.subarray(0, 33), 0);
  out.set(chunk, 33);
  out.set(pngBytes.subarray(33), 54);
  return out;
}

/** Wraps a PNG chunk payload with big-endian length header, 4-char ASCII type, and trailing CRC32. */
function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

/**
 * Emits a store-compliant 24-bit truecolor PNG (Color Type 2 — strictly zero alpha channel)
 * with embedded `pHYs` DPI chunk for Apple App Store Connect & Google Play Console validation.
 */
export function encodeStore24BitRgbPng(imageData: ImageData, scale = 1): Uint8Array {
  // Clone pixel buffer before flattening onto opaque white matte so caller's ImageData isn't mutated
  const flattened = flattenAlphaOntoMatte({
    width: imageData.width,
    height: imageData.height,
    data: new Uint8ClampedArray(imageData.data),
    colorSpace: 'srgb',
  } as ImageData);
  const { width, height, data } = flattened;

  // Build raw PNG scanlines: 1 leading filter byte (`0 = None`) + 3 bytes per RGB pixel (drop alpha)
  const scanlineStride = 1 + width * 3;
  const raw = new Uint8Array(scanlineStride * height);
  for (let y = 0; y < height; y++) {
    const rowOut = y * scanlineStride;
    raw[rowOut] = 0; // filter type 0 (None)
    for (let x = 0; x < width; x++) {
      const si = (y * width + x) * 4;
      const di = rowOut + 1 + x * 3;
      raw[di] = data[si] ?? 255;
      raw[di + 1] = data[si + 1] ?? 255;
      raw[di + 2] = data[si + 2] ?? 255;
    }
  }

  // Construct IHDR: 8-bit depth, Color Type 2 (RGB without alpha)
  const ihdrData = new Uint8Array(13);
  const iv = new DataView(ihdrData.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // Color Type 2: truecolor RGB (strictly NO alpha channel)
  ihdrData[10] = 0; // compression method: deflate
  ihdrData[11] = 0; // filter method: adaptive
  ihdrData[12] = 0; // interlace: none

  const ppm = Math.round((96 * scale) / 0.0254);
  const physData = new Uint8Array(9);
  const pv = new DataView(physData.buffer);
  pv.setUint32(0, ppm, false);
  pv.setUint32(4, ppm, false);
  physData[8] = 1; // meter unit

  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = makePngChunk('IHDR', ihdrData);
  const phys = makePngChunk('pHYs', physData);
  // Compress scanlines using standard zlib stream (`deflateSync` includes zlib header + adler32)
  const idat = makePngChunk('IDAT', deflateSync(raw, { level: 6 }));
  const iend = makePngChunk('IEND', new Uint8Array(0));

  const total = sig.length + ihdr.length + phys.length + idat.length + iend.length;
  const png = new Uint8Array(total);
  let pos = 0;
  for (const part of [sig, ihdr, phys, idat, iend]) {
    png.set(part, pos);
    pos += part.length;
  }
  return png;
}

/**
 * Lazy-loads `@jsquash/webp/encode` (WASM) on demand when the browser lacks native WebP encoding,
 * or when Lossless WebP or a `targetMaxBytes` byte-size cap (`pass: 6` rate control) is requested.
 */
export async function encodeWebpWasm(
  imageData: ImageData,
  opts: WebpWorkerEncodeOptions
): Promise<Uint8Array> {
  const { default: encodeWebp } = await import('@jsquash/webp/encode');
  const buffer = await encodeWebp(imageData, {
    quality: Math.round(Math.max(10, Math.min(100, opts.quality * 100))),
    lossless: opts.lossless ? 1 : 0,
    target_size: opts.targetMaxBytes > 0 ? opts.targetMaxBytes : 0,
    pass: opts.targetMaxBytes > 0 ? 6 : 1,
  });
  return new Uint8Array(buffer);
}
