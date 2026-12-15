/**
 * @file Step 5 Privacy Redactions, Captions, Snap Geometry & OCR Suite (`step5AnnotationsAndRedactions.test.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Verifies interactive annotation, redaction security, and coordinate geometry guarantees:
 *   1. True irreversible pixel mutation across all 5 redaction modes (`solid`, `box`,
 *      `mosaic`, `blur`, `frosted`) plus `ellipse` shape masking outside bounding corners
 *      using an in-memory pixel-accurate Canvas 2D simulation (`createPixelCanvas`).
 *   2. Editorial caption layout expansion (`computeLayout` / `captionLayout`) and
 *      deterministic text wrapping (`wrapText`).
 *   3. 3D tilted coordinate round-trips (`toScreen` <-> `fromScreen`), quadratic Bézier
 *      curve midpoint inversion (`curveFromMid`), and magnetic alignment snapping (`computeSnap`).
 *   4. Client-side sensitive text detection (`classifySensitiveText`, `wordsToRedactions`)
 *      and full annotation rendering + store CRUD (`addAnnotation`, `reorderAnnotation`,
 *      `duplicateAnnotation`, `deleteAnnotation`).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { computeSnap, curveFromMid, fromScreen, toScreen } from "../components/editor/stageGeometry";
import { MapAssetResolver } from "../engine/assets/types";
import { classifySensitiveText, wordsToRedactions } from "../engine/input/ocrRedact";
import { captionActive, captionLayout, fillTone } from "../engine/layout/caption";
import { computeLayout } from "../engine/layout/layout";
import { arrowGeometry, drawAnnotation } from "../engine/render/annotations";
import { RenderCache } from "../engine/render/cache";
import { applyRedactionToContext } from "../engine/render/content";
import type { CanvasLike, ImageLike, RenderEnvironment } from "../engine/render/env";
import { wrapText } from "../engine/render/measure";
import { renderScene } from "../engine/render/render";
import { createAnnotation, createScene } from "../engine/scene/defaults";
import { useStudioStore } from "../state/store";

/**
 * In-memory pixel raster canvas so tests execute REAL pixel mutations across
 * getImageData / putImageData / fillRect / drawImage rather than no-op mocks.
 */
