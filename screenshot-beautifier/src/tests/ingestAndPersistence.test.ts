import { describe, expect, it, vi } from 'vitest';
import { copyCanvasToClipboardSafe } from '../engine/exportPipeline';
import { parsePngBinaryMetadata } from '../engine/ingest';
import { decodeStyleFromHash } from '../state/persistence';
import { encodeStore24BitRgbPng } from '../workers/encode.worker';

describe('Binary Ingest, URL Persistence Guards & Safari Clipboard Safety', () => {
  it('handles corrupt, truncated, non-PNG, and invalid-unit pHYs headers safely', () => {
    expect(parsePngBinaryMetadata(new Uint8Array([1, 2, 3])).isPng).toBe(false);

    const jpgHeader = new Uint8Array(64).fill(0xff);
    expect(parsePngBinaryMetadata(jpgHeader).isPng).toBe(false);

    // Strip pHYs chunk (21 bytes at offset 33..54) -> defaults to 96 PPI
    const base = encodeStore24BitRgbPng(
      { width: 2, height: 2, colorSpace: 'srgb', data: new Uint8ClampedArray(16).fill(180) } as ImageData,
      1
    );
    const noPhys = new Uint8Array(base.length - 21);
    noPhys.set(base.subarray(0, 33), 0);
    noPhys.set(base.subarray(54), 33);
    const parsedNoPhys = parsePngBinaryMetadata(noPhys);
    expect(parsedNoPhys.isPng).toBe(true);
    expect(parsedNoPhys.declaredPpi).toBe(96);

    // Unit byte = 0 (aspect ratio unit, NOT meters) must NOT corrupt PPI
    const badUnit = new Uint8Array(base);
    badUnit[49] = 0;
    expect(parsePngBinaryMetadata(badUnit).declaredPpi).toBe(96);
  });

  it('rejects malformed, truncated, or schema-incomplete URL #s= style links safely', () => {
    expect(decodeStyleFromHash('')).toBeNull();
    expect(decodeStyleFromHash('#other=123')).toBeNull();
    expect(decodeStyleFromHash('#s=%%%notbase64%%%')).toBeNull();

    const incompleteB64 = btoa(JSON.stringify({ background: {} })).replace(/=+$/, '');
    expect(decodeStyleFromHash(`#s=${incompleteB64}`)).toBeNull();
  });

  it('falls back safely when ClipboardItem is missing, unsupported, or throws NotAllowedError', async () => {
    const origClipboardItem = globalThis.ClipboardItem;
    const origNavigator = globalThis.navigator;

    // Case 1: Pre-Safari / Node missing ClipboardItem
    Object.defineProperty(globalThis, 'ClipboardItem', { value: undefined, configurable: true });
    expect(await copyCanvasToClipboardSafe(async () => new Blob(['x']))).toBe('fallback-needed');

    // Case 2: ClipboardItem.supports('image/png') returns false
    class MockClipboardItem {
      constructor(public items: Record<string, Blob | Promise<Blob>>) {}
      static supports() {
        return false;
      }
    }
    Object.defineProperty(globalThis, 'ClipboardItem', { value: MockClipboardItem, configurable: true });
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: { write: vi.fn() } },
      configurable: true,
    });
    expect(await copyCanvasToClipboardSafe(async () => new Blob(['x']))).toBe('fallback-needed');

    // Case 3: supports true, write rejects NotAllowedError
    MockClipboardItem.supports = () => true;
    const rejectWrite = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: { write: rejectWrite } },
      configurable: true,
    });
    expect(await copyCanvasToClipboardSafe(async () => new Blob(['x']))).toBe('fallback-needed');

    // Case 4: succeeds cleanly
    const okWrite = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: { write: okWrite } },
      configurable: true,
    });
    expect(await copyCanvasToClipboardSafe(async () => new Blob(['x']))).toBe('copied');
    expect(okWrite).toHaveBeenCalledTimes(1);

    Object.defineProperty(globalThis, 'ClipboardItem', { value: origClipboardItem, configurable: true });
    Object.defineProperty(globalThis, 'navigator', { value: origNavigator, configurable: true });
  });
});
