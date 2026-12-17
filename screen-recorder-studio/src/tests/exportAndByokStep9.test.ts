/**
 * @module tests/exportAndByokStep9
 * Unit tests covering WebCodecs bitrate/AVC level planning, multi-stem ZIP packaging,
 * and structured BYOK / Zero-Key timeline command parsing and execution.
 */
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  ByokTimelineOperationSchema,
  executeByokOperations,
  parseLocalByokCommand,
  runByokPrompt,
} from "../ai/byokAssistant";
import { synthesizePocketTtsVoiceover } from "../ai/pocketTtsWorker";
import {
  AVC_LEVEL_MOBILE_SAFE_TARGET,
  computeTargetVideoBitrate,
  getExportBackpressureProfile,
  getWebCodecsEncodeQueueLimit,
  installAvcLevelClamp,
  patchMp4AvcLevel,
  pickMobileSafeAvcCodec,
  readAvcFromMp4Prefix,
  resolveExportDimensions,
  rewriteAvcCodecString,
  shouldPatchAvcLevelForIos,
} from "../export/backpressure";
import {
  computeHardCutSampleIndices,
  renderMasteredProjectAudio48k,
  runSyntheticExportSmokeTest,
} from "../export/exportWorker";
import { exportAnimatedGif } from "../export/gifExporter";
import { convertRgbaToNv12 } from "../export/rgbaToNv12";
import { exportRawStemsZip } from "../export/stemsExporter";
import { createEmptyProject } from "../schema/project";
import { storeAuxiliaryMediaBlob } from "../storage/projectPersistence";

