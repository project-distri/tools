/**
 * @file Step 2 Rendering Engine Math & Layout Suite (`step2Engine.test.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Tests the pure headless math, color, raster filtering, layout, and cache subsystems:
 *   1. 3D tilt homographies (`tiltHomography`, `invert`, `rectToQuad`, `perspectiveMagnification`),
 *      Figma squircle paths (`roundedRectPath`, `flattenPath`), and tilted path projection.
 *   2. Perceptual OKLab/OKLCH gamut clamping (`oklchToHex`), contrast luminance checks (`isDark`),
 *      CSS color parsing/mixing, deterministic Gaussian blur, and mosaic pixelation.
 *   3. Canvas composition geometry (`computeLayout`, 9-point anchor bleed, `contentToCanvas` /
 *      `canvasToContent` UV round-trips, tall-capture auto-capping), OKLab mesh fields,
 *      seeded film grain tiles, multi-layer shadows, backdrop URL resolvers, and LRU cache trimming.
 */
import { describe, expect, it } from "vitest";
import { EMPTY_ASSETS, MapAssetResolver } from "../engine/assets/types";
import {
  canvasToContent,
  computeLayout,
  contentToCanvas,
  effectiveCrop,
  outputSize,
  shadowDrop,
  tallCap,
} from "../engine/layout/layout";
import { gaussianBlurRGBA, pixelateRGBA } from "../engine/math/blur";
import { isDark, mixColors, oklchToHex, parseColor, toCss } from "../engine/math/color";
import {
  applyMat3,
  invert,
  isAffine,
  isFlatTilt,
  perspectiveMagnification,
  rectToQuad,
  tiltHomography,
} from "../engine/math/matrix";
import { flattenPath, projectPath, roundedRectPath } from "../engine/math/path";
import { ALL_BACKGROUNDS, resolveBuiltinBackgroundUrl } from "../engine/presets/backgrounds";
import { SHADOW_PRESETS, resolveShadowLayers } from "../engine/presets/shadows";
import { RenderCache } from "../engine/render/cache";
import { computeMeshField, grainTile } from "../engine/render/background";
import { createScene } from "../engine/scene/defaults";

/** 3×3 projective homography inversion, quad mapping, and squircle path projection. */
describe("Step 2 Engine — 3D Homography, Squircles & Path Projection", () => {
  it("inverts perspective tilt homographies and round-trips coordinates cleanly", () => {
    const t = { rotateX: 12, rotateY: -18, rotateZ: 6, perspective: 3 };
    expect(isFlatTilt(t)).toBe(false);

    const H = tiltHomography(1000, 625, t);
    expect(isAffine(H)).toBe(false);

    const inv = invert(H)!;
    expect(inv).not.toBeNull();

    const p = { x: 240, y: 180 };
    const mapped = applyMat3(H, p);
    const back = applyMat3(inv, mapped);
    expect(back.x).toBeCloseTo(p.x, 4);
    expect(back.y).toBeCloseTo(p.y, 4);
  });

  it("constructs rectToQuad homography and bounds magnification safely", () => {
    const q = [
      { x: 10, y: 20 },
      { x: 210, y: 10 },
      { x: 220, y: 140 },
      { x: 5, y: 130 },
    ] as const;
    const M = rectToQuad({ x: 0, y: 0, width: 200, height: 120 }, q);
    const tl = applyMat3(M, { x: 0, y: 0 });
    const br = applyMat3(M, { x: 200, y: 120 });
    expect(tl.x).toBeCloseTo(10, 4);
    expect(tl.y).toBeCloseTo(20, 4);
    expect(br.x).toBeCloseTo(220, 4);
    expect(br.y).toBeCloseTo(140, 4);
    expect(perspectiveMagnification(M, 200, 120)).toBeGreaterThanOrEqual(1);
  });

  it("builds Figma squircle paths and projects them through tilted homography", () => {
    const squircle = roundedRectPath({ x: 0, y: 0, width: 1000, height: 600 }, 24, 0.6);
    const polys = flattenPath(squircle, 8);
    expect(polys).toHaveLength(1);
    expect(polys[0]!.length).toBeGreaterThan(20);

    const H = tiltHomography(1000, 600, { rotateX: 15, rotateY: 20, rotateZ: 0, perspective: 2.5 });
    const projected = projectPath(squircle, H, 8);
    expect(projected[0]?.op).toBe("M");
    expect(projected[projected.length - 1]?.op).toBe("Z");
  });
});

