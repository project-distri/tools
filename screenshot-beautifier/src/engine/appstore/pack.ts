/**
 * App Store Opaque 24-bit RGB PNG Encoder + Stored ZIP Archive (`fflate`, MIT)
 * Apple App Store Connect rejects screenshots containing an alpha channel;
 * `encodePngRgb` writes colour type 2 (RGB, no alpha) composited cleanly over solid white.
 */
import { zipSync, zlibSync } from "fflate";
import { crc32 } from "./crc32";

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

export function encodePngRgb(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const stride = width * 3 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    raw[row] = 1; // PNG Sub filter
    let pr = 0;
    let pg = 0;
    let pb = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = (rgba[i + 3] ?? 255) / 255;
      const r = Math.round((rgba[i] ?? 0) * a + 255 * (1 - a));
      const g = Math.round((rgba[i + 1] ?? 0) * a + 255 * (1 - a));
      const b = Math.round((rgba[i + 2] ?? 0) * a + 255 * (1 - a));
      const o = row + 1 + x * 3;
      raw[o] = (r - pr) & 255;
      raw[o + 1] = (g - pg) & 255;
      raw[o + 2] = (b - pb) & 255;
      pr = r;
      pg = g;
      pb = b;
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 2; // Truecolour without alpha (App Store Connect compliant)
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", zlibSync(raw, { level: 6 })),
    chunk("IEND", new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

export function zipFiles(files: readonly { name: string; data: Uint8Array }[]): Uint8Array {
  const tree: Record<string, [Uint8Array, { level: 0 }]> = {};
  for (const f of files) {
    tree[f.name] = [f.data, { level: 0 }];
  }
  return zipSync(tree, { level: 0 });
}
