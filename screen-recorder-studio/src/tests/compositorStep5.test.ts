/**
 * @module tests/compositorStep5
 * Unit tests verifying 3x3 inverse projective mask homographies, CSS gradient stop parsing,
 * stage dimension resolution, and adaptive compositor layer filtering gates.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeProjectedFootageQuad,
  footageAt,
  footagePoint,
  homographyFromQuad,
  sourceUvToStagePoint,
  stagePointToSourceUv,
  zoomCropFromBounds,
} from "../compositor/maskHomography";
import { segmentBoundsFromAmountCenter } from "../physics/cameraMath";
import {
  parseCssStopsForShader,
  resolveCanvasDimensions,
  usesLayerFilters,
} from "../compositor/presets";
import { createPreviewRenderLoop } from "../compositor/renderLoop";
import {
  COMPOSITE_SHADER_SOURCE,
  MASK_SHADER_SOURCE,
  validateWgslShaderStructure,
} from "../compositor/webgpu/WebGpuCompositor";

describe("Step 5: Dual-Backend GPU Compositor, Heckbert Homography & Render Loop", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("gates heavy layer filters cleanly via usesLayerFilters() 2-tier bypass", () => {
    const baseSpec = {
      frameWidth: 1920,
      frameHeight: 1080,
      cropX: 0,
      cropY: 0,
      cropWidth: 1920,
      cropHeight: 1080,
      targetWidth: 1280,
      targetHeight: 720, // 1920/1280 = 1.5 <= 2.19 shrink threshold
      motionBlurAmount: 0.5,
      motionVectorMag: 0,
      zoomVelocity: 0,
      preserveSourceAlpha: false,
      enhanceUpscaleMix: 0,
      enhanceDetailEnabled: false,
    };

    // Unblurred, <= 2.19x downscale, no enhance -> fast plain bypass
    expect(usesLayerFilters(baseSpec)).toBe(false);

    // Minified beyond 2.19x (e.g. 4K source inside 1080p card = 3.2x) -> shrink_ring enabled
    expect(
      usesLayerFilters({
        ...baseSpec,
        cropWidth: 3840,
        targetWidth: 1200,
      })
    ).toBe(true);

    // Directional zoom blur or high-res detail sharpen keeps full pipeline
    expect(usesLayerFilters({ ...baseSpec, zoomVelocity: 0.04 })).toBe(true);
    expect(usesLayerFilters({ ...baseSpec, enhanceDetailEnabled: true })).toBe(true);
  });

  it("validates Heckbert projective homography round-trips across tilted 3D quads", () => {
    const quad = computeProjectedFootageQuad({
      cardRect: { x: 0.08, y: 0.08, width: 0.84, height: 0.84 },
      tiltXDeg: 8,
      tiltYDeg: -14,
    });
    expect(quad.projective).toBe(true);

    const h = homographyFromQuad(quad);
    expect(h).toHaveLength(9);

    // Verify exact forward -> inverse projection round-trip at all 4 corners + off-center interior
    const testPoints: [number, number][] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0.37, 0.64],
    ];
    for (const [u, v] of testPoints) {
      const [sx, sy] = footagePoint(quad, u, v);
      const [ru, rv] = footageAt(quad, sx, sy);
      expect(ru).toBeCloseTo(u, 5);
      expect(rv).toBeCloseTo(v, 5);
    }

    // Also verify bilinear (untilt) inverse Newton convergence
    const flatQuad = computeProjectedFootageQuad({
      cardRect: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
      tiltXDeg: 0,
      tiltYDeg: 0,
    });
    expect(flatQuad.projective).toBe(false);
    const [fx, fy] = footagePoint(flatQuad, 0.25, 0.75);
    const [bx, by] = footageAt(flatQuad, fx, fy);
    expect(bx).toBeCloseTo(0.25, 5);
    expect(by).toBeCloseTo(0.75, 5);
  });

  it("validates WGSL shader syntax and required entrypoints for compositeFrame and mask", () => {
    const comp = validateWgslShaderStructure(COMPOSITE_SHADER_SOURCE);
    expect(comp.valid).toBe(true);
    expect(comp.entryPoints).toContain("vs_main");
    expect(comp.entryPoints).toContain("fs_main_plain");
    expect(comp.entryPoints).toContain("fs_main_full");

    const mask = validateWgslShaderStructure(MASK_SHADER_SOURCE);
    expect(mask.valid).toBe(true);
    expect(mask.entryPoints).toContain("vs_main");
    expect(mask.entryPoints).toContain("fs_mask");
  });

  it("coalesces paused rAF paints, throttles scrubs (33ms), and fires 150ms high-res settle", async () => {
    vi.useFakeTimers();
    const renders: boolean[] = [];
    let rafQueue: FrameRequestCallback[] = [];
    let nextRafId = 1;

    const loop = createPreviewRenderLoop({
      compose: () => undefined,
      render: (highResSettle) => renders.push(highResSettle),
      requestFrame: (cb) => {
        rafQueue.push(cb);
        return nextRafId++;
      },
      cancelFrame: () => {
        rafQueue = [];
      },
    });

    // Rapid duplicate paused render requests coalesce into 1 single frame!
    loop.requestRender();
    loop.requestRender();
    loop.requestRender();
    expect(rafQueue.length).toBe(1);
    rafQueue.shift()?.(16);
    expect(renders).toEqual([true]);

    // Rapid scrub fires draft render (highResSettle=false) then delayed 150ms Retina settle (true)
    await vi.advanceTimersByTimeAsync(40);
    loop.requestRender({ immediateScrub: true });
    rafQueue.shift()?.(60);
    expect(renders).toEqual([true, false]);

    await vi.advanceTimersByTimeAsync(160);
    expect(renders).toEqual([true, false, true]);

    // Suspending clears pending work without waking GPU
    loop.setState(false, true);
    loop.requestRender();
    expect(rafQueue.length).toBe(0);
    loop.dispose();
  });

  it("resolves aspect dimensions and shader CSS gradient stops cleanly", () => {
    expect(resolveCanvasDimensions("16:9")).toEqual({ width: 1920, height: 1080 });
    expect(resolveCanvasDimensions("9:16")).toEqual({ width: 1080, height: 1920 });
    expect(resolveCanvasDimensions("1:1")).toEqual({ width: 1080, height: 1080 });
    expect(resolveCanvasDimensions("4:5")).toEqual({ width: 1080, height: 1350 });
    expect(parseCssStopsForShader("linear-gradient(135deg, #312e81 0%, #4f46e5 48%, #7c3aed 100%)")).toEqual([
      "#312e81",
      "#7c3aed",
    ]);
  });

  it("round-trips stage points <-> source UVs accurately under 3D tilt, padding, and off-center zoom", () => {
    const quad = computeProjectedFootageQuad({
      cardRect: { x: 0.1, y: 0.12, width: 0.8, height: 0.76 },
      tiltXDeg: 14,
      tiltYDeg: -12,
    });
    const bounds = segmentBoundsFromAmountCenter(2.5, { x: 0.75, y: 0.25 });
    const centeredCrop = zoomCropFromBounds(
      segmentBoundsFromAmountCenter(2.0, { x: 0.5, y: 0.5 })
    );
    expect(centeredCrop.u0).toBeCloseTo(0.25, 5);
    expect(centeredCrop.v0).toBeCloseTo(0.25, 5);
    expect(centeredCrop.u1).toBeCloseTo(0.75, 5);
    expect(centeredCrop.v1).toBeCloseTo(0.75, 5);

    const [sx, sy] = sourceUvToStagePoint(0.75, 0.25, quad, bounds);
    const [uBack, vBack] = stagePointToSourceUv(sx, sy, quad, bounds);
    expect(uBack).toBeCloseTo(0.75, 3);
    expect(vBack).toBeCloseTo(0.25, 3);
  });
});