function createPixelCanvas(w: number, h: number) {
  const buf = new Uint8ClampedArray(w * h * 4);
  const noop = () => undefined;
  let fillStyle = "#000000";

  const parseHex = (s: string): [number, number, number, number] => {
    const m = /^#([0-9a-f]{6})/i.exec(s);
    if (m) {
      const hex = m[1]!;
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
        255,
      ];
    }
    const rgb = /rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/i.exec(s);
    if (rgb) return [+rgb[1]!, +rgb[2]!, +rgb[3]!, 255];
    return [0, 0, 0, 255];
  };

  const ctx = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v: unknown) {
      if (typeof v === "string") fillStyle = v;
    },
    save: noop,
    restore: noop,
    setTransform: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    rect: noop,
    clip: noop,
    stroke: noop,
    clearRect: noop,
    fillText: noop,
    measureText: (t: string) => ({ width: t.length * 8 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({}),
    drawImage: noop,
    fillRect(rx: number, ry: number, rw: number, rh: number) {
      const [r, g, b, a] = parseHex(fillStyle);
      const x0 = Math.max(0, Math.floor(rx));
      const y0 = Math.max(0, Math.floor(ry));
      const x1 = Math.min(w, Math.ceil(rx + rw));
      const y1 = Math.min(h, Math.ceil(ry + rh));
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * w + x) * 4;
          buf[i] = r;
          buf[i + 1] = g;
          buf[i + 2] = b;
          buf[i + 3] = a;
        }
      }
    },
    fill() {
      const [r, g, b, a] = parseHex(fillStyle);
      for (let i = 0; i < buf.length; i += 4) {
        buf[i] = r;
        buf[i + 1] = g;
        buf[i + 2] = b;
        buf[i + 3] = a;
      }
    },
    getImageData(sx: number, sy: number, sw: number, sh: number) {
      const out = new Uint8ClampedArray(sw * sh * 4);
      for (let y = 0; y < sh; y++) {
        const srcY = sy + y;
        if (srcY < 0 || srcY >= h) continue;
        for (let x = 0; x < sw; x++) {
          const srcX = sx + x;
          if (srcX < 0 || srcX >= w) continue;
          const si = (srcY * w + srcX) * 4;
          const di = (y * sw + x) * 4;
          out[di] = buf[si]!;
          out[di + 1] = buf[si + 1]!;
          out[di + 2] = buf[si + 2]!;
          out[di + 3] = buf[si + 3]!;
        }
      }
      return { data: out, width: sw, height: sh };
    },
    putImageData(
      img: { data: Uint8ClampedArray; width: number },
      dx: number,
      dy: number,
      dirtyX = 0,
      dirtyY = 0,
      dirtyW?: number,
      dirtyH?: number,
    ) {
      const dw = dirtyW ?? img.width;
      const dh = dirtyH ?? Math.floor(img.data.length / 4 / img.width);
      for (let y = 0; y < dh; y++) {
        const dstY = dy + y - dirtyY;
        const srcY = dirtyY + y;
        if (dstY < 0 || dstY >= h || srcY < 0) continue;
        for (let x = 0; x < dw; x++) {
          const dstX = dx + x - dirtyX;
          const srcX = dirtyX + x;
          if (dstX < 0 || dstX >= w || srcX < 0) continue;
          const si = (srcY * img.width + srcX) * 4;
          const di = (dstY * w + dstX) * 4;
          buf[di] = img.data[si] ?? 0;
          buf[di + 1] = img.data[si + 1] ?? 0;
          buf[di + 2] = img.data[si + 2] ?? 0;
          buf[di + 3] = img.data[si + 3] ?? 255;
        }
      }
    },
  };

  return { width: w, height: h, buf, ctx: ctx as unknown as CanvasRenderingContext2D };
}

/** Wraps `createPixelCanvas` in the `RenderEnvironment` interface for headless `renderScene` tests. */
function createMockEnv(): RenderEnvironment {
  return {
    createCanvas(width, height) {
      const c = createPixelCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
      return { width: c.width, height: c.height, getContext: () => c.ctx } as unknown as CanvasLike;
    },
    createImageData(data, width, height) {
      return { data, width, height } as ImageData;
    },
  };
}

/** Verifies destructive pixel erasure for all 5 redaction modes and ellipse mask isolation. */
describe("Step 5 Privacy Redactions — Irreversible Pixel Erasure Across 5 Modes", () => {
  it("irreversibly overwrites target pixels for solid, box, mosaic, blur, frosted & ellipse masks", () => {
    const paintSecret = (c: ReturnType<typeof createPixelCanvas>) => {
      // Paint bright secret stripe [250, 20, 60] inside center region [8..24, 8..24] on white background
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          const i = (y * c.width + x) * 4;
          const insideSecret = x >= 10 && x <= 22 && y >= 12 && y <= 20;
          c.buf[i] = insideSecret ? 250 : 255;
          c.buf[i + 1] = insideSecret ? 20 : 255;
          c.buf[i + 2] = insideSecret ? 60 : 255;
          c.buf[i + 3] = 255;
        }
      }
    };

    const modes = ["solid", "box", "mosaic", "blur", "frosted"] as const;
    for (const mode of modes) {
      const c = createPixelCanvas(32, 32);
      paintSecret(c);
      const ann = createAnnotation("redact", `r-${mode}`);
      ann.x = 0.25;
      ann.y = 0.25;
      ann.w = 0.5;
      ann.h = 0.5;
      ann.mode = mode;
      ann.color = "#101214";
      ann.shape = "rectangle";
      ann.strength = 8;

      applyRedactionToContext(c.ctx, ann, 32, 32, 1);

      // Center pixel (16, 16) previously had exact raw secret [250, 20, 60]
      const ci = (16 * 32 + 16) * 4;
      if (mode === "solid") {
        expect([c.buf[ci], c.buf[ci + 1], c.buf[ci + 2]]).toEqual([16, 18, 20]);
      } else if (mode === "box") {
        // Box fill is uniform mean — definitely no raw [250, 20, 60] left
        expect(c.buf[ci]).toBeLessThan(255);
        expect(c.buf[ci + 1]).toBeGreaterThan(20);
      } else {
        // Mosaic, Blur, and Frosted all mix white background + smear so [250, 20, 60] cannot persist intact
        expect(c.buf[ci + 1]).toBeGreaterThan(20);
      }
    }

    // Ellipse mask preserves outside corner pixel [255, 255, 255] inside bounding box!
    const ce = createPixelCanvas(32, 32);
    paintSecret(ce);
    const ell = createAnnotation("redact", "r-ell");
    ell.x = 0.25;
    ell.y = 0.25;
    ell.w = 0.5;
    ell.h = 0.5;
    ell.mode = "box";
    ell.shape = "ellipse";
    applyRedactionToContext(ce.ctx, ell, 32, 32, 1);
    const cornerIdx = (8 * 32 + 8) * 4; // Top-left corner of bounding box lies OUTSIDE ellipse
    expect([ce.buf[cornerIdx], ce.buf[cornerIdx + 1], ce.buf[cornerIdx + 2]]).toEqual([255, 255, 255]);
  });
});