/** Perceptual OKLab color conversions and RGBA blur/mosaic kernel accuracy. */
describe("Step 2 Engine — Perceptual OKLab Color, Blur & Mosaic Filters", () => {
  it("clamps out-of-gamut OKLCH chromas safely into sRGB hex and mixes perceptually", () => {
    const hex = oklchToHex({ L: 0.72, C: 0.45, h: 350 });
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(isDark("#1a1411")).toBe(true);
    expect(isDark("#fffcf7")).toBe(false);

    const mid = mixColors("#000000", "#ffffff", 0.5);
    expect(toCss(mid)).toContain("rgba(");
    expect(parseColor("rgba(10, 20, 30, 0.5)")).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
  });

  it("runs deterministic Gaussian blur and pixel mosaic without NaN or bleed", () => {
    const w = 16;
    const h = 16;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        data[i] = x < 8 ? 255 : 0;
        data[i + 1] = 80;
        data[i + 2] = y < 8 ? 200 : 20;
        data[i + 3] = 255;
      }
    }
    const copy = new Uint8ClampedArray(data);
    gaussianBlurRGBA(copy, w, h, 2.0);
    // Center seam should smooth between 255 and 0
    const seamLeft = copy[(8 * w + 7) * 4]!;
    const seamRight = copy[(8 * w + 8) * 4]!;
    expect(seamLeft).toBeGreaterThan(seamRight);
    expect(seamLeft).toBeLessThan(255);
    expect(seamRight).toBeGreaterThan(0);

    pixelateRGBA(data, w, h, 8);
    // All pixels inside top-left 8x8 quadrant should share uniform values
    expect(data[0]).toBe(data[(3 * w + 4) * 4]);
  });
});

/** Full layout geometry, OKLab mesh synthesis, shadow drops, and LRU RenderCache eviction. */
describe("Step 2 Engine — Layout Composition, Shadows, Meshes & Backgrounds", () => {
  it("computes layout, 9-pt anchor bleed, tall-capture auto-cap, and 1:1 coordinate transforms", () => {
    const baseScene = createScene({
      canvas: { size: { kind: "fixed", width: 1600, height: 900 }, padding: 80, anchor: "right", bleed: 0.3, fit: "fill" },
      card: {
        ...createScene().card,
        tilt: { rotateX: 8, rotateY: -12, rotateZ: 0, perspective: 3 },
      },
    });
    const layout = computeLayout(baseScene, { width: 1440, height: 900 });
    expect(outputSize(layout, 2)).toEqual({ width: 3200, height: 1800 });
    expect(layout.perspective).toBe(true);
    expect(layout.cardQuad).toHaveLength(4);

    // Content UV round-trip through inverse homography
    const pt = contentToCanvas(layout, 0.5, 0.5);
    const uv = canvasToContent(layout, pt.x, pt.y)!;
    expect(uv.x).toBeCloseTo(0.5, 3);
    expect(uv.y).toBeCloseTo(0.5, 3);

    // Tall full-page capture auto-cap + edge fade
    const cropped = effectiveCrop({ kind: "image", assetId: "a", tall: "auto" }, { width: 1200, height: 6000 }, "none");
    expect(cropped.capped).toBe(true);
    expect(tallCap("phone", 1179)).toBeCloseTo(19.5 / 9, 4);
  });

  it("computes OKLab mesh fields, seeded grain, multi-layer shadows, and LRU cache trims", () => {
    const field = computeMeshField("#1a1411", [{ x: 0.5, y: 0.5, color: "#ff4f7b", radius: 0.5 }], 32, 32, 1);
    expect(field).toHaveLength(32 * 32 * 4);
    expect(grainTile(7, 0.25, 1, 64)).toHaveLength(64 * 64 * 4);

    expect(SHADOW_PRESETS.length).toBeGreaterThanOrEqual(10);
    const scene = createScene();
    expect(shadowDrop(scene)).toBeGreaterThan(0);
    expect(resolveShadowLayers({ preset: "dramatic", strength: 1, color: "#000000" })).toHaveLength(3);

    expect(ALL_BACKGROUNDS.length).toBeGreaterThan(60);
    expect(resolveBuiltinBackgroundUrl("builtin:strawberry-satin")).toBe("./backgrounds/strawberry-satin.webp");
    expect(resolveBuiltinBackgroundUrl("meshimg:Astra")).toBe("./mesh/Astra.webp");

    const cache = new RenderCache(200);
    cache.get("a", () => ({ value: "va", bytes: 150 }));
    cache.get("b", () => ({ value: "vb", bytes: 150 }));
    cache.trim();
    expect(cache.size).toBe(1);
    expect(new MapAssetResolver().get("missing")).toBeUndefined();
    expect(EMPTY_ASSETS.get("missing")).toBeUndefined();
  });
});
