/**
 * @file Step 4 Palette Extraction, Style Presets & Worker Thumbnail Suite (`step4PaletteAndWorker.test.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Verifies color-intelligence, curated asset packaging, and background worker plumbing:
 *   1. Histogram bucketing, OKLab K-Means quantization, dominant/vibrant/edge extraction,
 *      downsampling bounds, OKLab edge-contrast guarding (`MIN_EDGE_CONTRAST`), and
 *      adaptive Auto-Beautify look ranking.
 *   2. Matched OKLCH background suggestions and deterministic `kind: "auto"` fill resolution.
 *   3. Verification that all 19 optical shadow WebP overlays exist under `public/overlay-shadow/`,
 *      all `STYLE_PRESETS` merge cleanly with `applyStylePatch`, deterministic `shuffleScene`,
 *      ghost placeholder SVG generation, `sceneAssetIds` dependency tracking, and headless
 *      `ThumbService` fallback behavior when Web Workers are unavailable.
 */
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { MapAssetResolver, sceneAssetIds } from "../engine/assets/types";
import { colorToOklch } from "../engine/math/color";
import {
  MIN_EDGE_CONTRAST,
  fillDominantColor,
  generateBeautifyLooks,
  guardContrast,
  paletteIsLively,
  shuffleScene,
} from "../engine/palette/beautify";
import { downsample, edgeColor, extractPalette } from "../engine/palette/extract";
import { histogramBins, quantize } from "../engine/palette/quantize";
import { NEUTRAL_PALETTE, resolveAutoFill, suggestBackgrounds, suggestMixed } from "../engine/palette/suggest";
import { ALL_BACKGROUNDS } from "../engine/presets/backgrounds";
import { OVERLAY_SHADOW_PRESETS, getOverlayPreset, resolveOverlayAssetUrl } from "../engine/presets/overlays";
import { DEFAULT_STYLE_ID, STYLE_FAMILIES, STYLE_PRESETS, getStylePreset } from "../engine/presets/styles";
import { RenderCache } from "../engine/render/cache";
import type { CanvasLike, ImageLike, RenderEnvironment } from "../engine/render/env";
import { renderScene } from "../engine/render/render";
import { createScene } from "../engine/scene/defaults";
import { applyStylePatch } from "../engine/scene/patch";
import { GHOST_ID, buildGhostSvg } from "../lib/ghost";
import { ThumbService, thumbScale } from "../lib/thumbs/service";

/** Builds a deterministic `w × h` RGBA pixel buffer using a per-pixel painter callback. */
function makeSyntheticImage(
  w: number,
  h: number,
  paint: (x: number, y: number) => [number, number, number, number],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const [r, g, b, a] = paint(x, y);
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = a;
    }
  }
  return out;
}

/** Minimal headless `RenderEnvironment` stub for exercising `renderScene` under Vitest. */
function createMockEnv(): RenderEnvironment {
  return {
    createCanvas(width, height) {
      const w = Math.max(1, Math.ceil(width));
      const h = Math.max(1, Math.ceil(height));
      const data = new Uint8ClampedArray(w * h * 4);
      const noop = () => undefined;
      const ctx = {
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
        rect: noop,
        clip: noop,
        fill: noop,
        stroke: noop,
        fillRect: noop,
        clearRect: noop,
        drawImage: noop,
        fillText: noop,
        measureText: (t: string) => ({ width: t.length * 7 }),
        createLinearGradient: () => ({ addColorStop: noop }),
        createRadialGradient: () => ({ addColorStop: noop }),
        createPattern: () => ({}),
        getImageData: () => ({ data, width: w, height: h }),
        putImageData: noop,
      };
      return { width: w, height: h, getContext: () => ctx } as unknown as CanvasLike;
    },
    createImageData(data, width, height) {
      return { data, width, height } as ImageData;
    },
  };
}

