/**
 * @file Step 8 Extra Editor Features Verification Suite (`step8ExtraFeatures.test.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Validates the five supplemental polish capabilities integrated across the studio:
 *   1. Multi-stop custom Gradient / Mesh editing & perceptual OKLCH hue shifting.
 *   2. Source resolution advice & pixel-sampling recommendations (`sourceAdvice` for `StageNotes`).
 *   3. App Store multi-slide continuous panoramic span geometry & orientation mismatch detection.
 *   4. Screen recording clip geometry, magic-byte container sniffing (`MP4`, `MOV`, `WebM`,
 *      excluding `HEIC`), trim clamping (`>= 0.2s`), audio copy/transcode planning, `still`
 *      motion duration binding, and immutable `withVideoFrame` substitution.
 *   5. Export watermark 4-corner positioning, custom label text, and opacity settings.
 */
import { describe, expect, it } from "vitest";
import { createAnimation, evaluateScene } from "../engine/animation/timeline";
import { listMotionPresets } from "../engine/animation/presets";
import { planAnimation } from "../engine/animation/export";
import { sourceAdvice } from "../engine/analysis/tone";
import { EMPTY_ASSETS, MapAssetResolver, withVideoFrame } from "../engine/assets/types";
import { looksLikeVideo, sniffVideoKind } from "../engine/input/input";
import { normalizeColor } from "../engine/math/color";
import {
  colorAt,
  fromGradientEdit,
  hueShiftFill,
  normalizeStops,
  shuffleMesh,
  toGradientEdit,
} from "../engine/presets/gradient";
import { createScene } from "../engine/scene/defaults";
import { createAppStoreSet, orientationMismatch, slideScene } from "../engine/appstore/set";
import { setIn } from "../engine/scene/patch";
import type { WatermarkPosition } from "../engine/scene/types";
import {
  STILL_MOTION_ID,
  audioPlan,
  clipLength,
  createClip,
  motionTimeInClip,
  sourceTime,
  trimClip,
} from "../engine/video/clip";

