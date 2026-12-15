/**
 * @file Step 7 App Store Sets, Batch Queue, Motion Engine & Project Serialization Suite (`step7AppStoreBatchMotionProject.test.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Validates the multi-output and persistence workflows introduced in Step 7:
 *   1. App Store Panoramic Sets: synchronized headline height reservation across slides,
 *      panoramic `background.span` slicing, device aspect cropping, opaque 24-bit RGB PNG
 *      encoding (`encodePngRgb`, colour type 2), and uncompressed ZIP archive packing (`zipFiles`).
 *   2. Batch Queue: shared style propagation (`"all"`), per-item style override isolation
 *      (`"item"`), override introspection (`overrideGroups`), reset/promotion, and deduplicated
 *      output filenames (`uniqueBatchFilenames`).
 *   3. Motion Timeline Engine: preset inventory, easing math, centisecond GIF delay sum exactness,
 *      seamless periodic loops (`sweep`), redaction non-fading guarantees during Draw-On reveals,
 *      render planning, and binary `"GIF89a"` output generation.
 *   4. `.studio.json` Project Serialization: base64 asset embedding, App Store sets, and Brand Kits
 *      round-tripped through `createProjectFile` / `serializeProject` / `parseProject`.
 *   5. Store mode switching across `appstore`, `batch`, `motion`, and `screenshot`.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { MapAssetResolver } from "../engine/assets/types";
import { cubicBezier, easeInOut, getEasing, window01 } from "../engine/animation/easing";
import { estimateAnimationBytes, planAnimation } from "../engine/animation/export";
import { encodeGifFrames } from "../engine/animation/gif";
import { getMotionPreset, listMotionPresets } from "../engine/animation/presets";
import {
  createAnimation,
  evaluateFrame,
  evaluateScene,
  frameCount,
  gifDelays,
  revealAnnotations,
} from "../engine/animation/timeline";
import { encodePngRgb, zipFiles } from "../engine/appstore/pack";
import {
  createAppStoreSet,
  createSetTemplate,
  deviceCrop,
  headlineLineCount,
  reservedTextHeight,
  setCanvasSize,
  slideScene,
} from "../engine/appstore/set";
import {
  addBatchItems,
  applyBatchSceneEdit,
  applyItemStyleToAll,
  createBatch,
  itemScene,
  resetItemOverrides,
  uniqueBatchFilenames,
} from "../engine/batch/batch";
import { overrideGroups } from "../engine/batch/style";
import {
  PROJECT_FORMAT,
  base64ToBytes,
  bytesToBase64,
  createProjectFile,
  parseProject,
  serializeProject,
} from "../engine/project/project";
import type { ImageLike } from "../engine/render/env";
import { createAnnotation, createScene } from "../engine/scene/defaults";
import { useStudioStore } from "../state/store";

/** Builds a synthetic portrait iPhone-sized asset record for App Store slide sizing checks. */
function makeDummyAsset(id: string, width = 1290, height = 2796) {
  const fakeImg = { width, height } as unknown as ImageLike;
  return {
    id,
    name: `${id}.png`,
    mime: "image/png",
    width,
    height,
    levels: [{ width, height, image: fakeImg }],
    palette: null,
    lightness: null,
    edgeColor: null,
  };
}

