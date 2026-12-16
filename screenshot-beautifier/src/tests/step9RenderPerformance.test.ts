/**
 * @file Step 9 Interactive 3D Performance, Mip-Pyramid Cache & Drag Isolation Suite (`step9RenderPerformance.test.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Validates the 3D interactive tilt optimization pipeline:
 *   1. `WarpPyramid` equivalence: `buildWarpPyramid` + `warpPerspectiveFromPyramid` matches
 *      `warpPerspective` bit-for-bit on resting renders (`interactive: false`), and executes
 *      cleanly under single-mip fast sampling (`interactive: true`) across moderate and steep tilts.
 *   2. Frame-to-frame mip-pyramid caching & interactive dither bypass: changing 3D `tilt` values
 *      across frames hits `RenderCache` without rebuilding flat card surfaces or calling
 *      `getImageData`, and interactive drags skip per-frame background dithering stalls.
 *   3. Transient `interacting` store state: toggling `setInteracting(true/false)` is idempotent
 *      and completely isolated from Zundo undo/redo history (`pastStates` / `futureStates`).
 */
import { describe, expect, it } from "vitest";
import { MapAssetResolver } from "../engine/assets/types";
import { tiltHomography } from "../engine/math/matrix";
import { meshFieldSize } from "../engine/render/background";
import { RenderCache } from "../engine/render/cache";
import { drawImageContent } from "../engine/render/content";
import type { CanvasLike, ImageLike, RenderEnvironment } from "../engine/render/env";
import {
  buildWarpPyramid,
  warpPerspective,
  warpPerspectiveFromPyramid,
  warpPyramidBytes,
} from "../engine/render/perspective";
import { renderScene } from "../engine/render/render";
import { createScene } from "../engine/scene/defaults";
import { useStudioStore } from "../state/store";

interface PerfCounters {
  createCanvas: number;
  getImageData: number;
  putImageData: number;
  shadowPasses: number;
  maxCreatedWidth: number;
  reset: () => void;
}

/**
 * Creates a stateful headless `RenderEnvironment` whose per-canvas RGBA buffers round-trip
 * `putImageData` / `getImageData` accurately while tracking expensive surface/pixel ops.
 */
function createInstrumentedEnv(fillRgba: [number, number, number, number] = [32, 48, 84, 255]): {
  env: RenderEnvironment;
  counters: PerfCounters;
  readBuffer: (canvas: CanvasLike) => Uint8ClampedArray;
} {
  const buffers = new WeakMap<object, Uint8ClampedArray>();
  const counters: PerfCounters = {
    createCanvas: 0,
    getImageData: 0,
    putImageData: 0,
    shadowPasses: 0,
    maxCreatedWidth: 0,
    reset() {
      this.createCanvas = 0;
      this.getImageData = 0;
      this.putImageData = 0;
      this.shadowPasses = 0;
      this.maxCreatedWidth = 0;
    },
  };

  const makeFilled = (w: number, h: number) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = (y * w + x) * 4;
        data[k] = (fillRgba[0] + x * 3) & 255;
        data[k + 1] = (fillRgba[1] + y * 5) & 255;
        data[k + 2] = (fillRgba[2] + ((x + y) << 1)) & 255;
        data[k + 3] = fillRgba[3];
      }
    }
    return data;
  };

  const env: RenderEnvironment = {
    createCanvas(width, height) {
      counters.createCanvas++;
      const w = Math.max(1, Math.ceil(width));
      const h = Math.max(1, Math.ceil(height));
      if (w > counters.maxCreatedWidth) counters.maxCreatedWidth = w;
      let buf = makeFilled(w, h);
      const noop = () => undefined;
      const canvasObj: { width: number; height: number; getContext: (type: "2d") => unknown } = {
        width: w,
        height: h,
        getContext: () => ctx,
      };
      buffers.set(canvasObj, buf);

      const ctx = {
        shadowBlur: 0,
        shadowColor: "",
        shadowOffsetX: 0,
        shadowOffsetY: 0,
        save: noop,
        restore: () => {
          ctx.shadowBlur = 0;
        },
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
        rect: noop,
        clip: noop,
        fill: () => {
          if (ctx.shadowBlur > 0) counters.shadowPasses++;
        },
        stroke: noop,
        fillRect: noop,
        clearRect: noop,
        drawImage: noop,
        fillText: noop,
        measureText: (t: string) => ({ width: t.length * 7 }),
        createLinearGradient: () => ({ addColorStop: noop }),
        createRadialGradient: () => ({ addColorStop: noop }),
        createPattern: () => ({}),
        getImageData: () => {
          counters.getImageData++;
          return { data: buf, width: canvasObj.width, height: canvasObj.height };
        },
        putImageData: (img: ImageData) => {
          counters.putImageData++;
          buf = new Uint8ClampedArray(img.data);
          buffers.set(canvasObj, buf);
        },
      };

      return canvasObj as unknown as CanvasLike;
    },
    createImageData(data, width, height) {
      return { data, width, height } as ImageData;
    },
  };

  return {
    env,
    counters,
    readBuffer: (c) => buffers.get(c as unknown as object) ?? new Uint8ClampedArray(0),
  };
}