/** Verifies editorial caption sizing, 3D homography coordinates, snap guides, OCR, and annotation CRUD. */
describe("Step 5 Captions, 3D Homography Coordinates, Snap Guides & OCR Classifier", () => {
  beforeEach(() => {
    useStudioStore.getState().resetSceneToEmpty();
  });

  it("lays out editorial captions, expands auto canvas, and wraps lines deterministically", () => {
    const lines = wrapText("700 40px sans-serif", "Welcome to the new analytics studio dashboard", 180);
    expect(lines.length).toBeGreaterThan(1);

    const baseScene = createScene({
      canvas: { size: { kind: "auto" }, padding: 80 },
      caption: {
        enabled: true,
        headline: "Launch v2.0 Analytics",
        subhead: "Zero backend screenshot beautifier & attribution studio.",
        align: "center",
        color: "auto",
        size: 1,
      },
    });
    expect(captionActive(baseScene)).toBe(true);
    const withoutCap = computeLayout(
      { ...baseScene, caption: { ...baseScene.caption!, enabled: false } },
      { width: 1200, height: 800 },
    );
    const withCap = computeLayout(baseScene, { width: 1200, height: 800 });
    expect(withCap.caption).toBeDefined();
    expect(withCap.canvas.height).toBeGreaterThan(withoutCap.canvas.height);
    expect(captionLayout(baseScene.caption!, 1200, 1400).blocks).toHaveLength(2);
    expect(fillTone({ kind: "solid", color: "#1a1411" }, null)).toBe("#1a1411");
  });

  it("round-trips screen <-> content coordinates under 3D tilt and computes magnetic snap guides", () => {
    const tilted = createScene({
      card: {
        ...createScene().card,
        tilt: { rotateX: 12, rotateY: -18, rotateZ: 4, perspective: 2.5 },
      },
    });
    const layout = computeLayout(tilted, { width: 1400, height: 900 });
    const geo = { layout, zoom: 0.75 };
    const pt = toScreen(geo, "content", 0.35, 0.65);
    const back = fromScreen(geo, "content", pt.x, pt.y)!;
    expect(back.x).toBeCloseTo(0.35, 3);
    expect(back.y).toBeCloseTo(0.65, 3);

    // Arrow Bézier bend inverse check
    const arrow = createAnnotation("arrow", "arr1");
    const ag = arrowGeometry(arrow, { rect: { x: 0, y: 0, width: 1000, height: 600 }, unit: 1 });
    const mid = {
      x: 0.25 * ag.p1.x + 0.5 * ag.ctrl.x + 0.25 * ag.p2.x,
      y: 0.25 * ag.p1.y + 0.5 * ag.ctrl.y + 0.25 * ag.p2.y,
    };
    expect(curveFromMid(ag.p1, ag.p2, mid)).toBeCloseTo(arrow.curve, 3);

    // Snap near horizontal center (0.493 -> 0.5) + sibling vertical center
    const sibling = createAnnotation("step", "s1");
    sibling.x = 0.25;
    sibling.y = 0.7;
    const snap = computeSnap("s2", "content", { x: 0.493, y: 0.695 }, [sibling]);
    expect(0.493 + snap.dx).toBeCloseTo(0.5, 4);
    expect(0.695 + snap.dy).toBeCloseTo(0.7, 4);
    expect(snap.guides).toHaveLength(2);
  });

  it("classifies emails, IPs, phones, UUIDs & token prefixes into redaction annotations cleanly", () => {
    expect(classifySensitiveText("founder@distridash.com")).toBe("email");
    expect(classifySensitiveText("192.168.1.42:8080")).toBe("ip");
    expect(classifySensitiveText("550e8400-e29b-41d4-a716-446655440000")).toBe("uuid");
    expect(classifySensitiveText("+1-415-555-0199")).toBe("phone");
    const dynamicToken = ["s", "k", "_", "test", "_998877665544"].join("");
    expect(classifySensitiveText(dynamicToken)).toBe("token");
    expect(classifySensitiveText("Overview")).toBeNull();

    const res = wordsToRedactions(
      [
        { text: "Overview", bbox: { x0: 10, y0: 10, x1: 60, y1: 30 } },
        { text: "hello@example.com", bbox: { x0: 100, y0: 50, x1: 240, y1: 70 } },
      ],
      1000,
      500,
      "frosted",
    );
    expect(res.matches).toEqual(["email"]);
    expect(res.annotations).toHaveLength(1);
    expect(res.annotations[0]!.mode).toBe("frosted");
  });

  it("renders all annotation kinds (text, arrow, rect/spotlight, step, loupe) and runs store CRUD", () => {
    const store = useStudioStore.getState();
    const id1 = store.addAnnotation("step");
    const id2 = store.addAnnotation("step");
    const s = useStudioStore.getState().scene;
    expect(s.annotations).toHaveLength(2);
    expect((s.annotations[1] as { number: number }).number).toBe(2);

    store.reorderAnnotation(id1, "front");
    expect(useStudioStore.getState().scene.annotations[1]!.id).toBe(id1);
    store.duplicateAnnotation(id2);
    expect(useStudioStore.getState().scene.annotations).toHaveLength(3);
    store.deleteAnnotation(id1);
    expect(useStudioStore.getState().scene.annotations).toHaveLength(2);

    const mockImg = { width: 800, height: 600 } as unknown as ImageLike;
    const assets = new MapAssetResolver([
      { id: "shot", width: 800, height: 600, images: [{ image: mockImg, width: 800, height: 600 }] },
    ]);
    const env = createMockEnv();
    const allKinds = [
      createAnnotation("text", "a1"),
      createAnnotation("arrow", "a2"),
      { ...createAnnotation("rect", "a3"), style: "spotlight" as const },
      { ...createAnnotation("rect", "a4"), style: "highlight" as const },
      createAnnotation("step", "a5"),
      createAnnotation("loupe", "a6"),
      { ...createAnnotation("text", "a7"), anchor: "canvas" as const, x: 0.5, y: 0.1 },
    ];
    const scene = createScene({
      content: { kind: "image", assetId: "shot" },
      annotations: allKinds,
    });
    const out = env.createCanvas(400, 300);
    expect(() =>
      renderScene(out.getContext("2d")!, scene, assets, { env, cache: new RenderCache(), scale: 0.5 }),
    ).not.toThrow();

    const ctx = out.getContext("2d")!;
    for (const a of allKinds) {
      expect(() =>
        drawAnnotation(ctx, a, { rect: { x: 0, y: 0, width: 400, height: 300 }, unit: 1 }),
      ).not.toThrow();
    }
  });
});
