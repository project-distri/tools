/**
 * @module tests/wave2HighFixes
 * Regression suite verifying Wave 2 [HIGH] bug fixes across capture durability, extension/embed
 * origin security, camera/cursor NaN/Infinity bounds, non-overlapping zoom placement, caption
 * word rippling, clip speed accuracy, clipped timeline math, BYOK validation, NV12 WGSL packing,
 * duplicate stem ZIP paths, and PWA service worker cache hygiene.
 */
import fs from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { beforeEach, describe, expect, it } from "vitest";
import { executeByokOperations, runByokPrompt } from "../ai/byokAssistant";
import { isAllowedCompanionOrigin, parseCompanionTelemetryMessage } from "../capture/extensionBridge";
import { attachRecorderChunkPipeline, createTrackChunkSink, type RecorderLike } from "../capture/chunkSink";
import { validateWgslShaderStructure } from "../compositor/webgpu/WebGpuCompositor";
import { RGBA_TO_NV12_WGSL } from "../export/rgbaToNv12";
import { exportRawStemsZip } from "../export/stemsExporter";
import { isAllowedParentThemeOrigin } from "../lib/embed";
import { ZoomTransformTimeline } from "../physics/cameraMath";
import { CursorTimeline, decimateCursorSamples } from "../physics/cursorPipeline";
import { createEmptyProject } from "../schema/project";
import {
  computeVisibleTimelineBoxPct,
  rippleCaptionCues,
  setClipSpeedAndPack,
} from "../schema/spanMath";
import { registerMemoryMediaBlob } from "../storage/projectPersistence";
import { listOrphanedRecordingSpoolMetadata, type RecordingSpoolBackend } from "../storage/recordingSpool";
import { useProjectStore } from "../store/useProjectStore";

