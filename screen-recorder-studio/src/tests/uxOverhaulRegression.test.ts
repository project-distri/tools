/**
 * @module tests/uxOverhaulRegression
 * Regression tests covering crop + zoom geometry composition, 3x3 webcam anchor layout math,
 * non-destructive clip trim & magnetic timeline snapping, schema migration defaults, and
 * contextual store actions (`trimClipEdge`, `updateClipRegion`, `updateMaskRegion`,
 * `deleteCursorClickNear`).
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  clampCropRect,
  isFullCropRect,
  resolveCroppedCardGeometry,
} from "../compositor/cropMath";
import {
  computeProjectedFootageQuad,
  sourceUvToStagePoint,
  stagePointToSourceUv,
} from "../compositor/maskHomography";
import { computeWebcamTileRect, WEBCAM_ANCHOR_GRID } from "../compositor/webcamLayout";
import { resolveFiniteAnalysisDurationMs } from "../physics/hoverAnalysis";
import { createEmptyProject, parseAndNormalizeProject } from "../schema/project";
import { snapTimelineValue, trimClipEdgeAndPack, type ClipSpanLike } from "../schema/spanMath";
import { useProjectStore } from "../store/useProjectStore";

describe("Stage geometry, webcam anchor & timeline ergonomics regression suite", () => {
  beforeEach(() => {
    useProjectStore.getState().newEmptyProject("UX Verification");
  });

  it("migrates legacy project snapshots with backward-compatible appearance and mask defaults", () => {
    const empty = createEmptyProject("Legacy");
    const legacyRaw = {
      ...empty,
      timeline: {
        ...empty.timeline,
        appearance: {
          aspectRatio: "16:9",
          backgroundType: "solid",
          backgroundValue: "#09090b",
        },
        maskRegions: [
          {
            id: "m1",
            startMs: 0,
            endMs: 1000,
            mode: "blur",
            intensity: 0.8,
            quad: [
              { x: 0.1, y: 0.1 },
              { x: 0.4, y: 0.1 },
              { x: 0.4, y: 0.4 },
              { x: 0.1, y: 0.4 },
            ],
          },
        ],
      },
    };

    const normalized = parseAndNormalizeProject(legacyRaw);
    expect(normalized.timeline.appearance.backgroundBlur).toBe(0);
    expect(normalized.timeline.appearance.cursorClickEffect).toBe("ring");
    expect(normalized.timeline.appearance.cursorClickColor).toBe("#6366f1");
    expect(normalized.timeline.appearance.webcamPosX).toBe(1);
    expect(normalized.timeline.appearance.webcamPosY).toBe(1);
    expect(normalized.timeline.appearance.webcamMirror).toBe(true);
    expect(normalized.timeline.appearance.webcamReactToZoom).toBe(true);
    expect(normalized.timeline.appearance.cropRect).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(normalized.timeline.maskRegions[0]?.shape).toBe("rect");
  });

  it("positions webcam PiP accurately across 3x3 anchors and respects zoom auto-shrink flag", () => {
    const baseApp = createEmptyProject("Cam").timeline.appearance;
    expect(WEBCAM_ANCHOR_GRID).toHaveLength(9);

    const tl = computeWebcamTileRect({
      width: 1280,
      height: 720,
      appearance: { ...baseApp, webcamPosX: 0, webcamPosY: 0, webcamMarginPx: 24 },
      zoomActivity: 0,
    });
    expect(tl.x).toBe(24);
    expect(tl.y).toBe(24);

    const brIdle = computeWebcamTileRect({
      width: 1280,
      height: 720,
      appearance: { ...baseApp, webcamPosX: 1, webcamPosY: 1, webcamMarginPx: 24, webcamReactToZoom: true },
      zoomActivity: 0,
    });
    const brZoomShrink = computeWebcamTileRect({
      width: 1280,
      height: 720,
      appearance: { ...baseApp, webcamPosX: 1, webcamPosY: 1, webcamMarginPx: 24, webcamReactToZoom: true },
      zoomActivity: 1,
    });
    const brZoomLocked = computeWebcamTileRect({
      width: 1280,
      height: 720,
      appearance: { ...baseApp, webcamPosX: 1, webcamPosY: 1, webcamMarginPx: 24, webcamReactToZoom: false },
      zoomActivity: 1,
    });

    expect(brZoomShrink.size).toBeLessThan(brIdle.size);
    expect(brZoomLocked.size).toBe(brIdle.size);
  });

  it("composes non-destructive source crop with zoom bounds cleanly across UV and stage coordinates", () => {
    const full = clampCropRect({ x: 0, y: 0, w: 1, h: 1 });
    expect(isFullCropRect(full)).toBe(true);

    // 50% centered crop + 2x zoom bounds covering center [0.25..0.75] of cropped view
    const geo = resolveCroppedCardGeometry({
      srcWidth: 1920,
      srcHeight: 1080,
      dstWidth: 1280,
      dstHeight: 720,
      padding: 0.08,
      zoomBounds: { topLeft: { x: -0.5, y: -0.5 }, bottomRight: { x: 1.5, y: 1.5 } },
      cropRect: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
    });

    expect(geo.uvCrop.u0).toBeCloseTo(0.375, 5);
    expect(geo.uvCrop.v0).toBeCloseTo(0.375, 5);
    expect(geo.uvCrop.u1).toBeCloseTo(0.625, 5);
    expect(geo.uvCrop.v1).toBeCloseTo(0.625, 5);

    const quad = computeProjectedFootageQuad({ cardRect: geo.cardRect, tiltXDeg: 0, tiltYDeg: 0 });
    const stageTopLeft = sourceUvToStagePoint(geo.uvCrop.u0, geo.uvCrop.v0, quad, geo.effectiveBounds);
    expect(stageTopLeft[0]).toBeCloseTo(geo.cardRect.x, 4);
    expect(stageTopLeft[1]).toBeCloseTo(geo.cardRect.y, 4);

    const roundTripUv = stagePointToSourceUv(stageTopLeft[0], stageTopLeft[1], quad, geo.effectiveBounds);
    expect(roundTripUv[0]).toBeCloseTo(geo.uvCrop.u0, 4);
    expect(roundTripUv[1]).toBeCloseTo(geo.uvCrop.v0, 4);
  });

  it("trims clip source edges safely with contiguous repacking and supports magnetic snapping", () => {
    const clips: ClipSpanLike[] = [
      {
        id: "c1",
        assetId: "a1",
        startMs: 0,
        endMs: 4000,
        sourceStartMs: 0,
        sourceEndMs: 4000,
        sourceMinMs: 0,
        sourceMaxMs: 5000,
        speed: 1,
        muted: false,
        gain: 1,
        showSourceAudio: true,
      },
      {
        id: "c2",
        assetId: "a1",
        startMs: 4000,
        endMs: 8000,
        sourceStartMs: 4000,
        sourceEndMs: 8000,
        sourceMinMs: 4000,
        sourceMaxMs: 9000,
        speed: 1,
        muted: false,
        gain: 1,
        showSourceAudio: true,
      },
    ];

    const trimmedLeft = trimClipEdgeAndPack(clips, "c1", "left", 1000);
    expect(trimmedLeft[0]?.sourceStartMs).toBe(1000);
    expect(trimmedLeft[0]?.startMs).toBe(0);
    expect(trimmedLeft[0]?.endMs).toBe(3000);
    expect(trimmedLeft[1]?.startMs).toBe(3000);
    expect(trimmedLeft[1]?.endMs).toBe(7000);

    // Clamps strictly to sourceMaxMs when extending right edge beyond media bounds
    const extendedRight = trimClipEdgeAndPack(trimmedLeft, "c2", "right", 12000);
    expect(extendedRight[1]?.sourceEndMs).toBe(9000);

    const snapped = snapTimelineValue(2960, [0, 3000, 6000], 80);
    expect(snapped.snappedMs).toBe(3000);
    expect(snapped.guideMs).toBe(3000);

    const unsnapped = snapTimelineValue(2500, [0, 3000, 6000], 80);
    expect(unsnapped.snappedMs).toBe(2500);
    expect(unsnapped.guideMs).toBeNull();
  });

  it("supports contextual store mutations and undo for clip trim, mask style, and click deletion", () => {
    const store = useProjectStore.getState();
    const clip = store.addMediaAsset({
      id: "a1",
      name: "demo.webm",
      kind: "screen",
      mimeType: "video/webm",
      storageBackend: "memory",
      storageKey: "k1",
      sizeBytes: 1024,
      durationMs: 6000,
      width: 1920,
      height: 1080,
    });
    expect(clip).not.toBeNull();

    store.updateClipRegion(clip!.id, { muted: true, gain: 0.4, showSourceAudio: false });
    expect(useProjectStore.getState().project.timeline.clipRegions[0]?.muted).toBe(true);
    expect(useProjectStore.getState().project.timeline.clipRegions[0]?.gain).toBe(0.4);

    store.trimClipEdge(clip!.id, "left", 1500);
    expect(useProjectStore.getState().project.timeline.clipRegions[0]?.endMs).toBe(4500);
    useProjectStore.getState().undo();
    expect(useProjectStore.getState().project.timeline.clipRegions[0]?.endMs).toBe(6000);

    const mask = store.addMaskRegion({ mode: "solid", shape: "oval", startMs: 0, endMs: 2000 });
    store.updateMaskRegion(mask.id, { shape: "rounded", intensity: 0.5 });
    expect(useProjectStore.getState().project.timeline.maskRegions[0]?.shape).toBe("rounded");

    store.appendCursorSamples([
      { tMs: 900, x: 0.3, y: 0.3, type: "move", shape: "pointer" },
      { tMs: 1000, x: 0.3, y: 0.3, type: "down", button: "left", shape: "pointer" },
      { tMs: 1090, x: 0.3, y: 0.3, type: "up", button: "left", shape: "pointer" },
      { tMs: 3000, x: 0.7, y: 0.7, type: "down", button: "left", shape: "pointer" },
    ]);
    store.deleteCursorClickNear(1000);
    const remainingDown = useProjectStore
      .getState()
      .project.cursorSamples.filter((s) => s.type === "down");
    expect(remainingDown).toHaveLength(1);
    expect(remainingDown[0]?.tMs).toBe(3000);
  });

  it("guards hover analysis duration against Infinity/NaN WebM metadata hangs", () => {
    expect(resolveFiniteAnalysisDurationMs(Infinity, 12500)).toBe(12500);
    expect(resolveFiniteAnalysisDurationMs(NaN, 0)).toBe(15000);
    expect(resolveFiniteAnalysisDurationMs(Infinity)).toBe(15000);
    expect(resolveFiniteAnalysisDurationMs(9.4, 20000)).toBe(9400);
    expect(resolveFiniteAnalysisDurationMs(7200)).toBe(300000);
  });
});
