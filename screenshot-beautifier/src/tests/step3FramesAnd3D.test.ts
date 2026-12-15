/**
 * @file Step 3 Vector Frames, Photo Hardware Mockups & Edge Tone Suite (`step3FramesAnd3D.test.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Validates the complete device framing and 3D presentation pipeline:
 *   1. Vector frame registry (`macos`, `browser`, `phone`, `tablet`, `laptop`, `canvas`),
 *      chrome proportions, full-bleed vs letterboxed phone/tablet orientation behavior,
 *      laptop lid+deck outlines, and Figma-style design canvas annotations.
 *   2. Bundled photorealistic hardware mockups (`public/device-mockups/*.png` + screen masks),
 *      normalized aspect/screen metrics, and hardware layout construction.
 *   3. OKLab edge/top-band lightness analysis (`topBandLightness`, `sampleEdgeColor`),
 *      end-to-end `drawCard` and `renderScene` execution across all vector and hardware
 *      frames, and geometry validity across all 3D `TRANSFORM_PRESETS`.
 */
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  DARK_TOP_THRESHOLD,
  sampleEdgeColor,
  themeForLightness,
  topBandLightness,
} from "../engine/analysis/tone";
import { EMPTY_ASSETS, MapAssetResolver } from "../engine/assets/types";
import {
  HARDWARE_MOCKUPS,
  hardwareMetrics,
  isHardwareFrameId,
  resolveHardwareAssetUrl,
  resolveHardwareFrame,
} from "../engine/frames/hardware";
import { deviceScreen } from "../engine/frames/kinds";
import { listFrames, resolveFrame } from "../engine/frames/registry";
import { PHONE, TABLET } from "../engine/frames/specs";
import { computeCardGeometry, computeLayout } from "../engine/layout/layout";
import { RenderCache } from "../engine/render/cache";
import { drawCard } from "../engine/render/card";
import type { CanvasLike, ImageLike, RenderEnvironment } from "../engine/render/env";
import { renderScene } from "../engine/render/render";
import { createScene } from "../engine/scene/defaults";
import { TRANSFORM_PRESETS } from "../components/ui/TransformsGallery";

/**
 * Creates a lightweight headless `RenderEnvironment` stub backed by a synthetic solid
 * RGBA buffer for `getImageData` so edge-tone sampling and full scene rendering run in Node.
 */
function createMockEnv(pixelRgba: [number, number, number, number] = [24, 24, 28, 255]): RenderEnvironment {
  return {
    createCanvas(width, height) {
      const w = Math.max(1, Math.ceil(width));
      const h = Math.max(1, Math.ceil(height));
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = pixelRgba[0];
        data[i + 1] = pixelRgba[1];
        data[i + 2] = pixelRgba[2];
        data[i + 3] = pixelRgba[3];
      }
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
      return {
        width: w,
        height: h,
        getContext: () => ctx,
      } as unknown as CanvasLike;
    },
    createImageData(data, width, height) {
      return { data, width, height } as ImageData;
    },
  };
}

