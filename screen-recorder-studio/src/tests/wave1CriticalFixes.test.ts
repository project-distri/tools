/**
 * @module tests/wave1CriticalFixes
 * Regression suite verifying every Wave 1 CRITICAL fix:
 *  - Coalesced drag undo/redo baseline preservation (`history.ts`)
 *  - Streamed MP4 `fastStart: "reserve"` packet count reservation & muxing (`exportWorker.ts` + `mediabunny`)
 *  - Linear-time O(N) WSOLA stereo audio stretching (`timeStretch.ts`)
 *  - Zero-phase-shift, per-channel adaptive RNNoise denoising (`voiceEnhance.ts`)
 *  - Word-cut ripple splitting speech `AudioRegion`s with `sourceStartMs` advance & edge clip cuts (`captionRenderer.ts`)
 *  - Active project deletion cookie cleanup (`projectPersistence.ts`)
 *  - Bundled worker ONNX model URL resolution & HTML fallback rejection (`segmentationWorker.ts`)
 */
import {
  AudioSample,
  AudioSampleSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
} from "mediabunny";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deleteWordAndRippleTimeline } from "../ai/captionRenderer";
import { stretchPlanarAudio } from "../audio/dsp/timeStretch";
import { denoisePlanarAudioWithFrames } from "../audio/dsp/voiceEnhance";
import {
  cacheSegmentationModelOnDemand,
  resolveSegmentationModelUrl,
} from "../camera-ai/segmentationWorker";
import { computeExportReservePacketCounts } from "../export/exportWorker";
import { createEmptyProject, type StudioProject } from "../schema/project";
import {
  createEditorHistoryStack,
  recordEditorHistorySnapshot,
  redoEditorHistoryStack,
  undoEditorHistoryStack,
  type EditorHistorySnapshot,
} from "../store/history";
import {
  deleteSavedProjectAndCleanup,
  getActiveProjectIdCookie,
  setActiveProjectIdCookie,
  type ProjectPersistenceBackend,
} from "../storage/projectPersistence";

function makeSnapshot(label: string, padding: number): EditorHistorySnapshot {
  const project = createEmptyProject(label);
  project.timeline.appearance.padding = padding;
  return {
    clipRegions: project.timeline.clipRegions,
    zoomRegions: project.timeline.zoomRegions,
    maskRegions: project.timeline.maskRegions,
    audioRegions: project.timeline.audioRegions,
    captionCues: project.timeline.captionCues,
    notes: project.timeline.notes,
    appearance: project.timeline.appearance,
    selectedClipId: null,
    selectedZoomId: null,
    selectedMaskId: null,
    selectedAudioId: null,
    selectedCaptionId: null,
  };
}