/** Suite covering App Store Sets, Batch Queue inheritance, Motion/GIF encoding, and Project JSON. */
describe("Step 7 — App Store Sets, Batch Queue, Motion Engine & .studio.json Projects", () => {
  beforeEach(() => {
    useStudioStore.getState().resetSceneToEmpty();
  });

  describe("App Store Panoramic Set & Opaque 24-bit RGB PNG Packer", () => {
    it("reserves synchronized text height and computes panoramic span slices across slides", () => {
      const set = createAppStoreSet(4);
      expect(set.slides.length).toBe(4);
      expect(setCanvasSize(set)).toEqual({ width: 1320, height: 2868 });

      const customSet = {
        ...set,
        slides: set.slides.map((s, idx) =>
          idx === 0
            ? { ...s, headline: "Longer multi-line headline that spans across the top" }
            : s,
        ),
      };
      expect(headlineLineCount(customSet, customSet.slides[0]!)).toBeGreaterThanOrEqual(2);
      expect(reservedTextHeight(customSet)).toBeGreaterThan(150);

      const assets = new MapAssetResolver([["shot1", makeDummyAsset("shot1", 1290, 2796)]]);
      const tpl = createSetTemplate();
      const s0 = slideScene(customSet, tpl, 0, assets);
      const s2 = slideScene(customSet, tpl, 2, assets);
      expect(s0.background.span).toEqual({ index: 0, count: 4 });
      expect(s2.background.span).toEqual({ index: 2, count: 4 });
      expect(s0.annotations.some((a) => a.id === "headline")).toBe(true);

      const crop = deviceCrop(customSet, { width: 1600, height: 1000 });
      expect(crop.width).toBeLessThan(0.5);
      expect(crop.height).toBe(1);
    });

    it("encodes valid 24-bit opaque RGB PNG (colour type 2) and valid ZIP archive", () => {
      const w = 4;
      const h = 3;
      const rgba = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        rgba[i * 4] = 255;
        rgba[i * 4 + 1] = 100;
        rgba[i * 4 + 2] = 150;
        rgba[i * 4 + 3] = 128; // Semi-transparent composited cleanly over white
      }
      const png = encodePngRgb(rgba, w, h);
      expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
      // IHDR starts at byte 8 (len 4 + "IHDR" 4 + width 4 + height 4 + bitDepth 1 + colorType 1)
      expect(png[25]).toBe(2); // Colour type 2 = Truecolour RGB, NO alpha channel

      const zip = zipFiles([{ name: "01-iphone.png", data: png }]);
      expect(zip[0]).toBe(0x50); // 'P'
      expect(zip[1]).toBe(0x4b); // 'K'
    });
  });

  describe("Batch Queue Inheritance & Overrides", () => {
    it("propagates shared style to all items while isolating per-item overrides", () => {
      const base = createScene();
      let batch = createBatch(base, [
        { id: "i1", name: "login.png", content: { kind: "image", assetId: "a1" }, annotations: [] },
        { id: "i2", name: "pricing.png", content: { kind: "image", assetId: "a2" }, annotations: [] },
      ]);
      batch = addBatchItems(batch, [{ assetId: "a3", name: "login.png" }]);
      expect(batch.items.length).toBe(3);

      // Edit padding across ALL items
      const s1Before = itemScene(batch, "i1");
      const s1Padding = { ...s1Before, canvas: { ...s1Before.canvas, padding: 120 } };
      batch = applyBatchSceneEdit(batch, s1Before, s1Padding, "all");
      expect(itemScene(batch, "i2").canvas.padding).toBe(120);

      // Override frame ONLY on item 1
      const s1Now = itemScene(batch, "i1");
      const s1CustomFrame = {
        ...s1Now,
        card: { ...s1Now.card, frame: { ...s1Now.card.frame, id: "browser" } },
      };
      batch = applyBatchSceneEdit(batch, s1Now, s1CustomFrame, "item");
      expect(itemScene(batch, "i1").card.frame.id).toBe("browser");
      expect(itemScene(batch, "i2").card.frame.id).toBe("none");
      expect(overrideGroups(batch.items[0]!.overrides)).toContain("frame");

      // Promote item 1 style to all or reset overrides cleanly
      const resetB = resetItemOverrides(batch, "i1", ["frame"]);
      expect(itemScene(resetB, "i1").card.frame.id).toBe("none");

      const promoted = applyItemStyleToAll(batch, "i1");
      expect(itemScene(promoted, "i2").card.frame.id).toBe("browser");
      expect(promoted.items[0]!.overrides).toBeUndefined();

      expect(uniqueBatchFilenames(batch.items, "png")).toEqual([
        "login.png",
        "pricing.png",
        "login-2.png",
      ]);
    });
  });

  describe("Motion Timeline Engine, Easing & GIF Encoder", () => {
    it("evaluates all built-in motion presets deterministically and generates valid GIF89a", () => {
      const presets = listMotionPresets();
      expect(presets.length).toBeGreaterThanOrEqual(9);
      expect(getEasing("smooth")(0)).toBe(0);
      expect(getEasing("smooth")(1)).toBe(1);
      expect(cubicBezier(0.22, 1, 0.36, 1)(0.5)).toBeGreaterThan(0.5);
      expect(easeInOut(0.5)).toBeCloseTo(0.5, 4);
      expect(window01(0.5, 0.2, 0.8)).toBeCloseTo(0.5, 5);

      const delays = gifDelays(90, 30);
      expect(delays.length).toBe(90);
      expect(delays.reduce((s, d) => s + d, 0)).toBe(300); // Exact 3.00s in centiseconds

      const base = createScene({
        annotations: [
          createAnnotation("text", "t1"),
          createAnnotation("redact", "r1"),
        ],
        animation: createAnimation("reveal"),
      });
      const assets = new MapAssetResolver();
      const poseMid = evaluateScene(base, 1.5, { assets });
      expect(poseMid.card.transform.scale).not.toBe(base.card.transform.scale);

      // Periodic "sweep" loops seamlessly cleanly
      const sweepScene = { ...base, animation: createAnimation("sweep") };
      const fStart = evaluateFrame(sweepScene, 0, { assets });
      const fEnd = evaluateFrame(sweepScene, frameCount(sweepScene.animation.duration, 30), {
        assets,
      });
      expect(fEnd.card.tilt.rotateY).toBeCloseTo(fStart.card.tilt.rotateY, 3);

      // Redactions are never faded out during Draw-On annotation reveals
      const revealedStart = revealAnnotations(base.annotations, 0);
      expect(revealedStart.find((a) => a.id === "t1")?.reveal).toBe(0);
      expect(revealedStart.find((a) => a.id === "r1")?.reveal).toBeUndefined();

      const plan = planAnimation(base, assets, { format: "gif", scale: 0.25 });
      expect(plan.frames).toBe(frameCount(3.5, 30));
      expect(estimateAnimationBytes(plan, "gif", "balanced")).toBeGreaterThan(1000);

      // Tiny 4x4 2-frame GIF output check ("GIF89a")
      const fA = new Uint8ClampedArray(4 * 4 * 4).fill(240);
      const fB = new Uint8ClampedArray(4 * 4 * 4).fill(30);
      const gifBytes = encodeGifFrames([fA, fB], 4, 4, [5, 5], 64, true);
      const header = String.fromCharCode(...gifBytes.slice(0, 6));
      expect(header).toBe("GIF89a");
    });
  });

  describe("Project Serialization (.studio.json) & Brand Kits", () => {
    it("round-trips scenes, embedded base64 assets, batches, appStore sets, and brand kits", async () => {
      const sampleBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
      expect(base64ToBytes(bytesToBase64(sampleBytes))).toEqual(sampleBytes);

      const scene = createScene({ content: { kind: "image", assetId: "img_demo_1" } });
      const blob = new Blob([sampleBytes], { type: "image/png" });
      const projectFile = await createProjectFile(
        scene,
        [{ id: "img_demo_1", name: "hero.png", blob, width: 1200, height: 800 }],
        {
          appStore: createAppStoreSet(3),
          brandKits: [
            {
              id: "kit1",
              name: "DistriDash Brand",
              patch: { canvas: { padding: 96 } },
              createdAt: "2026-12-16T00:00:00.000Z",
            },
          ],
        },
      );
      expect(projectFile.format).toBe(PROJECT_FORMAT);
      expect(projectFile.assets["img_demo_1"]?.width).toBe(1200);

      const loaded = await parseProject(serializeProject(projectFile));
      expect(loaded.issues).toEqual([]);
      expect(loaded.assets.length).toBe(1);
      expect(loaded.assets[0]!.id).toBe("img_demo_1");
      expect(loaded.appStore?.slides.length).toBe(3);
      expect(loaded.brandKits?.[0]?.name).toBe("DistriDash Brand");
    });
  });

  describe("Store Step 7 Modes", () => {
    it("transitions cleanly across appstore, batch, motion, and back to screenshot", () => {
      const st = useStudioStore.getState();
      st.updateScene((p) => ({ ...p, content: { kind: "image", assetId: "img_main" } }));

      st.setMode("appstore");
      expect(useStudioStore.getState().appStore.slides[0]!.assetId).toBe("img_main");

      st.setMode("batch");
      expect(useStudioStore.getState().batch.items.length).toBe(1);

      st.setMode("motion");
      expect(useStudioStore.getState().scene.animation?.preset).toBe("reveal");

      st.setMode("screenshot");
      expect(useStudioStore.getState().motionPlaying).toBe(false);
    });
  });
});
