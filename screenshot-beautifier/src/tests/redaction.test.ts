import { describe, expect, it } from 'vitest';
import { applyIrreversibleRedactionToImageData } from '../engine/redaction';
import { encodeStore24BitRgbPng } from '../workers/encode.worker';
import type { AnnotationLayer } from '../types/studio';

type RedactLayer = Extract<AnnotationLayer, { type: 'redact' }>;

function makeImageBuffer(
  width: number,
  height: number,
  fillInteriorSecret: (x: number, y: number) => [number, number, number, number]
): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      // Known clean exterior background gradient
      const bgR = 30 + ((x * 2) % 40);
      const bgG = 42 + ((y * 3) % 50);
      const bgB = 68;
      data[idx] = bgR;
      data[idx + 1] = bgG;
      data[idx + 2] = bgB;
      data[idx + 3] = 255;

      // Inject secret content strictly inside the secret zones
      const [sr, sg, sb, sa] = fillInteriorSecret(x, y);
      if (sa > 0) {
        data[idx] = sr;
        data[idx + 1] = sg;
        data[idx + 2] = sb;
        data[idx + 3] = 255;
      }
    }
  }
  return { width, height, data, colorSpace: 'srgb' } as ImageData;
}

describe('Irreversible Redaction Byte-Identity', () => {
  it('produces identical PNG bytes regardless of pixel secrets inside 4 overlapping and edge-touching redaction boxes', () => {
    const W = 120;
    const H = 80;

    // Box 1 & Box 2 overlap at (24..54, 16..40); Box 3 touches right/bottom edge; Box 4 spans top edge
    const boxes: RedactLayer[] = [
      {
        id: 'r1',
        name: 'Box 1',
        type: 'redact',
        zPlacement: 'above',
        visible: true,
        locked: false,
        x: 20 / W,
        y: 12 / H,
        w: 36 / W,
        h: 22 / H,
        style: 'frosted',
        solidColor: '#18181B',
        seed: 4242,
      },
      {
        id: 'r2',
        name: 'Box 2 Overlap',
        type: 'redact',
        zPlacement: 'above',
        visible: true,
        locked: false,
        x: 34 / W,
        y: 22 / H,
        w: 32 / W,
        h: 24 / H,
        style: 'mosaic',
        solidColor: '#18181B',
        seed: 9001,
      },
      {
        id: 'r3',
        name: 'Box 3 Edge',
        type: 'redact',
        zPlacement: 'above',
        visible: true,
        locked: false,
        x: 90 / W,
        y: 52 / H,
        w: 30 / W,
        h: 28 / H,
        style: 'frosted',
        solidColor: '#18181B',
        seed: 1337,
      },
      {
        id: 'r4',
        name: 'Box 4 Solid',
        type: 'redact',
        zPlacement: 'above',
        visible: true,
        locked: false,
        x: 0,
        y: 0,
        w: 24 / W,
        h: 18 / H,
        style: 'solid',
        solidColor: '#27272A',
        seed: 7,
      },
    ];

    const isInsideAnyBox = (x: number, y: number) =>
      boxes.some((b) => {
        const rx = Math.floor(b.x * W);
        const ry = Math.floor(b.y * H);
        const rw = Math.ceil(b.w * W);
        const rh = Math.ceil(b.h * H);
        return x >= rx && x < rx + rw && y >= ry && y < ry + rh;
      });

    // Image A: secret pixels filled with black zeros (0,0,0)
    const imgA = makeImageBuffer(W, H, (x, y) =>
      isInsideAnyBox(x, y) ? [0, 0, 0, 255] : [0, 0, 0, 0]
    );

    // Image B: completely different high-contrast neon/white stripe secret pixels
    const imgB = makeImageBuffer(W, H, (x, y) =>
      isInsideAnyBox(x, y)
        ? [(x * 19) % 255, (y * 37) % 255, 255, 255]
        : [0, 0, 0, 0]
    );

    const crop = { x: 0, y: 0, w: 1, h: 1 };
    applyIrreversibleRedactionToImageData(imgA, crop, boxes);
    applyIrreversibleRedactionToImageData(imgB, crop, boxes);

    expect(imgA.data).toEqual(imgB.data);

    const pngA = encodeStore24BitRgbPng(imgA, 2);
    const pngB = encodeStore24BitRgbPng(imgB, 2);
    expect(pngA).toEqual(pngB);
  });

  it('ignores hidden redaction layers and clamps cropped corner redactions without corrupting neighbor pixels', () => {
    const W = 40;
    const H = 40;
    const img = makeImageBuffer(W, H, () => [0, 0, 0, 0]);
    const beforeSnapshot = new Uint8ClampedArray(img.data);

    const hiddenLayer: RedactLayer = {
      id: 'r-hidden',
      name: 'Hidden',
      type: 'redact',
      zPlacement: 'above',
      visible: false,
      locked: false,
      x: 0.1,
      y: 0.1,
      w: 0.5,
      h: 0.5,
      style: 'solid',
      solidColor: '#FF0000',
      seed: 1,
    };
    applyIrreversibleRedactionToImageData(img, { x: 0, y: 0, w: 1, h: 1 }, [hiddenLayer]);
    expect(img.data).toEqual(beforeSnapshot);

    // Apply visible frosted box clipped to bottom-right corner under partial crop
    const cornerRedact: RedactLayer = {
      ...hiddenLayer,
      id: 'r-corner',
      visible: true,
      style: 'frosted',
      x: 0.5,
      y: 0.5,
      w: 0.8,
      h: 0.8,
    };
    applyIrreversibleRedactionToImageData(img, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, [cornerRedact]);

    // Every RGBA channel stays integer-bounded 0..255 with opaque alpha
    for (let i = 0; i < img.data.length; i += 4) {
      expect(img.data[i]!).toBeGreaterThanOrEqual(0);
      expect(img.data[i]!).toBeLessThanOrEqual(255);
      expect(img.data[i + 3]).toBe(255);
    }
    // Exterior pixel (0,0) untouched
    expect(img.data.subarray(0, 4)).toEqual(beforeSnapshot.subarray(0, 4));
  });
});