describe("Wave 1 CRITICAL Bug Fixes Regression Suite", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("preserves exact pre-drag baseline across coalescing drags without losing or duplicating history entries", () => {
    const stack = createEditorHistoryStack();
    recordEditorHistorySnapshot(stack, makeSnapshot("E0", 0.04), { coalesce: false });
    recordEditorHistorySnapshot(stack, makeSnapshot("E1", 0.08), { coalesce: false });

    // Simulate pointer drag stream: coalesce=true frames followed by pointerup finalize coalesce=false
    recordEditorHistorySnapshot(stack, makeSnapshot("D1", 0.12), { coalesce: true });
    recordEditorHistorySnapshot(stack, makeSnapshot("D2", 0.16), { coalesce: true });
    recordEditorHistorySnapshot(stack, makeSnapshot("D_release", 0.2), { coalesce: false });

    expect(stack.past.length).toBe(2); // E0 and E1 (drag did NOT squash E1 or push intermediate D2)
    expect(stack.current?.appearance.padding).toBeCloseTo(0.2, 4);

    // One undo jumps straight back to pre-drag E1 (0.08), NOT E0 or D2!
    const afterUndo1 = undoEditorHistoryStack(stack);
    expect(afterUndo1?.appearance.padding).toBeCloseTo(0.08, 4);

    // Redo returns cleanly to final released state (0.2)
    const afterRedo = redoEditorHistoryStack(stack);
    expect(afterRedo?.appearance.padding).toBeCloseTo(0.2, 4);

    // Drag starting directly from clean initial state E0 is also undoable back to E0
    const fresh = createEditorHistoryStack();
    recordEditorHistorySnapshot(fresh, makeSnapshot("E0", 0.04), { coalesce: false });
    recordEditorHistorySnapshot(fresh, makeSnapshot("Drag1", 0.1), { coalesce: true });
    recordEditorHistorySnapshot(fresh, makeSnapshot("Drag2", 0.15), { coalesce: false });
    const undoFresh = undoEditorHistoryStack(fresh);
    expect(undoFresh?.appearance.padding).toBeCloseTo(0.04, 4);
  });

  it("computes bounded reserve packet counts so StreamTarget + Mp4OutputFormat(fastStart:'reserve') muxes without crashing", async () => {
    const reserve = computeExportReservePacketCounts(60, 2000);
    expect(reserve.videoMaxPackets).toBeGreaterThanOrEqual(60);
    expect(reserve.audioMaxPackets).toBeGreaterThanOrEqual(90);

    const streamedChunks: Uint8Array[] = [];
    const writable = new WritableStream<StreamTargetChunk>({
      write(chunk) {
        streamedChunks.push(chunk.data);
      },
    });
    const target = new StreamTarget(writable, { chunked: true });
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: "reserve" }),
      target,
    });

    const vSource = new EncodedVideoPacketSource("avc");
    output.addVideoTrack(vSource, {
      frameRate: 30,
      maximumPacketCount: reserve.videoMaxPackets,
    });

    const aSource = new AudioSampleSource({ codec: "pcm-s16" });
    output.addAudioTrack(aSource, {
      maximumPacketCount: reserve.audioMaxPackets,
    });

    await output.start();
    const syntheticDesc = new Uint8Array([
      0x01, 0x64, 0x00, 0x2a, 0xff, 0xe1, 0x00, 0x07,
      0x67, 0x64, 0x00, 0x2a, 0xac, 0xd9, 0x40,
      0x01, 0x00, 0x04, 0x68, 0xeb, 0xe3, 0xcb,
    ]);
    await vSource.add(
      new EncodedPacket(new Uint8Array([0, 0, 0, 2, 0x65, 0x88]), "key", 0, 1 / 30),
      {
        decoderConfig: {
          codec: "avc1.64002A",
          codedWidth: 1280,
          codedHeight: 720,
          description: syntheticDesc,
        },
      }
    );
    const sample = new AudioSample({
      data: new Int16Array(2400 * 2),
      format: "s16",
      numberOfChannels: 2,
      sampleRate: 48000,
      timestamp: 0,
    });
    await aSource.add(sample);
    sample.close();
    await output.finalize();

    const totalBytes = streamedChunks.reduce((acc, c) => acc + c.byteLength, 0);
    expect(totalBytes).toBeGreaterThan(200);
  });

  it("stretches 4s stereo 48kHz audio in O(N) time with accurate duration output", () => {
    const sr = 48_000;
    const n = sr * 4;
    const chL = new Float32Array(n);
    const chR = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const val = 0.35 * Math.sin((2 * Math.PI * 220 * i) / sr);
      chL[i] = val;
      chR[i] = -val;
    }

    const t0 = performance.now();
    const fast = stretchPlanarAudio([chL, chR], sr, 1.25);
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(2000);
    const expectedFastLen = Math.round(n / 1.25);
    expect(Math.abs(fast[0]!.length - expectedFastLen)).toBeLessThan(expectedFastLen * 0.03);
    expect(fast[1]!.length).toBe(fast[0]!.length);
  });

  it("aligns RNNoise denoiser without 20ms early phase shift or cross-channel state pollution", () => {
    const sr = 48_000;
    const n = 48_000; // 1.0s
    const chL = new Float32Array(n);
    const chR = new Float32Array(n);

    // Silence/tiny floor for [0..9600), sharp speech burst at [9600..24000)
    for (let i = 0; i < n; i++) {
      const floor = 0.002 * Math.sin((2 * Math.PI * 100 * i) / sr);
      const burst = i >= 9600 && i < 24000 ? 0.55 * Math.sin((2 * Math.PI * 300 * i) / sr) : 0;
      chL[i] = floor + burst;
      chR[i] = floor + burst;
    }

    const out = denoisePlanarAudioWithFrames([chL, chR], undefined, 1);
    const resL = out.channels[0]!;
    const resR = out.channels[1]!;

    // Window [8640..9599] immediately preceding burst MUST NOT pull 0.55-amplitude burst backward by 960 samples!
    let preBurstPeak = 0;
    for (let i = 8640; i < 9600; i++) {
      preBurstPeak = Math.max(preBurstPeak, Math.abs(resL[i]!));
    }
    let burstPeak = 0;
    for (let i = 9800; i < 20000; i++) {
      burstPeak = Math.max(burstPeak, Math.abs(resL[i]!));
    }
    expect(preBurstPeak).toBeLessThan(0.05);
    expect(burstPeak).toBeGreaterThan(0.45);
    // Identical L/R inputs must yield identical denoised outputs (no shared mutable singleton noiseFloor across channels)
    expect(resR[12000]).toBeCloseTo(resL[12000]!, 5);
  });

  it("splits spanning speech AudioRegions with sourceStartMs advance & ripples edge cuts cleanly", () => {
    const project = createEmptyProject("Word Cut Sync");
    project.timeline.clipRegions = [
      {
        id: "clip_main",
        assetId: "asset_screen",
        startMs: 0,
        endMs: 4000,
        sourceStartMs: 0,
        sourceEndMs: 4000,
        sourceMinMs: 0,
        sourceMaxMs: 4000,
        speed: 1,
        muted: false,
        gain: 1,
        showSourceAudio: true,
      },
    ];
    project.timeline.audioRegions = [
      {
        id: "tts_1",
        label: "Voiceover",
        kind: "pocket-tts",
        startMs: 500,
        endMs: 3800,
        sourceStartMs: 100,
        gain: 1,
        fadeInMs: 120,
        fadeOutMs: 240,
        duckUnderSpeech: true,
      },
      {
        id: "music_1",
        label: "Bed",
        kind: "music",
        startMs: 0,
        endMs: 4000,
        sourceStartMs: 0,
        gain: 0.4,
        fadeInMs: 200,
        fadeOutMs: 300,
        duckUnderSpeech: true,
      },
    ];
    project.timeline.captionCues = [
      {
        id: "cue_1",
        startMs: 10,
        endMs: 2500,
        text: "So um hello",
        trackIndex: 0,
        words: [
          { id: "w_edge", startMs: 10, endMs: 310, text: "So", source: "asr" },
          { id: "w_um", startMs: 1200, endMs: 1800, text: "um", source: "asr" },
          { id: "w_hello", startMs: 1900, endMs: 2500, text: "hello", source: "asr" },
        ],
      },
    ];

    // 1. Cut middle filler word "um" [1200..1800] (dur = 600ms)
    expect(deleteWordAndRippleTimeline(project.timeline, "w_um")).toBe(true);

    // Speech AudioRegion split around [1200..1800] -> left [500..1200] (src=100), right [1200..3200] (src=100 + 1300 = 1400)
    const ttsParts = project.timeline.audioRegions.filter((r) => r.kind === "pocket-tts");
    expect(ttsParts).toHaveLength(2);
    expect(ttsParts[0]!.startMs).toBe(500);
    expect(ttsParts[0]!.endMs).toBe(1200);
    expect(ttsParts[0]!.sourceStartMs).toBe(100);
    expect(ttsParts[1]!.startMs).toBe(1200);
    expect(ttsParts[1]!.endMs).toBe(3200);
    expect(ttsParts[1]!.sourceStartMs).toBe(1400);

    // Music bed contracted cleanly without mid-song jump cut
    const music = project.timeline.audioRegions.find((r) => r.kind === "music");
    expect(music?.startMs).toBe(0);
    expect(music?.endMs).toBe(3400);

    // Total clip duration contracted exactly by 600ms -> 3400ms
    const durAfterMid = project.timeline.clipRegions.reduce((a, c) => a + (c.endMs - c.startMs), 0);
    expect(durAfterMid).toBe(3400);

    // 2. Cut near-head edge word [10..310] (dur = 300ms): must ALSO contract clipRegions accurately!
    expect(deleteWordAndRippleTimeline(project.timeline, "w_edge")).toBe(true);
    const durAfterEdge = project.timeline.clipRegions.reduce((a, c) => a + (c.endMs - c.startMs), 0);
    expect(durAfterEdge).toBe(3100);
  });

  it("clears or rotates LAST_ACTIVE_PROJECT_KEY cookie when deleting the active project", async () => {
    const storeMap = new Map<string, StudioProject>();
    const lsMap = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => lsMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        lsMap.set(k, v);
      },
      removeItem: (k: string) => {
        lsMap.delete(k);
      },
    });

    const p1 = createEmptyProject("Active");
    const p2 = createEmptyProject("Backup");
    storeMap.set(p1.id, p1);
    storeMap.set(p2.id, p2);

    const backend: ProjectPersistenceBackend = {
      async putProject(p) {
        storeMap.set(p.id, p);
      },
      async getProject(id) {
        return storeMap.get(id) ?? null;
      },
      async listProjects() {
        return [...storeMap.values()];
      },
      async deleteProject(id) {
        storeMap.delete(id);
      },
    };

    setActiveProjectIdCookie(p1.id);
    await deleteSavedProjectAndCleanup(p1.id, backend);
    expect(getActiveProjectIdCookie()).toBe(p2.id);

    await deleteSavedProjectAndCleanup(p2.id, backend);
    expect(getActiveProjectIdCookie()).toBeNull();
  });

  it("resolves ONNX model URL outside bundled /assets/ workers and rejects HTML SPA fallbacks", async () => {
    vi.stubGlobal("self", {
      location: { href: "https://distridash.com/tools/screen-recorder-studio/assets/segmentationWorker-abc123.js" },
    });
    expect(resolveSegmentationModelUrl("./models/selfie_segmentation.onnx")).toBe(
      "https://distridash.com/tools/screen-recorder-studio/models/selfie_segmentation.onnx"
    );

    const cacheMap = new Map<string, Response>();
    vi.stubGlobal("caches", {
      async open() {
        return {
          async match(url: string) {
            return cacheMap.get(url);
          },
          async put(url: string, res: Response) {
            cacheMap.set(url, res);
          },
          async delete(url: string) {
            return cacheMap.delete(url);
          },
        };
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<!DOCTYPE html><html><body>SPA</body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }))
    );

    const htmlRes = await cacheSegmentationModelOnDemand(
      "https://distridash.com/tools/screen-recorder-studio/models/selfie_segmentation.onnx"
    );
    expect(htmlRes.cachedBytes).toBe(0);
    expect(htmlRes.cachedOffline).toBe(false);
    expect(cacheMap.size).toBe(0);
  });
});