describe("Step 9: Zero-Server Export Pipeline, AVC Patch, GIF/Stems & BYOK AI", () => {
  it("clamps H.264 codec levels across 1080p, 4K, and ultrawide resolutions", () => {
    expect(pickMobileSafeAvcCodec(2048, 1088)).toBe("avc1.64002A");
    expect(pickMobileSafeAvcCodec(1920, 1080)).toBe("avc1.64002A");
    expect(pickMobileSafeAvcCodec(3840, 2160)).toBe("avc1.640033");
    expect(pickMobileSafeAvcCodec(5120, 1440)).toBe("avc1.640034");

    expect(rewriteAvcCodecString("avc1.64003E", 1920, 1080)).toBe("avc1.64002A");
    expect(rewriteAvcCodecString("vp09.00.41.08", 1920, 1080)).toBe("vp09.00.41.08");

    // Verify installAvcLevelClamp patches & restores global VideoEncoder cleanly
    const origGlobal = (globalThis as { VideoEncoder?: unknown }).VideoEncoder;
    const seenCodecs: string[] = [];
    class FakeEncoder {
      configure(cfg: VideoEncoderConfig) {
        seenCodecs.push(cfg.codec);
      }
    }
    (globalThis as { VideoEncoder?: unknown }).VideoEncoder = FakeEncoder;
    const restore = installAvcLevelClamp();
    const enc = new FakeEncoder();
    enc.configure({ codec: "avc1.64003E", width: 1920, height: 1080 });
    expect(seenCodecs[0]).toBe("avc1.64002A");
    restore();
    enc.configure({ codec: "avc1.64003E", width: 1920, height: 1080 });
    expect(seenCodecs[1]).toBe("avc1.64003E");
    (globalThis as { VideoEncoder?: unknown }).VideoEncoder = origGlobal;
  });

  it("binary-patches over-labelled MP4 avcC + SPS level_idc from >0x34 down to 0x2a", () => {
    const buf = new Uint8Array([
      0x00, 0x00, 0x00, 0x20,
      0x61, 0x76, 0x63, 0x43, // "avcC"
      0x01, // configurationVersion
      0x64, // High Profile
      0x00, // profile_compatibility
      0x35, // AVCLevelIndication (> 0x34 -> must patch to 0x2a)
      0xff, // lengthSizeMinusOne
      0xe1, // 1 SPS
      0x00, 0x07, // spsLength = 7
      0x67, 0x64, 0x00, 0x35, 0xac, 0xd9, 0x40, // SPS level_idc = 0x35
      0x01, 0x00, 0x04, 0x68, 0xeb, 0xe3, 0xcb,
    ]);

    const probeBefore = readAvcFromMp4Prefix(buf);
    expect(probeBefore?.level).toBe(0x35);
    expect(shouldPatchAvcLevelForIos(probeBefore)).toBe(true);

    const res = patchMp4AvcLevel(buf);
    expect(res.patched).toBe(true);
    expect(res.originalLevel).toBe(0x35);
    expect(buf[11]).toBe(AVC_LEVEL_MOBILE_SAFE_TARGET);
    expect(buf[19]).toBe(AVC_LEVEL_MOBILE_SAFE_TARGET);
    expect(patchMp4AvcLevel(buf).patched).toBe(false);
  });

  it("computes unified bitrate formula B = W*H*((max(FPS-30,0)*0.6)+30)*bpp & even aspect sizes", () => {
    const b1080Social30 = computeTargetVideoBitrate(1920, 1080, 30, "social");
    expect(b1080Social30).toBe(Math.round(1920 * 1080 * 30 * 0.15));

    const b1080Max60 = computeTargetVideoBitrate(1920, 1080, 60, "maximum");
    expect(b1080Max60).toBe(Math.round(1920 * 1080 * (30 * 0.6 + 30) * 0.3));

    const bPotato = computeTargetVideoBitrate(1280, 720, 30, "potato");
    expect(bPotato).toBe(Math.round(1280 * 720 * 30 * 0.04));

    const dims916 = resolveExportDimensions("9:16", "1080p");
    expect(dims916.width).toBe(1080);
    expect(dims916.height).toBe(1920);
    expect(dims916.width % 2).toBe(0);
    expect(dims916.height % 2).toBe(0);
  });

  it("returns bounded WebCodecs/WASM backpressure profiles & packs RGBA to NV12", () => {
    expect(getWebCodecsEncodeQueueLimit(60, "fast")).toBe(75);
    expect(getWebCodecsEncodeQueueLimit(60, "balanced")).toBe(120);
    expect(getWebCodecsEncodeQueueLimit(60, "quality")).toBe(144);

    const wcHigh = getExportBackpressureProfile({
      encodeBackend: "webcodecs",
      width: 1280,
      height: 720,
      frameRate: 60,
      encodingMode: "balanced",
      hardwareConcurrency: 8,
    });
    expect(wcHigh.maxDecodeQueue).toBe(12);
    expect(wcHigh.maxPendingFrames).toBe(32);

    const wasmLow = getExportBackpressureProfile({
      encodeBackend: "wasm",
      width: 3840,
      height: 2160,
      frameRate: 60,
      hardwareConcurrency: 4,
    });
    expect(wasmLow.maxDecodeQueue).toBe(8);
    expect(wasmLow.maxPendingFrames).toBe(16);

    const rgba = new Uint8ClampedArray(64 * 64 * 4).fill(180);
    const nv12 = convertRgbaToNv12(rgba, 64, 64);
    expect(nv12.byteLength).toBe((64 * 64 * 3) / 2);
  });

  it("encodes valid palette-quantized GIF89a bytes cleanly", async () => {
    const gif = await exportAnimatedGif({
      width: 32,
      height: 32,
      fps: 12,
      durationMs: 400,
      renderRgbaFrame: (_tMs, idx) => {
        const px = new Uint8ClampedArray(32 * 32 * 4);
        for (let i = 0; i < px.length; i += 4) {
          px[i] = (idx * 50) % 255;
          px[i + 1] = 110;
          px[i + 2] = 220;
          px[i + 3] = 255;
        }
        return px;
      },
    });
    expect(gif.frameCount).toBe(5);
    expect(String.fromCharCode(...gif.bytes.slice(0, 6))).toBe("GIF89a");
    expect(gif.blob.size).toBeGreaterThan(200);
  });

  it("packages raw multi-track ZIP stems + subtitles + notes with zero corruption", async () => {
    const project = createEmptyProject("Stems Test");
    const tts = await synthesizePocketTtsVoiceover("Hello DistriDash stems!");
    const backend = await storeAuxiliaryMediaBlob("stem_key_1", tts.wavBlob);
    const built = tts.buildRegionAndAsset("stem_key_1", backend);
    project.assets.push(built.asset);
    project.timeline.audioRegions.push(built.region);
    project.timeline.captionCues = tts.wordCues;
    project.timeline.notes.push({
      id: "note_1",
      timestampMs: 250,
      markdown: "Important feature highlight",
      updatedAt: Date.now(),
    });

    const zipRes = await exportRawStemsZip(project);
    const unpacked = unzipSync(zipRes.bytes);
    expect(unpacked["project.studio.json"]).toBeDefined();
    expect(unpacked["captions.srt"]).toBeDefined();
    expect(unpacked["captions.vtt"]).toBeDefined();
    expect(unpacked["notes.md"]).toBeDefined();
    const stemKey = zipRes.includedFiles.find((f) => f.startsWith("stems/audio-"));
    expect(stemKey).toBeDefined();
    expect(unpacked[stemKey!]!.byteLength).toBe(tts.wavBlob.size);
  });

  it("muxes valid MP4 with mediabunny and patches avcC level cleanly in smoke test", async () => {
    const smoke = await runSyntheticExportSmokeTest({ width: 1920, height: 1080, fps: 30 });
    expect(smoke.mp4Bytes.byteLength).toBeGreaterThan(500);
    // ftyp box signature in first 12 bytes
    expect(String.fromCharCode(...smoke.mp4Bytes.slice(4, 8))).toBe("ftyp");
    expect(smoke.patched).toBe(true);
    expect(smoke.avcLevelAfterPatch).toBe(AVC_LEVEL_MOBILE_SAFE_TARGET);

    const cutIndices = computeHardCutSampleIndices(
      [
        {
          id: "c1",
          assetId: "a1",
          startMs: 0,
          endMs: 1000,
          sourceStartMs: 0,
          sourceEndMs: 1000,
          speed: 1,
          muted: false,
          gain: 1,
          showSourceAudio: true,
        },
        {
          id: "c2",
          assetId: "a1",
          startMs: 1000,
          endMs: 2000,
          sourceStartMs: 2500, // Discontinuous cut join!
          sourceEndMs: 3500,
          speed: 1,
          muted: false,
          gain: 1,
          showSourceAudio: true,
        },
      ],
      48000
    );
    expect(cutIndices).toEqual([48000]);
  });

  it("validates Zod BYOK operations and mutates timeline deterministically (local & LLM fetch)", async () => {
    expect(() =>
      ByokTimelineOperationSchema.parse({
        type: "add_zoom",
        startMs: 0,
        endMs: 1000,
        depth: 99, // Exceeds max 6.0
      })
    ).toThrow();

    const ops = parseLocalByokCommand(
      "zoom 2.5x at 2s, speed 1.5x, aspect 9:16, remove filler words",
      1500,
      6000
    );
    expect(ops.length).toBeGreaterThanOrEqual(4);

    const project = createEmptyProject("AI Demo");
    project.timeline.clipRegions = [
      {
        id: "clip_1",
        assetId: "a1",
        startMs: 0,
        endMs: 6000,
        sourceStartMs: 0,
        sourceEndMs: 6000,
        speed: 1,
        muted: false,
        gain: 1,
        showSourceAudio: true,
      },
    ];
    const log = executeByokOperations(project.timeline, ops, 6000);
    expect(log.length).toBeGreaterThanOrEqual(3);
    expect(project.timeline.appearance.aspectRatio).toBe("9:16");
    expect(project.timeline.zoomRegions.length).toBe(1);
    expect(project.timeline.clipRegions[0]!.speed).toBe(1.5);

    // Mocked OpenAI BYOK JSON tool response execution
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: "Added subtle blur mask",
                  operations: [
                    { type: "add_mask", startMs: 0, endMs: 1200, mode: "blur", cx: 0.3, cy: 0.4 },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 }
      );

    const aiRes = await runByokPrompt({
      provider: "openai",
      apiKey: "sk-test-byok",
      prompt: "Blur the top-left email badge",
      project,
      playheadMs: 500,
      totalDurationMs: 4000,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(aiRes.operations[0]?.type).toBe("add_mask");
  });

  it("synthesizes click Foley audio during offline mixdown only when cursorSoundPack is enabled", async () => {
    const project = createEmptyProject("Foley Mix Test");
    project.cursorSamples = [
      { tMs: 400, x: 0.75, y: 0.5, type: "down", shape: "pointer" },
    ];

    project.timeline.appearance.cursorSoundPack = "off";
    const silent = await renderMasteredProjectAudio48k(project, 1500);
    expect(silent).toBeNull();

    project.timeline.appearance.cursorSoundPack = "mechanical";
    const mixed = await renderMasteredProjectAudio48k(project, 1500);
    expect(mixed).not.toBeNull();
    expect(mixed!.sampleRate).toBe(48000);

    // Expect clear transient energy in right-panned channel near 400ms (sample ~19,200)
    const startIdx = Math.round(0.395 * 48000);
    const endIdx = Math.round(0.46 * 48000);
    let peakR = 0;
    for (let i = startIdx; i < endIdx; i++) {
      peakR = Math.max(peakR, Math.abs(mixed!.right[i] ?? 0));
    }
    expect(peakR).toBeGreaterThan(0.05);
  });
});