describe("Wave 2 HIGH Bug Fixes Regression Suite", () => {
  beforeEach(() => {
    useProjectStore.getState().newEmptyProject("Wave 2 Verification");
  });

  it("isolates directWritable failures, surfaces chunk errors cleanly, and avoids unhandled recorder rejections", async () => {
    const failingWritable = {
      write: async () => {
        throw new Error("Disk full on mirror");
      },
      close: async () => undefined,
      abort: async () => undefined,
    };

    const sink = await createTrackChunkSink({
      entryKey: "resilience.webm",
      mimeType: "video/webm",
      directWritable: failingWritable,
      heartbeatIntervalMs: 60_000,
    });

    await sink.appendChunk(new Blob(["hello"], { type: "video/webm" }));
    await sink.appendChunk(new Blob([" world"], { type: "video/webm" }));
    const out1 = await sink.finalize();
    const out2 = await sink.finalize();

    // Primary durability survived directWritable mirror error & double finalize is idempotent
    expect(out1.sizeBytes).toBe(11);
    expect(out2.blob.size).toBe(11);

    // MediaRecorder.onerror before stopAndDrain must not trigger unhandledrejection
    let state: RecordingState = "recording";
    const fakeRec: RecorderLike = {
      get state() {
        return state;
      },
      ondataavailable: null,
      onstop: null,
      onerror: null,
      start: () => undefined,
      stop: () => {
        state = "inactive";
      },
      pause: () => undefined,
      resume: () => undefined,
      requestData: () => undefined,
    };
    const sink2 = await createTrackChunkSink({
      entryKey: "err-rec.webm",
      mimeType: "video/webm",
      heartbeatIntervalMs: 60_000,
    });
    const pipe = attachRecorderChunkPipeline({
      recorder: fakeRec,
      sink: sink2,
      guardMs: 60_000,
    });
    pipe.start();
    fakeRec.onerror?.({} as ErrorEvent);
    await expect(pipe.stopAndDrain()).rejects.toThrow("MediaRecorder encountered an unexpected encoding error.");
    await sink2.abortCleanup();
  });

  it("enforces fail-closed origin validation for Companion Extension and parent theme bridge", () => {
    expect(isAllowedCompanionOrigin("", "https://distridash.com")).toBe(false);
    expect(isAllowedCompanionOrigin("http://distridash.com", "https://distridash.com")).toBe(false);
    expect(isAllowedCompanionOrigin("https://evil.distridash.com", "https://distridash.com")).toBe(false);
    expect(isAllowedCompanionOrigin("https://tools.distridash.com", "https://distridash.com")).toBe(true);
    expect(isAllowedCompanionOrigin("https://localhost:5173", "http://localhost:5173")).toBe(false);

    const payload = {
      source: "distridash-companion-extension",
      version: 1,
      type: "telemetry-bundle",
      payload: { cursorSamples: [], maskRects: [], sentAt: 1000 },
    };
    expect(parseCompanionTelemetryMessage(payload, "", "https://distridash.com")).toBeNull();

    expect(isAllowedParentThemeOrigin("", "https://distridash.com")).toBe(false);
    expect(isAllowedParentThemeOrigin("https://evil.example", "https://distridash.com")).toBe(false);
    expect(isAllowedParentThemeOrigin("https://evil.distridash.com", "https://distridash.com")).toBe(false);
    expect(isAllowedParentThemeOrigin("https://distridash.com", "https://tools.distridash.com")).toBe(true);
  });

  it("guards Camera and Cursor timelines against NaN/Infinity inputs and duplicate micro-dt velocity spikes", () => {
    const cam = new ZoomTransformTimeline({
      zoomRegions: [
        {
          id: "z1",
          startMs: 100,
          endMs: 900,
          depth: Number.NaN,
          focus: { cx: Number.NaN, cy: 0.4 },
          mode: "manual",
          focusSpace: "source",
        },
      ],
      totalDurationMs: Number.POSITIVE_INFINITY,
      stepMs: Number.NaN,
    });
    expect(cam.sampleCount).toBeGreaterThan(2);
    const sampledCam = cam.sample(Number.NaN);
    expect(Number.isFinite(sampledCam.amount)).toBe(true);
    expect(Number.isFinite(sampledCam.center.x)).toBe(true);

    // 2 unsorted samples with NaN timestamps + duplicate timestamp delta
    const decimated = decimateCursorSamples([
      { tMs: 200, x: 0.8, y: 0.8, type: "move", shape: "pointer" },
      { tMs: 100, x: 0.2, y: 0.2, type: "move", shape: "pointer" },
    ]);
    expect(decimated[0]!.tMs).toBe(100);

    const cursorTl = new CursorTimeline(
      [
        { tMs: 100, x: 0.1, y: 0.1, type: "move", shape: "pointer" },
        { tMs: 100.01, x: 0.9, y: 0.9, type: "move", shape: "pointer" },
        { tMs: 200, x: 0.5, y: 0.5, type: "move", shape: "pointer" },
      ],
      500
    );
    const pose = cursorTl.sample(Number.NaN);
    expect(pose).not.toBeNull();
    expect(Number.isFinite(pose!.x)).toBe(true);
    expect(Math.abs(pose!.vx)).toBeLessThan(100);
  });

  it("ripples caption words & dependent tracks on clip trim/delete/speed and blocks overlapping zoom inserts", () => {
    const store = useProjectStore.getState();
    store.addMediaAsset(
      {
        id: "a1",
        name: "demo.webm",
        kind: "screen",
        mimeType: "video/webm",
        storageBackend: "memory",
        storageKey: "k1",
        sizeBytes: 1024,
        durationMs: 10_000,
        width: 1920,
        height: 1080,
        fps: 30,
        createdAt: Date.now(),
      },
      { appendClip: true }
    );

    store.commitTimelineEdit((draft) => {
      draft.captionCues = [
        {
          id: "cue_1",
          startMs: 3000,
          endMs: 5000,
          trackIndex: 0,
          text: "First Second",
          words: [
            { id: "w1", startMs: 3000, endMs: 3800, text: "First", source: "asr" },
            { id: "w2", startMs: 4200, endMs: 5000, text: "Second", source: "asr" },
          ],
        },
      ];
      draft.audioRegions = [
        {
          id: "aud_1",
          label: "Music",
          kind: "music",
          startMs: 3000,
          endMs: 6000,
          sourceStartMs: 0,
          gain: 0.5,
          fadeInMs: 100,
          fadeOutMs: 100,
          duckUnderSpeech: true,
        },
      ];
    });

    const z1 = store.addZoomRegion({ startMs: 2000, endMs: 4500, depth: 2 });
    const z2 = store.addZoomRegion({ startMs: 3000, endMs: 4200, depth: 2.2 });
    // Second zoom placed INSIDE z1 must relocate into a free non-overlapping gap instead of colliding
    expect(z2.startMs >= z1.endMs || z2.endMs <= z1.startMs).toBe(true);

    // Trim left edge of primary clip by 2000ms -> caption words & audio ripple leftward in lockstep!
    const clipId = useProjectStore.getState().project.timeline.clipRegions[0]!.id;
    store.trimClipEdge(clipId, "left", 2000);
    const afterTrim = useProjectStore.getState().project.timeline;
    expect(afterTrim.audioRegions[0]!.startMs).toBe(1000);
    expect(afterTrim.captionCues[0]!.startMs).toBe(1000);
    expect(afterTrim.captionCues[0]!.words[0]!.startMs).toBe(1000);
    expect(afterTrim.captionCues[0]!.words[1]!.startMs).toBe(2200);

    // Short clip speed toggle round-trip preserves exact duration without NaN poison
    const shortClip = [{ id: "sc1", assetId: "a", startMs: 0, endMs: 100, sourceStartMs: 0, sourceEndMs: 100, speed: 1, muted: false, gain: 1, showSourceAudio: true }];
    const fast = setClipSpeedAndPack(shortClip, "sc1", 4);
    const restored = setClipSpeedAndPack(fast, "sc1", 1);
    expect(restored[0]!.endMs).toBe(100);
    expect(setClipSpeedAndPack(shortClip, "sc1", Number.NaN)[0]!.speed).toBe(1);

    // Direct rippleCaptionCues filters out deleted clip words & rebuilds cue text
    const rCues = rippleCaptionCues(
      afterTrim.captionCues,
      [
        { id: "cA", assetId: "a", startMs: 0, endMs: 2000, sourceStartMs: 0, sourceEndMs: 2000, speed: 1, muted: false, gain: 1, showSourceAudio: true },
        { id: "cB", assetId: "a", startMs: 2000, endMs: 5000, sourceStartMs: 2000, sourceEndMs: 5000, speed: 1, muted: false, gain: 1, showSourceAudio: true },
      ],
      [{ id: "cB", assetId: "a", startMs: 0, endMs: 3000, sourceStartMs: 2000, sourceEndMs: 5000, speed: 1, muted: false, gain: 1, showSourceAudio: true }]
    );
    expect(rCues[0]?.text).toBe("Second");
    expect(rCues[0]?.words).toHaveLength(1);
    expect(rCues[0]?.words[0]?.startMs).toBe(200);
  });

  it("truncates left-clipped timeline blocks accurately without overflowing 100%", () => {
    // Item spans [-1000..1000] in view [0..4000] -> left edge clipped at 0%, right edge stops at 25%!
    const leftClipped = computeVisibleTimelineBoxPct(-1000, 1000, 0, 4000, 2);
    expect(leftClipped).toEqual({ leftPct: 0, widthPct: 25 });

    // Near right edge tiny sliver stays inside [0..100%]
    const rightTiny = computeVisibleTimelineBoxPct(3980, 4020, 0, 4000, 2);
    expect(rightTiny).not.toBeNull();
    expect(rightTiny!.leftPct + rightTiny!.widthPct).toBeCloseTo(100, 4);
  });

  it("enforces BYOK API key errors, Gemini header auth, drop_range ripple, packed NV12 WGSL, and unique stem ZIP names", async () => {
    const project = createEmptyProject("BYOK & Export");
    await expect(
      runByokPrompt({
        provider: "openai",
        apiKey: "",
        prompt: "zoom 2x",
        project,
        playheadMs: 0,
        totalDurationMs: 5000,
      })
    ).rejects.toThrow(/API key is required/i);

    let capturedUrl = "";
    let capturedHeader = "";
    await runByokPrompt({
      provider: "gemini",
      apiKey: "gm-secret-123",
      prompt: "zoom 2x",
      project,
      playheadMs: 0,
      totalDurationMs: 5000,
      fetchImpl: (async (url: string, init?: RequestInit) => {
        capturedUrl = url;
        capturedHeader = new Headers(init?.headers).get("x-goog-api-key") ?? "";
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"summary":"ok","operations":[]}' }] } }],
          }),
          { status: 200 }
        );
      }) as unknown as typeof fetch,
    });
    expect(capturedUrl).not.toContain("gm-secret-123");
    expect(capturedHeader).toBe("gm-secret-123");

    // Verify drop_range ripples captionCues & masks too
    project.timeline.clipRegions = [
      { id: "cl1", assetId: "a1", startMs: 0, endMs: 5000, sourceStartMs: 0, sourceEndMs: 5000, speed: 1, muted: false, gain: 1, showSourceAudio: true },
    ];
    project.timeline.maskRegions = [
      { id: "m1", startMs: 3000, endMs: 4000, mode: "blur", shape: "rect", intensity: 0.7, color: "#000", quad: [{ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.1 }, { x: 0.4, y: 0.4 }, { x: 0.1, y: 0.4 }] },
    ];
    executeByokOperations(project.timeline, [{ type: "drop_range", startMs: 1000, endMs: 2000 }], 5000);
    expect(project.timeline.maskRegions[0]!.startMs).toBe(2000);

    // WGSL NV12 shader must pack u32 words (`>> 2u`) cleanly & validate
    const wgslCheck = validateWgslShaderStructure(RGBA_TO_NV12_WGSL);
    expect(wgslCheck.valid).toBe(true);
    expect(RGBA_TO_NV12_WGSL).toContain(">> 2u");

    // Duplicate asset names must not collide in stems ZIP
    registerMemoryMediaBlob("dup_1", new Blob([new Uint8Array([1, 2, 3])], { type: "video/webm" }));
    registerMemoryMediaBlob("dup_2", new Blob([new Uint8Array([4, 5, 6, 7])], { type: "video/webm" }));
    project.assets = [
      { id: "ast_1", name: "clip.webm", kind: "screen", mimeType: "video/webm", storageBackend: "memory", storageKey: "dup_1", sizeBytes: 3, durationMs: 1000, width: 1280, height: 720, fps: 30, createdAt: 1 },
      { id: "ast_2", name: "clip.webm", kind: "screen", mimeType: "video/webm", storageBackend: "memory", storageKey: "dup_2", sizeBytes: 4, durationMs: 1000, width: 1280, height: 720, fps: 30, createdAt: 2 },
    ];
    const stems = await exportRawStemsZip(project);
    const unzipped = unzipSync(stems.bytes);
    const screenStems = Object.keys(unzipped).filter((k) => k.startsWith("stems/screen-"));
    expect(screenStems).toHaveLength(2);
  });

  it("includes redirected-response normalization and offline 503 fallback in public/sw.js", () => {
    const swSrc = fs.readFileSync(path.resolve(__dirname, "../../public/sw.js"), "utf8");
    expect(swSrc).toContain("normalizeCacheableResponse");
    expect(swSrc).toContain("createOfflineHtmlResponse");
    expect(swSrc).not.toContain('.endsWith("huggingface.co")');
  });

  it("scans orphaned spool metadata without reading multi-GB chunk blobs on boot", async () => {
    let readChunksCalls = 0;
    const now = 1_000_000_000;
    const sessions = [
      { sessionId: "orphan_valid", mimeType: "video/webm", totalBytes: 2048, chunkCount: 4, createdAt: now - 500_000, updatedAt: now - 400_000 },
      { sessionId: "active_live", mimeType: "video/webm", totalBytes: 1024, chunkCount: 2, createdAt: now - 50_000, updatedAt: now - 10_000 },
      { sessionId: "empty_meta", mimeType: "video/webm", totalBytes: 0, chunkCount: 0, createdAt: now - 500_000, updatedAt: now - 400_000 },
    ];
    const deleted: string[] = [];
    const mockBackend: RecordingSpoolBackend = {
      initialize: async () => undefined,
      createSession: async () => undefined,
      appendChunk: async () => undefined,
      readChunks: async () => {
        readChunksCalls += 1;
        return [];
      },
      listSessions: async () => sessions,
      deleteSession: async (id) => {
        deleted.push(id);
      },
    };

    const meta = await listOrphanedRecordingSpoolMetadata(mockBackend, { now });
    expect(meta.map((s) => s.sessionId)).toEqual(["orphan_valid"]);
    expect(deleted).toEqual(["empty_meta"]);
    expect(readChunksCalls).toBe(0);
  });
});