/** Vector frame registry, window chrome sizing, and device orientation geometry checks. */
describe("Step 3 Frames — Vector Frame System", () => {
  it("registers all 6 built-in vector frame specs and resolves none to null", () => {
    expect(resolveFrame("none")).toBeNull();
    const list = listFrames().map((f) => f.id);
    expect(list).toEqual(["macos", "browser", "phone", "tablet", "laptop", "canvas"]);
  });

  it("computes window & browser chrome proportions cleanly", () => {
    const mac = resolveFrame("macos")!;
    const br = resolveFrame("browser")!;
    expect(mac.kind.supportsInset).toBe(true);
    expect(br.kind.supportsInset).toBe(true);

    const macGeo = mac.kind.layout(mac.spec, {
      plate: { width: 1000, height: 625 },
      content: { width: 1000, height: 625 },
      radius: 16,
      smoothing: 0.6,
    });
    expect(macGeo.size.height).toBeCloseTo(645, 4);
    expect(macGeo.screenRadii).toEqual([0, 0, 16, 16]);

    const brGeo = br.kind.layout(br.spec, {
      plate: { width: 1000, height: 625 },
      content: { width: 1000, height: 625 },
      radius: 16,
      smoothing: 0.6,
    });
    expect(brGeo.size.height).toBeCloseTo(657, 4);
  });

  it("handles full-bleed portrait phones, camera-safe letterboxing, and rotated tablet buttons", () => {
    // 1179x2556 iPhone 15 Pro portrait screenshot -> aspect 2.167 within fullBleed [1.8, 2.5]
    const fullPortrait = deviceScreen(PHONE, { width: 461, height: 1000 });
    expect(fullPortrait.orientation).toBe("portrait");
    expect(fullPortrait.content).toEqual({ x: 0, y: 0, width: 461, height: 1000 });

    // Wide desktop 16:10 screenshot placed inside Phone -> rotated landscape & letterboxed cleanly
    const wideInPhone = deviceScreen(PHONE, { width: 1000, height: 625 });
    expect(wideInPhone.orientation).toBe("landscape");
    expect(wideInPhone.screen.width).toBeGreaterThan(1000);
    expect(wideInPhone.content.x).toBeGreaterThan(0);

    // Override landscape screenshot back to upright portrait -> portrait letterbox
    const forcedPortrait = deviceScreen(PHONE, { width: 1000, height: 625 }, "portrait");
    expect(forcedPortrait.orientation).toBe("portrait");
    expect(forcedPortrait.screen.height).toBeGreaterThan(forcedPortrait.screen.width);

    // Tablet geometry disables inset and uses orientation cleanly
    const scene = createScene({
      card: { ...createScene().card, frame: { id: "tablet", theme: "dark", orientation: "landscape" } },
    });
    const geom = computeCardGeometry(scene, { width: 1400, height: 1000 });
    expect(geom.inset).toBe(0);
    expect(geom.frame?.geometry.orientation).toBe("landscape");
    expect(TABLET.padAllSides).toBe(true);
  });

  it("lays out laptop lid+deck outlines and canvas Figma selection handles outside content", () => {
    // Square 1:1 shot inside laptop -> wider letterbox with `screenFill: "edge"` + deck outline[1]
    const laptopScene = createScene({
      card: { ...createScene().card, frame: { id: "laptop", theme: "light" } },
    });
    const laptopGeom = computeCardGeometry(laptopScene, { width: 1000, height: 1000 });
    expect(laptopGeom.outline).toHaveLength(2);
    expect(laptopGeom.frame?.geometry.screenFill).toBe("edge");
    expect(laptopGeom.frame?.geometry.screen.width).toBeGreaterThan(laptopGeom.content.width);

    // Design canvas keeps border/shadow outline strictly hugging screen while label/tag sit outside
    const canvasScene = createScene({
      card: { ...createScene().card, frame: { id: "canvas", theme: "light", sizeTag: true } },
    });
    const canvasGeom = computeCardGeometry(canvasScene, { width: 1200, height: 800 });
    expect(canvasGeom.size.height).toBeGreaterThan(canvasGeom.plate.height);
    expect(canvasGeom.outline[0]!.rect.width).toBeCloseTo(canvasGeom.plate.width, 4);
  });
});

