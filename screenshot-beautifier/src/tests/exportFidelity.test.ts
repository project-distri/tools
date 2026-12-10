import { describe, expect, it } from 'vitest';
import { clampExportDimensions } from '../engine/exportPipeline';
import { parsePngBinaryMetadata } from '../engine/ingest';
import {
  crc32,
  encodeStore24BitRgbPng,
  encodeWebpWasm,
  flattenAlphaOntoMatte,
  injectPngPhysDpi,
} from '../workers/encode.worker';

describe('Export Pipeline & Binary Metadata Fidelity', () => {
  it('encodes Store-compliant 24-bit PNG (IHDR color type 2 = no alpha) and embeds pHYs DPI chunk at offset 33', () => {
    const imgData = {
      width: 4,
      height: 4,
      colorSpace: 'srgb',
      data: new Uint8ClampedArray(4 * 4 * 4).fill(128),
    } as ImageData;
    // Give one pixel 50% transparency over white matte
    imgData.data[0] = 0;
    imgData.data[1] = 0;
    imgData.data[2] = 0;
    imgData.data[3] = 0;

    const png2x = encodeStore24BitRgbPng(imgData, 2);
    // Signature (8B) + IHDR len/type/data/crc (25B) -> pHYs starts at byte offset 33
    expect(png2x[0]).toBe(0x89);
    expect(png2x[25]).toBe(2); // Color Type 2 = Truecolor RGB, zero alpha channel!

    const chunkType = String.fromCharCode(png2x[37]!, png2x[38]!, png2x[39]!, png2x[40]!);
    expect(chunkType).toBe('pHYs');

    const meta = parsePngBinaryMetadata(png2x);
    expect(meta.isPng).toBe(true);
    expect(meta.width).toBe(4);
    expect(meta.height).toBe(4);
    expect(meta.declaredPpi).toBe(192); // 96 * 2x

    // Also test injectPngPhysDpi for 1x -> 3780 px/m and verify CRC32
    const png1x = encodeStore24BitRgbPng(imgData, 1);
    const meta1x = parsePngBinaryMetadata(png1x);
    expect(meta1x.declaredPpi).toBe(96);

    // Strip pHYs (21 bytes) and re-inject 1.5x (144 PPI = 5669 px/m)
    const stripped = new Uint8Array(png1x.length - 21);
    stripped.set(png1x.subarray(0, 33), 0);
    stripped.set(png1x.subarray(54), 33);
    const reinjected = injectPngPhysDpi(stripped, 1.5);
    const meta15 = parsePngBinaryMetadata(reinjected);
    expect(meta15.declaredPpi).toBe(144);

    // Verify IEEE-802.3 CRC32 over type + 9-byte pHYs data matches stored chunk CRC
    const view = new DataView(reinjected.buffer, reinjected.byteOffset, reinjected.byteLength);
    expect(view.getUint32(50, false)).toBe(crc32(reinjected.subarray(37, 50)));
  });

  it('flattens alpha cleanly onto white matte without rounding spikes', () => {
    const buf = {
      width: 2,
      height: 1,
      colorSpace: 'srgb',
      data: new Uint8ClampedArray([0, 0, 0, 0, 255, 255, 255, 255]),
    } as ImageData;
    flattenAlphaOntoMatte(buf, [255, 255, 255]);
    expect(Array.from(buf.data.subarray(0, 4))).toEqual([255, 255, 255, 255]);
    expect(Array.from(buf.data.subarray(4, 8))).toEqual([255, 255, 255, 255]);
  });

  it('enforces WebP 16383 max dimension cap safely', () => {
    const res = clampExportDimensions(20000, 10000, true);
    expect(res.clamped).toBe(true);
    expect(res.width).toBe(16383);
    expect(res.height).toBeLessThanOrEqual(8192);
  });

  it('produces valid RIFF....WEBP binary bytes via @jsquash/webp WASM fallback', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { init } = await import('@jsquash/webp/encode');
    const { simd } = await import('wasm-feature-detect');
    const useSimd = await simd();
    const wasmFile = useSimd
      ? 'node_modules/@jsquash/webp/codec/enc/webp_enc_simd.wasm'
      : 'node_modules/@jsquash/webp/codec/enc/webp_enc.wasm';
    const wasmBytes = fs.readFileSync(path.resolve(process.cwd(), wasmFile));
    const wasmMod = await WebAssembly.compile(wasmBytes);
    await init(wasmMod);

    const imgData = {
      width: 16,
      height: 16,
      colorSpace: 'srgb',
      data: new Uint8ClampedArray(16 * 16 * 4).fill(200),
    } as ImageData;

    const webp = await encodeWebpWasm(imgData, {
      quality: 0.9,
      lossless: false,
      targetMaxBytes: 0,
    });
    const riff = String.fromCharCode(webp[0]!, webp[1]!, webp[2]!, webp[3]!);
    const sig = String.fromCharCode(webp[8]!, webp[9]!, webp[10]!, webp[11]!);
    expect(riff).toBe('RIFF');
    expect(sig).toBe('WEBP');
  });
});