/** Color normalization, stop interpolation, gradient/mesh round-trips, and OKLCH hue shifting. */
describe("Feature 1: Custom Gradient Stop & OKLCH Editor", () => {
  it("normalizes short hex and CSS rgb strings cleanly", () => {
    expect(normalizeColor("#f0a")).toBe("#ff00aa");
    expect(normalizeColor("rgb(16, 32, 64)")).toBe("#102040");
  });

  it("round-trips linear, radial, conic, and mesh gradients seamlessly", () => {
    const base = fromGradientEdit({
      type: "conic",
      angle: 90,
      stops: [
        { offset: 0, color: "#ff5c8a" },
        { offset: 0.5, color: "#ffd166" },
        { offset: 1, color: "#6c5ce7" },
      ],
    });
    expect(base.kind).toBe("conic");
    if (base.kind === "conic") {
      // Closing stop prevents seam in conic wheel
      expect(base.stops[base.stops.length - 1]!.color).toBe("#ff5c8a");
    }

    const back = toGradientEdit(base);
    expect(back.type).toBe("conic");
    expect(back.angle).toBe(90);
    expect(back.stops).toHaveLength(3);

    const mesh = fromGradientEdit({
      type: "mesh",
      angle: 135,
      stops: normalizeStops([
        { offset: 0, color: "#111111" },
        { offset: 0.5, color: "#ff5c8a" },
        { offset: 1, color: "#6c5ce7" },
      ]),
    });
    expect(mesh.kind).toBe("mesh");
    if (mesh.kind === "mesh") {
      const shuffled = shuffleMesh(mesh, 42);
      expect(shuffled.points).toHaveLength(2);
      expect(shuffled.points[0]!.x).not.toBe(mesh.points[0]!.x);
    }
  });

  it("interpolates stops via colorAt and shifts fill hues via OKLCH", () => {
    const mid = colorAt(
      [
        { offset: 0, color: "#000000" },
        { offset: 1, color: "#ffffff" },
      ],
      0.5,
    );
    expect(mid).toMatch(/^#[0-9a-f]{6}$/);

    const shifted = hueShiftFill({ kind: "solid", color: "#ff5c8a" }, 120);
    expect(shifted.kind).toBe("solid");
    if (shifted.kind === "solid") {
      expect(shifted.color).not.toBe("#ff5c8a");
    }
  });
});

/** Small-capture upscaling factors and crisp pixel-art sampling recommendations. */
describe("Feature 2: Source Advice & Stage Notes Helpers", () => {
  it("flags small captures and recommends crisp pixel sampling for tiny icons", () => {
    expect(sourceAdvice({ width: 120, height: 120 })).toMatchObject({
      small: true,
      upscale: 8,
      crisp: true,
    });
    expect(sourceAdvice({ width: 800, height: 600 })).toMatchObject({
      small: true,
      upscale: 2,
      crisp: true,
    });
    expect(sourceAdvice({ width: 1920, height: 1080 })).toEqual({
      small: false,
      upscale: 1,
      crisp: false,
      message: null,
    });
  });
});

/** Portrait/landscape orientation mismatch checks and panoramic slide span allocation. */
describe("Feature 3: App Store Panoramic Board & Slide Orientation", () => {
  it("detects orientation mismatches and assigns continuous panoramic spans across slides", () => {
    const store = createAppStoreSet();
    expect(orientationMismatch(store, { width: 1290, height: 2796 })).toBe(false);
    expect(orientationMismatch(store, { width: 2796, height: 1290 })).toBe(true);
    expect(orientationMismatch({ landscape: true }, { width: 2796, height: 1290 })).toBe(false);

    const tpl = createScene();
    const s0 = slideScene(store, tpl, 0, EMPTY_ASSETS);
    const s1 = slideScene(store, tpl, 1, EMPTY_ASSETS);
    expect(s0.background.span).toEqual({ index: 0, count: store.slides.length });
    expect(s1.background.span).toEqual({ index: 1, count: store.slides.length });
  });
});

/** Video magic-byte sniffing, trim bounds clamping, audio copy/transcode plans, and still motion. */
describe("Feature 4: Screen Recording Clip Geometry, Sniffing & Motion Planning", () => {
  it("identifies WebM, MOV, and MP4 magic bytes without false-positives on HEIC", () => {
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(sniffVideoKind(webm)).toBe("webm");

    const mp4 = new Uint8Array(12);
    mp4.set([0x66, 0x74, 0x79, 0x70], 4); // ftyp
    mp4.set([0x69, 0x73, 0x6f, 0x6d], 8); // isom
    expect(sniffVideoKind(mp4)).toBe("mp4");

    const mov = new Uint8Array(12);
    mov.set([0x66, 0x74, 0x79, 0x70], 4);
    mov.set([0x71, 0x74, 0x20, 0x20], 8); // "qt  "
    expect(sniffVideoKind(mov)).toBe("mov");

    const heic = new Uint8Array(12);
    heic.set([0x66, 0x74, 0x79, 0x70], 4);
    heic.set([0x68, 0x65, 0x69, 0x63], 8); // heic
    expect(sniffVideoKind(heic)).toBeNull();

    expect(looksLikeVideo({ type: "video/mp4", name: "clip.bin" })).toBe(true);
    expect(looksLikeVideo({ type: "", name: "Screen Recording.mov" })).toBe(true);
    expect(looksLikeVideo({ type: "image/png", name: "shot.png" })).toBe(false);
  });

  it("clamps trim bounds safely and plans trimmed MP4/WebM audio encoding", () => {
    const clip = createClip(12.4, true);
    const trimmed = trimClip(clip, { start: 2.5, end: 8.5 });
    expect(clipLength(trimmed)).toBeCloseTo(6.0, 2);
    expect(sourceTime(trimmed, 1.5)).toBeCloseTo(4.0, 2);
    expect(sourceTime(trimmed, 50)).toBeCloseTo(8.5, 2);

    // Enforces >= 0.2s window
    const tight = trimClip(trimmed, { start: 8.45 });
    expect(clipLength(tight)).toBeCloseTo(0.2, 2);

    expect(audioPlan("mp4", "aac", trimmed)).toEqual({ mode: "copy" });
    expect(audioPlan("mp4", "opus", trimmed)).toEqual({
      mode: "encode",
      codec: "aac",
      bitrate: 128_000,
    });
    expect(audioPlan("mp4", "aac", { ...trimmed, muted: true })).toEqual({ mode: "none" });
    expect(audioPlan("webm", "opus", trimmed)).toEqual({ mode: "copy" });
  });

  it("registers the Static Card preset and plans duration from the trimmed video clip", () => {
    expect(listMotionPresets().some((p) => p.id === STILL_MOTION_ID)).toBe(true);

    const clip = trimClip(createClip(14, false), { start: 1, end: 7.5 });
    const dummyImg = { width: 1280, height: 720 } as unknown as CanvasImageSource;
    const baseAssets = new MapAssetResolver([
      {
        id: "vid_1",
        width: 1280,
        height: 720,
        images: [{ image: dummyImg, width: 1280, height: 720 }],
      },
    ]);

    const scene = {
      ...createScene(),
      content: { kind: "image" as const, assetId: "vid_1", clip },
      animation: createAnimation(STILL_MOTION_ID),
    };

    const plan = planAnimation(scene, baseAssets, { format: "mp4", scale: 1, fps: 30 });
    expect(plan.duration).toBeCloseTo(6.5, 1);

    // Non-periodic entrance animation holds settled once past intro duration in long videos
    const revealSpec = createAnimation("reveal", { duration: 2.5 });
    expect(motionTimeInClip(revealSpec, false, 9.0)).toBeCloseTo(2.5, 3);
    const poseAt9s = evaluateScene(
      { ...scene, animation: revealSpec },
      9.0,
      { assets: EMPTY_ASSETS },
    );
    expect(poseAt9s.card.tilt.rotateX).toBeCloseTo(scene.card.tilt.rotateX, 3);

    // withVideoFrame swaps active image cleanly without mutating base resolver
    const frameImg = { width: 640, height: 360 } as unknown as CanvasImageSource;
    const swapped = withVideoFrame(
      baseAssets,
      "vid_1",
      {
        image: frameImg,
        width: 640,
        height: 360,
      },
      "f1",
    );
    expect(swapped.get("vid_1")?.images[0]?.width).toBe(640);
    expect(baseAssets.get("vid_1")?.images[0]?.width).toBe(1280);
  });
});

/** Four-corner export watermark placement, text label, and opacity configuration. */
describe("Feature 5: 4-Corner Watermark Schema", () => {
  it("supports all 4 corner positions, custom text, and opacity values cleanly", () => {
    const corners: WatermarkPosition[] = [
      "top-left",
      "top-right",
      "bottom-left",
      "bottom-right",
    ];
    let scene = createScene();
    for (const pos of corners) {
      scene = setIn(scene, ["watermark", "position"], pos);
      scene = setIn(scene, ["watermark", "text"], "@distridash");
      scene = setIn(scene, ["watermark", "opacity"], 0.65);
      scene = setIn(scene, ["watermark", "enabled"], true);
      expect(scene.watermark.position).toBe(pos);
      expect(scene.watermark.text).toBe("@distridash");
      expect(scene.watermark.opacity).toBe(0.65);
    }
  });
});