/** Bundled hardware asset verification, OKLab edge analysis, and 3D preset layout checks. */
describe("Step 3 Mockups & Edge Tone Analysis — Photo PNG+Mask Hardware & Tilt Presets", () => {
  it("bundles all 6 hardware PNGs and screen-masks on disk and computes valid normalized metrics", () => {
    expect(HARDWARE_MOCKUPS).toHaveLength(6);
    const pubDir = join(process.cwd(), "public", "device-mockups");
    for (const hw of HARDWARE_MOCKUPS) {
      expect(isHardwareFrameId(hw.frameId)).toBe(true);
      expect(resolveHardwareFrame(hw.frameId)?.id).toBe(hw.id);
      expect(resolveHardwareAssetUrl(hw.bodyAssetId)).toBe(hw.bodySrc);
      expect(resolveHardwareAssetUrl(hw.maskAssetId)).toBe(hw.maskSrc);
      expect(existsSync(join(pubDir, `${hw.id}.png`))).toBe(true);
      expect(existsSync(join(pubDir, `${hw.id}-screen-mask.png`))).toBe(true);

      const m = hardwareMetrics(hw);
      expect(m.size.width / m.size.height).toBeCloseTo(hw.aspectRatio, 4);
      expect(m.screen.width).toBeGreaterThan(0);
      expect(m.screen.height).toBeGreaterThan(0);
    }

    const hwScene = createScene({
      card: { ...createScene().card, frame: { id: "hw:iphone-17-pro-front", theme: "dark" } },
    });
    const layout = computeLayout(hwScene, { width: 1200, height: 2400 });
    expect(layout.card.hardware?.spec.id).toBe("iphone-17-pro-front");
    expect(layout.card.inset).toBe(0);
    expect(layout.card.borderOutline).toBeNull();
  });

  it("evaluates OKLab topBandLightness, sampleEdgeColor, and renders every vector & hardware frame safely", () => {
    expect(DARK_TOP_THRESHOLD).toBe(0.6);
    expect(themeForLightness(null)).toBe("light");
    expect(themeForLightness(0.25)).toBe("dark");
    expect(themeForLightness(0.85)).toBe("light");

    const darkEnv = createMockEnv([18, 18, 22, 255]);
    const cache = new RenderCache();
    const mockImg = { width: 640, height: 480 } as unknown as ImageLike;
    const assets = new MapAssetResolver([
      { id: "shot", width: 640, height: 480, images: [{ image: mockImg, width: 640, height: 480 }] },
      {
        id: "hw-body:iphone-17-pro-front",
        width: 1165,
        height: 2400,
        images: [{ image: mockImg, width: 1165, height: 2400 }],
      },
      {
        id: "hw-mask:iphone-17-pro-front",
        width: 1077,
        height: 2327,
        images: [{ image: mockImg, width: 1077, height: 2327 }],
      },
    ]);

    const lightness = topBandLightness(darkEnv, cache, assets.get("shot")!, {
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    });
    expect(lightness).not.toBeNull();
    expect(themeForLightness(lightness)).toBe("dark");

    const edge = sampleEdgeColor(darkEnv, cache, assets.get("shot")!, {
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    });
    expect(edge).toMatch(/^#[0-9a-f]{6}$/);

    // Verify drawCard & full renderScene run cleanly across all vector & hardware frames without throw
    const frameIds = ["macos", "browser", "phone", "tablet", "laptop", "canvas", "hw:iphone-17-pro-front"];
    for (const fid of frameIds) {
      const scene = createScene({
        content: { kind: "image", assetId: "shot" },
        card: {
          ...createScene().card,
          frame: {
            id: fid,
            theme: "auto",
            title: "DistriDash Studio",
            url: "distridash.com",
            sizeTag: true,
          },
          inset: { width: 16, color: "auto" },
          border: { width: 4, color: "#ffffff44" },
          tilt: fid === "hw:iphone-17-pro-front" ? { rotateX: 8, rotateY: -12, rotateZ: 0, perspective: 2.5 } : createScene().card.tilt,
        },
      });
      const outCanvas = darkEnv.createCanvas(400, 300);
      const outCtx = outCanvas.getContext("2d")!;
      const layout = computeLayout(scene, { width: 640, height: 480 });
      expect(() =>
        drawCard(outCtx, scene, layout, { env: darkEnv, cache, assets, pixelRatio: 1 }),
      ).not.toThrow();
      expect(() =>
        renderScene(outCtx, scene, assets, { env: darkEnv, cache, scale: 0.5 }),
      ).not.toThrow();
    }

    // Check categorized 3D Transform Presets compute valid scene layouts cleanly
    expect(TRANSFORM_PRESETS.length).toBeGreaterThanOrEqual(20);
    for (const p of TRANSFORM_PRESETS) {
      const s = createScene({
        card: {
          ...createScene().card,
          tilt: p.tilt,
          transform: {
            scale: p.scale ?? 1,
            offsetX: p.offsetX ?? 0,
            offsetY: p.offsetY ?? 0,
          },
        },
      });
      const lay = computeLayout(s, { width: 1440, height: 900 });
      expect(lay.canvas.width).toBeGreaterThan(0);
      expect(lay.canvas.height).toBeGreaterThan(0);
      expect(EMPTY_ASSETS.get("missing")).toBeUndefined();
    }
  });
});