/** OKLab K-Means quantization, edge-contrast guarding, and Auto-Beautify look generation. */
describe("Step 4 Palette — OKLab K-Means Quantization & Auto-Beautify", () => {
  it("buckets pixels deterministically and extracts dominant, vibrant, and edge colors", () => {
    // 64x64 image with dark slate border + coral accent center badge
    const buf = makeSyntheticImage(64, 64, (x, y) => {
      if (x >= 20 && x <= 44 && y >= 20 && y <= 44) return [255, 79, 123, 255];
      return [24, 24, 30, 255];
    });

    const bins = histogramBins(buf);
    expect(bins.length).toBe(2);
    const clusters = quantize(buf, { k: 6 });
    expect(clusters.length).toBe(2);

    const pal = extractPalette({ data: buf, width: 64, height: 64 });
    expect(pal.achromatic).toBe(false);
    expect(pal.dominant).toBe("#18181e");
    expect(colorToOklch(pal.vibrant).C).toBeGreaterThan(0.15);
    expect(pal.edge).toBe("#18181e");
    expect(edgeColor({ data: buf, width: 64, height: 64 })).toBe("#18181e");
    expect(paletteIsLively(pal)).toBe(true);

    // Downsample caps large buffers cleanly
    const shrunk = downsample({ data: new Uint8ClampedArray(300 * 200 * 4), width: 300, height: 200 }, 64);
    expect(Math.max(shrunk.width, shrunk.height)).toBe(64);
  });

  it("enforces OKLab MIN_EDGE_CONTRAST in guardContrast and ranks dark vs light looks appropriately", () => {
    // Same-lightness white edge (L = 0.99) vs white-ish pastel stop (L = 0.95)
    const guarded = guardContrast(
      {
        angle: 135,
        stops: [
          { L: 0.95, C: 0.04, h: 35 },
          { L: 0.93, C: 0.04, h: 45 },
        ],
      },
      0.99,
    );
    const avgL = guarded.stops.reduce((s, st) => s + st.L, 0) / guarded.stops.length;
    expect(Math.abs(avgL - 0.99)).toBeGreaterThanOrEqual(MIN_EDGE_CONTRAST - 0.01);

    const darkLooks = generateBeautifyLooks({
      ...NEUTRAL_PALETTE,
      dominant: "#141418",
      edge: "#141418",
      vibrant: "#6e56cf",
      achromatic: false,
    });
    expect(darkLooks).toHaveLength(6);
    expect(darkLooks[0]!.id).toBe("vivid");
    expect(darkLooks[1]!.id).toBe("pastel");

    const lightLooks = generateBeautifyLooks({
      ...NEUTRAL_PALETTE,
      dominant: "#ffffff",
      edge: "#ffffff",
      vibrant: "#ff4f7b",
      achromatic: false,
    });
    expect(lightLooks[0]!.id).toBe("vivid");
    expect(lightLooks[1]!.id).toBe("curated");
  });

  it("suggests matched OKLCH backgrounds and resolves auto fills deterministically", () => {
    const pal = {
      ...NEUTRAL_PALETTE,
      vibrant: "#ff4f7b",
      achromatic: false,
      swatches: [
        { hex: "#ff4f7b", weight: 0.4 },
        { hex: "#2d6cdf", weight: 0.35 },
      ],
    };
    expect(suggestBackgrounds(pal, "mesh")).toHaveLength(6);
    expect(suggestMixed(pal)).toHaveLength(6);

    const resolved = resolveAutoFill({ kind: "auto", style: "linear", variant: 0 }, pal);
    expect(resolved.kind).toBe("linear");
    expect(fillDominantColor({ kind: "auto", style: "solid", variant: 0 }, pal)).toMatch(/^#/);
  });
});

/** Optical shadow asset packaging, style preset patches, smart shuffle, and ThumbService. */
describe("Step 4 Overlays, Presets, Shuffle & Worker Pipeline", () => {
  it("bundles all 19 optical shadow WebP overlays on disk and resolves asset URLs cleanly", () => {
    expect(OVERLAY_SHADOW_PRESETS).toHaveLength(19);
    const pubDir = join(process.cwd(), "public", "overlay-shadow");
    for (const ov of OVERLAY_SHADOW_PRESETS) {
      expect(existsSync(join(pubDir, `${ov.id}.webp`))).toBe(true);
      expect(resolveOverlayAssetUrl(ov.assetId)).toBe(ov.src);
      expect(getOverlayPreset(ov.id)?.label).toBe(ov.label);
    }
  });

  it("validates every Style Preset patch against STYLE_BASE cleanly", () => {
    expect(STYLE_FAMILIES.length).toBeGreaterThanOrEqual(8);
    expect(STYLE_PRESETS.length).toBeGreaterThanOrEqual(18);
    expect(getStylePreset(DEFAULT_STYLE_ID)?.id).toBe(DEFAULT_STYLE_ID);

    const baseScene = createScene({ content: { kind: "image", assetId: "user-shot" } });
    for (const preset of STYLE_PRESETS) {
      const merged = applyStylePatch(baseScene, preset.patch, preset.id);
      expect(merged.content.kind).toBe("image");
      expect(merged.meta.stylePresetId).toBe(preset.id);
    }
  });

  it("runs deterministic smart shuffle, ghost SVG, thumbScale, sceneAssetIds, and auto/overlay rendering", () => {
    const s1 = shuffleScene(createScene(), {
      seed: 42,
      size: { width: 1440, height: 900 },
      palette: NEUTRAL_PALETTE,
      curatedFills: ALL_BACKGROUNDS,
      presets: STYLE_PRESETS,
    });
    const s2 = shuffleScene(createScene(), {
      seed: 42,
      size: { width: 1440, height: 900 },
      palette: NEUTRAL_PALETTE,
      curatedFills: ALL_BACKGROUNDS,
      presets: STYLE_PRESETS,
    });
    expect(s1.styleId).toBe(s2.styleId);
    expect(s1.scene.background.fill).toEqual(s2.scene.background.fill);

    expect(buildGhostSvg(false)).toContain("<svg");
    expect(GHOST_ID).toBe("ghost:screenshot");
    expect(thumbScale(1600, 160)).toBeLessThanOrEqual(0.125);

    const scene = createScene({
      content: { kind: "image", assetId: "shot" },
      background: {
        fill: { kind: "auto", style: "mesh", variant: 0 },
        grain: { amount: 0, size: 1, seed: 7 },
        overlay: { id: "023", opacity: 0.5, rotation: 15, flipX: true, flipY: false },
      },
      card: {
        ...createScene().card,
        frame: { id: "hw:iphone-17-pro-front", theme: "dark" },
      },
    });
    expect(sceneAssetIds(scene)).toEqual([
      "shot",
      "overlay:023",
      "hw-body:iphone-17-pro-front",
      "hw-mask:iphone-17-pro-front",
    ]);

    const mockImg = { width: 800, height: 600 } as unknown as ImageLike;
    const assets = new MapAssetResolver([
      { id: "shot", width: 800, height: 600, images: [{ image: mockImg, width: 800, height: 600 }] },
      { id: "overlay:023", width: 1920, height: 1080, images: [{ image: mockImg, width: 1920, height: 1080 }] },
    ]);
    const env = createMockEnv();
    const out = env.createCanvas(400, 300);
    expect(() => renderScene(out.getContext("2d")!, scene, assets, { env, cache: new RenderCache(), scale: 0.25 })).not.toThrow();

    const thumbSvc = new ThumbService(assets);
    expect(thumbSvc.usesWorker).toBe(false);
    thumbSvc.dispose();
  });
});
