/**
 * @module tests/cameraCutoutStep6
 * Unit tests for webcam segmentation mask refinement, color-guided CPU matting, foreground
 * edge unmixing, and WGSL guided-filter / mask-composite shader structure checks.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyColorGuidedFilter,
  computeGuidedWorkingDimensions,
  unmixForegroundEdgeColor,
  UNMIX_MAX_SHIFT,
} from "../camera-ai/guidedMatteCpu";
import { MaskRefiner, smoothMaskValue } from "../camera-ai/maskRefinement";
import { WebcamCutoutProcessor } from "../camera-ai/webcamEffectProcessor";
import { validateWgslShaderStructure } from "../compositor/webgpu/WebGpuCompositor";
import guidedFilterWgsl from "../compositor/webgpu/shaders/guidedFilter.wgsl?raw";
import maskCompositeWgsl from "../compositor/webgpu/shaders/maskComposite.wgsl?raw";
import { CanvasAppearanceSchema } from "../schema/project";

describe("Step 6: AI Webcam Cutout, Union-Find Refinement, Guided Filter & Bokeh", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("prunes isolated speckle islands while preserving primary silhouette and detached hands", () => {
    const w = 32;
    const h = 32;
    const refiner = new MaskRefiner(w, h);
    const mask = new Float32Array(w * h);

    // Primary presenter torso block (10x20 pixels >= 0.95)
    for (let y = 10; y < 30; y++) {
      for (let x = 8; x < 18; x++) {
        mask[y * w + x] = 0.96;
      }
    }
    // Detached high-confidence hand (4x3 = 12 samples >= 0.9 -> >= 8 threshold so kept!)
    for (let y = 14; y < 17; y++) {
      for (let x = 22; x < 26; x++) {
        mask[y * w + x] = 0.95;
      }
    }
    // Weak noisy wall speckle away from subject (single medium confidence blob)
    mask[3 * w + 3] = 0.55;
    mask[3 * w + 4] = 0.52;

    refiner.removeWeakRegions(mask);

    expect(mask[15 * w + 12]).toBeGreaterThan(0.9);
    expect(mask[15 * w + 24]).toBeGreaterThan(0.9);
    expect(mask[3 * w + 3]).toBe(0);
    expect(mask[3 * w + 4]).toBe(0);
  });

  it("fills small interior glasses-glare holes without filling background touching frame edges", () => {
    const w = 24;
    const h = 24;
    const refiner = new MaskRefiner(w, h);
    const mask = new Float32Array(w * h);

    // Presenter block touching bottom edge
    for (let y = 4; y < 24; y++) {
      for (let x = 4; x < 20; x++) {
        mask[y * w + x] = 0.95;
      }
    }
    // Interior small hole (3x3 = 9 samples <= maxArea 16) -> should fill to 1.0
    for (let y = 10; y < 13; y++) {
      for (let x = 10; x < 13; x++) {
        mask[y * w + x] = 0.1;
      }
    }

    refiner.fillHoles(mask, 16);

    expect(mask[11 * w + 11]).toBe(1.0); // interior hole healed
    expect(mask[1 * w + 1]).toBe(0); // outer border background untouched
  });

  it("damps stationary neural flicker (0.18 EMA) yet reacts instantaneously to rapid motion (0.90)", () => {
    expect(smoothMaskValue(0.8, 0.2, 0.0)).toBeCloseTo(0.692, 3);
    expect(smoothMaskValue(0.0, 1.0, 0.25)).toBeGreaterThanOrEqual(0.89);
    expect(smoothMaskValue(1.0, 0.0, 0.25)).toBeLessThanOrEqual(0.11);

    const refiner = new MaskRefiner(8, 8);
    const prevMask = new Float32Array(64).fill(0);
    const nextMask = new Float32Array(64).fill(1);
    const frameA = new Uint8Array(64 * 4).fill(10);
    const frameB = new Uint8Array(64 * 4).fill(240);

    // Seed previous frame then supply large motion delta -> temporal EMA opens up cleanly
    refiner.refine(new Float32Array(prevMask), prevMask, frameA, false, 0);
    refiner.refine(nextMask, prevMask, frameB, true, 0);
    expect(nextMask[3 * 8 + 3]).toBeGreaterThan(0.85);
  });

  it("refines coarse mask boundaries via 3x3 color-guided filter and clamps edge color unmixing to +-0.25", () => {
    expect(computeGuidedWorkingDimensions(1920, 1080)).toEqual({ width: 480, height: 270 });

    const w = 16;
    const h = 16;
    const rgba = new Uint8Array(w * h * 4);
    const coarse = new Float32Array(w * h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const isSubject = x >= 8;
        const off = (y * w + x) * 4;
        rgba[off] = isSubject ? 220 : 20;
        rgba[off + 1] = isSubject ? 200 : 25;
        rgba[off + 2] = isSubject ? 190 : 30;
        rgba[off + 3] = 255;
        // Intentionally blurred/offset coarse boundary across center
        coarse[y * w + x] = x >= 6 && x < 10 ? 0.5 : isSubject ? 0.95 : 0.05;
      }
    }

    const guided = applyColorGuidedFilter(rgba, coarse, w, h, 2, 0.0001, 0.4);
    // Sharp color edge at x=8 pulls x=7 cleanly toward background and x=9 toward foreground
    expect(guided[8 * w + 9]!).toBeGreaterThan(guided[8 * w + 7]! + 0.35);

    const fg: [number, number, number] = [0.6, 0.6, 0.6];
    const brightWallBg: [number, number, number] = [0.0, 1.0, 0.0];
    const unmixed = unmixForegroundEdgeColor(fg, brightWallBg, 0.4);
    for (let c = 0; c < 3; c++) {
      expect(Math.abs(unmixed[c]! - fg[c]!)).toBeLessThanOrEqual(UNMIX_MAX_SHIFT + 1e-6);
    }
  });

  it("guarantees zero Worker spawning or processing overhead when segmentation mode is OFF", () => {
    const workerSpy = vi.fn();
    vi.stubGlobal("Worker", workerSpy);

    const processor = new WebcamCutoutProcessor();
    const appearance = CanvasAppearanceSchema.parse({ webcamCutoutMode: "off" });

    const out = processor.processFrame({} as CanvasImageSource, 1280, 720, appearance, 100);
    expect(out).toBeNull();
    expect(workerSpy).not.toHaveBeenCalled();
    expect(processor.getStatus().active).toBe(false);
    processor.dispose();
  });

  it("validates guidedFilter.wgsl and maskComposite.wgsl shader structure & entrypoints", () => {
    const gf = validateWgslShaderStructure(guidedFilterWgsl);
    expect(gf.valid).toBe(true);
    expect(gf.entryPoints).toEqual(
      expect.arrayContaining([
        "vs_main",
        "fs_guide",
        "fs_coefficients",
        "fs_smooth_horizontal",
        "fs_smooth_vertical",
      ])
    );

    const mc = validateWgslShaderStructure(maskCompositeWgsl);
    expect(mc.valid).toBe(true);
    expect(mc.entryPoints).toEqual(
      expect.arrayContaining(["vs_main", "fs_background", "fs_main", "fs_cutout"])
    );
  });
});