describe("Step 9 Performance — Mip-Pyramid Cache, Interactive Draft Path & Drag State", () => {
  it("matches warpPerspective bit-for-bit via WarpPyramid and supports interactive coarse warp", () => {
    const { env, readBuffer } = createInstrumentedEnv([44, 96, 180, 255]);
    const srcW = 160;
    const srcH = 100;
    const srcCanvas = env.createCanvas(srcW, srcH);

    // Build reusable premultiplied mip pyramid once and validate baseline byte accounting.
    const pyramid = buildWarpPyramid(srcCanvas, srcW, srcH);
    expect(warpPyramidBytes(pyramid)).toBe(srcW * srcH * 4);

    // 1. Resting quality path (`interactive = false`): must produce bit-identical bytes.
    const moderateTilt = tiltHomography(srcW, srcH, {
      rotateX: 16,
      rotateY: -20,
      rotateZ: 4,
      perspective: 2.8,
    });
    const direct = warpPerspective(env, srcCanvas, srcW, srcH, moderateTilt, 240, 160, false)!;
    const cached = warpPerspectiveFromPyramid(env, pyramid, moderateTilt, 240, 160, false)!;

    expect(direct).not.toBeNull();
    expect(cached).not.toBeNull();
    expect(cached.x).toBe(direct.x);
    expect(cached.y).toBe(direct.y);
    expect(cached.canvas.width).toBe(direct.canvas.width);
    expect(cached.canvas.height).toBe(direct.canvas.height);
    expect(readBuffer(cached.canvas)).toEqual(readBuffer(direct.canvas));

    // 2. Interactive draft path (`interactive = true`): fast single-mip sampling with same bounds.
    const fast = warpPerspectiveFromPyramid(env, pyramid, moderateTilt, 240, 160, true)!;
    expect(fast).not.toBeNull();
    expect(fast.x).toBe(direct.x);
    expect(fast.y).toBe(direct.y);
    expect(fast.canvas.width).toBe(direct.canvas.width);
    expect(fast.canvas.height).toBe(direct.canvas.height);

    // Center pixel of warped opaque source card must remain fully opaque.
    const fastBuf = readBuffer(fast.canvas);
    const midIdx =
      (Math.floor(fast.canvas.height / 2) * fast.canvas.width +
        Math.floor(fast.canvas.width / 2)) *
      4;
    expect(fastBuf[midIdx + 3]).toBeGreaterThan(240);

    // 3. Steep tilt / close perspective minification safely constructs coarser mip levels on demand.
    const steepTilt = tiltHomography(srcW, srcH, {
      rotateX: 35,
      rotateY: 35,
      rotateZ: -8,
      perspective: 1.5,
    });
    const steepFast = warpPerspectiveFromPyramid(env, pyramid, steepTilt, 240, 160, true);
    expect(steepFast).not.toBeNull();
    const steepFull = warpPerspectiveFromPyramid(env, pyramid, steepTilt, 240, 160, false);
    expect(steepFull).not.toBeNull();
    expect(warpPyramidBytes(pyramid)).toBeGreaterThan(srcW * srcH * 4);
  });

  it("reuses cached WarpPyramid and avoids flat card redraws and getImageData stalls during 3D drag frames", () => {
    const { env, counters } = createInstrumentedEnv([22, 24, 30, 255]);
    const cache = new RenderCache(64 * 1024 * 1024);
    const mockImg = { width: 800, height: 500 } as unknown as ImageLike;
    const assets = new MapAssetResolver([
      { id: "shot", width: 800, height: 500, images: [{ image: mockImg, width: 800, height: 500 }] },
    ]);

    const base = createScene({
      content: { kind: "image", assetId: "shot" },
      card: {
        ...createScene().card,
        tilt: { rotateX: 12, rotateY: -15, rotateZ: 0, perspective: 3 },
      },
    });
    const outCanvas = env.createCanvas(600, 400);
    const outCtx = outCanvas.getContext("2d")!;

    // Prime interactive pyramid + background cache with first interactive frame.
    renderScene(outCtx, base, assets, {
      env,
      cache,
      scale: 0.5,
      interactive: true,
    });
    const missesAfterPrime = cache.misses;
    counters.reset();

    // Drag tilt through multiple subsequent angles with interactive: true.
    const dragAngles = [
      { rotateX: 18, rotateY: 14, rotateZ: -3, perspective: 3 },
      { rotateX: -14, rotateY: 22, rotateZ: 2, perspective: 2.6 },
      { rotateX: 25, rotateY: -18, rotateZ: 0, perspective: 2.2 },
    ];
    for (const tilt of dragAngles) {
      const nextScene = {
        ...base,
        card: { ...base.card, tilt },
      };
      renderScene(outCtx, nextScene, assets, {
        env,
        cache,
        scale: 0.5,
        interactive: true,
      });
    }

    // Zero flat-card getImageData premultiplications and zero CPU background dither readbacks across all 3 drag frames.
    expect(counters.getImageData).toBe(0);
    expect(cache.hits).toBeGreaterThanOrEqual(dragAngles.length);
    expect(cache.misses).toBe(missesAfterPrime);

    // Release / settle back to resting crispness (`interactive: false`) executes cleanly.
    const settled = {
      ...base,
      card: { ...base.card, tilt: dragAngles[dragAngles.length - 1]! },
    };
    expect(() =>
      renderScene(outCtx, settled, assets, {
        env,
        cache,
        scale: 0.5,
        interactive: false,
      }),
    ).not.toThrow();
  });

  it("isolates setInteracting draft flag from Zundo undo/redo history and keeps transitions idempotent", () => {
    const store = useStudioStore.getState();
    store.setInteracting(false);
    const pastBefore = useStudioStore.temporal.getState().pastStates.length;
    const futureBefore = useStudioStore.temporal.getState().futureStates.length;

    store.setInteracting(true);
    expect(useStudioStore.getState().interacting).toBe(true);

    // Repeating same value should be a clean idempotent no-op.
    store.setInteracting(true);
    expect(useStudioStore.getState().interacting).toBe(true);

    store.setInteracting(false);
    expect(useStudioStore.getState().interacting).toBe(false);

    expect(useStudioStore.temporal.getState().pastStates.length).toBe(pastBefore);
    expect(useStudioStore.temporal.getState().futureStates.length).toBe(futureBefore);
  });

  it("bounds mesh grid resolution, multi-layer shadows, and interactive content blur work during drags", () => {
    // 1. Mesh field grid uses coarse <=160px longest edge interactively and full <=640px at rest.
    const restMesh = meshFieldSize(2400, 1600, false);
    const dragMesh = meshFieldSize(2400, 1600, true);
    expect(Math.max(restMesh.fw, restMesh.fh)).toBe(640);
    expect(Math.max(dragMesh.fw, dragMesh.fh)).toBeLessThanOrEqual(160);
    expect(dragMesh.fw * dragMesh.fh).toBeLessThan(restMesh.fw * restMesh.fh * 0.15);

    // 2. Multi-layer shadow preset limits interactive shadowBlur passes to 1 while resting draws all layers.
    const { env, counters } = createInstrumentedEnv([30, 30, 36, 255]);
    const cache = new RenderCache(32 * 1024 * 1024);
    const mockImg = { width: 1600, height: 1000 } as unknown as ImageLike;
    const assets = new MapAssetResolver([
      { id: "shot", width: 1600, height: 1000, images: [{ image: mockImg, width: 1600, height: 1000 }] },
    ]);

    const scene = createScene({
      content: { kind: "image", assetId: "shot" },
      card: {
        ...createScene().card,
        shadow: { preset: "deep", strength: 1, color: "#000000" },
        filters: { ...createScene().card.filters, blur: 6 },
      },
    });
    const outCanvas = env.createCanvas(800, 500);
    const outCtx = outCanvas.getContext("2d")!;

    counters.reset();
    renderScene(outCtx, scene, assets, { env, cache, scale: 1, interactive: true });
    const interactiveShadows = counters.shadowPasses;

    counters.reset();
    renderScene(outCtx, scene, assets, { env, cache, scale: 1, interactive: false });
    const restingShadows = counters.shadowPasses;

    expect(interactiveShadows).toBe(1);
    expect(restingShadows).toBeGreaterThan(interactiveShadows);

    // 3. Soft blur intermediate surface caps at <=720px interactively and keeps full resolution at rest.
    counters.reset();
    drawImageContent(
      outCtx as never,
      scene,
      { x: 0, y: 0, width: 1600, height: 1000 },
      1,
      { env, cache: new RenderCache(), assets },
      "stretch",
      true,
    );
    expect(counters.maxCreatedWidth).toBeLessThanOrEqual(720);

    counters.reset();
    drawImageContent(
      outCtx as never,
      scene,
      { x: 0, y: 0, width: 1600, height: 1000 },
      1,
      { env, cache: new RenderCache(), assets },
      "stretch",
      false,
    );
    expect(counters.maxCreatedWidth).toBe(1600);
  });
});
