/**
 * @module tests/wave3MediumFixes
 * Regression suite verifying Wave 3 [MEDIUM] fixes across Shards 1–5:
 * capture fallbacks, OPFS overwrite collisions, 3D cursor/chrome geometry, spring/matte guards,
 * trailing-clip audio rippling, trim bounds without sourceMaxMs, PWA scope resolution, 4x true-peak
 * limiting, honest AI model reporting, 4K AVC patching, GIF transparency, and atomic audio undo.
 */
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { parseLocalByokCommand } from "../ai/byokAssistant";
import {
  buildCuesFromSpeechSegments,
  resolveWorkerModelUrl,
  transcribeAudioToCaptions,
} from "../ai/captionWorker";
import { synthesizePocketTtsVoiceover } from "../ai/pocketTtsWorker";
import {
  applyTruePeakLimiterInPlace,
  measureTruePeakLinear,
  TRUE_PEAK_CEILING_LINEAR,
} from "../audio/dsp/loudness";
import { applyColorGuidedFilter } from "../camera-ai/guidedMatteCpu";
import { MaskRefiner } from "../camera-ai/maskRefinement";
import { createMediaRecorderWithFallback } from "../capture/displayCapture";
import { convertExtensionMasksToMaskRegions } from "../capture/extensionBridge";
import { getCursorHotspotNormalized } from "../compositor/webgl/overlayRenderer";
import { patchAvcDecoderConfigRecord, patchMp4AvcLevel } from "../export/backpressure";
import { exportAnimatedGif } from "../export/gifExporter";
import { SpringMassDamperSimulation } from "../physics/springMassDamper";
import { classifyCacheAsset, resolveStudioSwScriptAndScope } from "../pwa/pwaUtils";
import { createEmptyProject } from "../schema/project";
import { rippleRegionAnchors, trimClipEdgeAndPack } from "../schema/spanMath";
import { streamBlobToOpfsDir, type OpfsDirectoryLike, type OpfsFileHandleLike } from "../storage/opfsSourceCache";
import { useProjectStore } from "../store/useProjectStore";

describe("Wave 3 MEDIUM Bug Fixes Regression Suite", () => {
  beforeEach(() => {
    useProjectStore.getState().newEmptyProject("Wave 3 Verification");
  });

  it("handles NaN durationMs in extension masks, degrades MediaRecorder options, and avoids OPFS same-size collisions", async () => {
    const masks = convertExtensionMasksToMaskRegions([{ x: 0.1, y: 0.2, w: 0.3, h: 0.2 }], Number.NaN);
    expect(masks[0]?.endMs).toBe(1000);
    expect(Number.isFinite(masks[0]?.endMs)).toBe(true);

    const seenOpts: Array<Record<string, unknown> | undefined> = [];
    class FlakyRecorder {
      constructor(_stream: MediaStream, opts?: Record<string, unknown>) {
        seenOpts.push(opts);
        if (opts && "videoKeyFrameIntervalDuration" in opts) {
          throw new DOMException("Unsupported keyframe interval", "NotSupportedError");
        }
        if (opts && "audioBitsPerSecond" in opts) {
          throw new DOMException("Unsupported audio bitrate", "NotSupportedError");
        }
      }
    }
    const rec = createMediaRecorderWithFallback(
      { getVideoTracks: () => [] } as unknown as MediaStream,
      "video/webm;codecs=vp9,opus",
      FlakyRecorder as unknown as typeof MediaRecorder
    );
    expect(rec).toBeInstanceOf(FlakyRecorder);
    expect(seenOpts.length).toBe(3);

    // Same-size OPFS key collision must overwrite instead of serving stale bytes by default
    const store = new Map<string, Uint8Array>();
    const makeHandle = (name: string): OpfsFileHandleLike => ({
      name,
      async getFile() {
        const bytes = store.get(name) ?? new Uint8Array(0);
        return new File([bytes.slice().buffer], name);
      },
      async createWritable() {
        const chunks: Uint8Array[] = [];
        return {
          async write(data: Uint8Array | BufferSource) {
            chunks.push(data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data.byteLength));
          },
          async close() {
            const total = chunks.reduce((s, c) => s + c.byteLength, 0);
            const merged = new Uint8Array(total);
            let off = 0;
            for (const c of chunks) {
              merged.set(c, off);
              off += c.byteLength;
            }
            store.set(name, merged);
          },
          async abort() {
            chunks.length = 0;
          },
        };
      },
    });
    const fakeDir: OpfsDirectoryLike = {
      async getFileHandle(name) {
        return makeHandle(name);
      },
      async removeEntry(name) {
        store.delete(name);
      },
      async *keys() {
        for (const k of store.keys()) yield k;
      },
    };
    store.set("same.bin", new Uint8Array([1, 2, 3, 4]));
    const updatedFile = await streamBlobToOpfsDir(
      fakeDir,
      "same.bin",
      new Blob([new Uint8Array([9, 8, 7, 6])])
    );
    expect(Array.from(new Uint8Array(await updatedFile.arrayBuffer()))).toEqual([9, 8, 7, 6]);
  });

  it("centers text/crosshair hotspots and guards NaN/Infinity matte/spring inputs", () => {
    expect(getCursorHotspotNormalized("text")).toEqual([0.5, 0.5]);
    expect(getCursorHotspotNormalized("crosshair")).toEqual([0.5, 0.5]);
    expect(getCursorHotspotNormalized("pointer")).toEqual([0.22, 0.12]);

    const invalidGuided = applyColorGuidedFilter(new Uint8Array(16), new Float32Array(4), Number.NaN, 2);
    expect(invalidGuided.length).toBe(0);

    const refiner = new MaskRefiner(Number.NaN, -4);
    expect(refiner.width).toBe(1);
    expect(refiner.height).toBe(1);

    const spring = new SpringMassDamperSimulation({ tension: 220, mass: 1, friction: 24 });
    spring.setTargetPosition({ x: 0.75, y: 0.25 });
    const snapped = spring.run(Infinity);
    expect(snapped).toEqual({ x: 0.75, y: 0.25 });
    const afterNan = spring.run(Number.NaN);
    expect(Number.isFinite(afterNan.x)).toBe(true);
    expect(Number.isFinite(afterNan.y)).toBe(true);
  });

  it("fixes trailing audio rippling, unset sourceMaxMs trim, clone isolation, and PWA scope without trailing slash", () => {
    const beforeClips = [
      { id: "c1", assetId: "a1", startMs: 0, endMs: 5000, sourceStartMs: 0, sourceEndMs: 5000, speed: 1 },
      { id: "c2", assetId: "a1", startMs: 5000, endMs: 10000, sourceStartMs: 5000, sourceEndMs: 10000, speed: 1 },
    ];
    const afterDeleteTail = [beforeClips[0]!];
    const rippled = rippleRegionAnchors(
      [
        { id: "bg", startMs: 0, endMs: 9000 },
        { id: "tail", startMs: 6500, endMs: 8500 },
      ],
      beforeClips,
      afterDeleteTail
    );
    expect(rippled).toEqual([{ id: "bg", startMs: 0, endMs: 5000 }]);

    // Unset sourceMaxMs allows right-edge extension beyond previous endMs
    const extended = trimClipEdgeAndPack(
      [{ id: "c1", assetId: "a1", startMs: 0, endMs: 3000, sourceStartMs: 0, sourceEndMs: 3000, speed: 1 }],
      "c1",
      "right",
      5000
    );
    expect(extended[0]!.endMs).toBe(5000);
    expect(extended[0]!.sourceEndMs).toBe(5000);

    // Mutating returned mask quad must not mutate Zustand state
    const createdMask = useProjectStore.getState().addMaskRegion({ startMs: 100, endMs: 1200 });
    createdMask.quad[0]!.x = 0.99;
    expect(useProjectStore.getState().project.timeline.maskRegions[0]!.quad[0]!.x).toBe(0.35);

    const swResolved = resolveStudioSwScriptAndScope("https://distridash.com/tools/screen-recorder-studio");
    expect(swResolved.scriptUrl).toBe("https://distridash.com/tools/screen-recorder-studio/sw.js");
    expect(swResolved.scopeUrl).toBe("https://distridash.com/tools/screen-recorder-studio/");
    expect(classifyCacheAsset("https://evil-huggingface.co/m.onnx", "https://distridash.com")).toBe(
      "model-cache-first"
    ); // matched by .onnx; verify non-model host fails:
    expect(classifyCacheAsset("https://evil-huggingface.co/page", "https://distridash.com")).toBe(
      "external-passthrough"
    );
  });

  it("enforces 4x inter-sample peak limiting, bounded caption word timings, 4K AVC levels, and transparent GIF export", async () => {
    // 1) Parse BYOK endMs clamped cleanly <= totalDurationMs
    const ops = parseLocalByokCommand("zoom 2x at 5s", 0, 6000);
    const zoomOp = ops.find((o) => o.type === "add_zoom");
    expect(zoomOp).toBeDefined();
    if (zoomOp?.type === "add_zoom") {
      expect(zoomOp.endMs).toBe(6000);
    }

    // 2) Worst-case phase-shifted hot signal creating >0 dBTP inter-sample peaks must be clamped <= -2 dBTP
    const sr = 48000;
    const len = 4800;
    const sig = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      // Near Nyquist / quarter-Nyquist alternating impulse envelope producing large cubic inter-sample overshoot
      sig[i] = Math.sin((Math.PI * 0.5) * i + Math.PI * 0.25) * 1.45;
    }
    applyTruePeakLimiterInPlace([sig], sr, TRUE_PEAK_CEILING_LINEAR);
    const postTruePeak = measureTruePeakLinear([sig]);
    expect(postTruePeak).toBeLessThanOrEqual(TRUE_PEAK_CEILING_LINEAR + 0.002);

    // 3) Caption words never overflow short segment endMs & report honest heuristic modelSource
    const shortCues = buildCuesFromSpeechSegments(
      [{ startMs: 100, endMs: 190, peakRms: 0.2 }],
      "one two three four five six"
    );
    for (const cue of shortCues) {
      expect(cue.endMs).toBeLessThanOrEqual(190);
      for (const w of cue.words) {
        expect(w.endMs).toBeLessThanOrEqual(190);
      }
    }
    const asrRes = await transcribeAudioToCaptions(new Float32Array(1600), 1000, {
      transcriptHint: "Local check",
    });
    expect(asrRes.modelSource).toBe("acoustic-vad-aligner");
    const ttsRes = await synthesizePocketTtsVoiceover("Hello local studio.");
    expect(ttsRes.modelSource).toBe("local-formant-synth");
    expect(resolveWorkerModelUrl("./models/moonshine-tiny.onnx")).toContain("models/moonshine-tiny.onnx");

    // 4) 4K H.264 decoderConfig & avcC keep Level 5.1 (0x33) instead of clamping down to L4.2 (0x2a)
    const rec4k = new Uint8Array([
      0x01, 0x64, 0x00, 0x3e, 0xff, 0xe1, 0x00, 0x07,
      0x67, 0x64, 0x00, 0x3e, 0xac, 0xd9, 0x40,
    ]);
    const patch4k = patchAvcDecoderConfigRecord(rec4k, { width: 3840, height: 2160 });
    expect(patch4k.patched).toBe(true);
    expect(rec4k[3]).toBe(0x33);

    const avccBox4k = new Uint8Array([0x00, 0x00, 0x61, 0x76, 0x63, 0x43, ...rec4k]);
    avccBox4k[9] = 0x3e;
    const mp44k = patchMp4AvcLevel(avccBox4k, { width: 3840, height: 2160 });
    expect(mp44k.patched).toBe(true);
    expect(avccBox4k[9]).toBe(0x33);

    // 5) Transparent GIF frames enable Graphics Control Extension transparent flag without crashing
    const gif = await exportAnimatedGif({
      width: 16,
      height: 16,
      fps: 10,
      durationMs: 300,
      transparent: true,
      renderRgbaFrame: () => {
        const px = new Uint8ClampedArray(16 * 16 * 4);
        // Half transparent border, half solid purple center
        for (let y = 4; y < 12; y++) {
          for (let x = 4; x < 12; x++) {
            const off = (y * 16 + x) * 4;
            px[off] = 99;
            px[off + 1] = 102;
            px[off + 2] = 241;
            px[off + 3] = 255;
          }
        }
        return px;
      },
    });
    expect(String.fromCharCode(...gif.bytes.slice(0, 6))).toBe("GIF89a");
    // Graphic Control Extension introducer `0x21 0xF9` with packed transparency bit `0x01`
    let hasTransparentGce = false;
    for (let i = 0; i + 4 < gif.bytes.length; i++) {
      if (gif.bytes[i] === 0x21 && gif.bytes[i + 1] === 0xf9 && (gif.bytes[i + 3]! & 0x01) === 1) {
        hasTransparentGce = true;
        break;
      }
    }
    expect(hasTransparentGce).toBe(true);
  });

  it("reverts imported audio asset and region atomically on Undo and hardens UI responsive & passive wheel handlers", () => {
    const store = useProjectStore.getState();
    store.addAudioAssetAndRegion(
      {
        id: "aud_asset_1",
        name: "music.wav",
        kind: "audio",
        mimeType: "audio/wav",
        storageBackend: "memory",
        storageKey: "mem_aud_1",
        sizeBytes: 1200,
        durationMs: 4000,
        width: 0,
        height: 0,
        fps: 0,
        createdAt: 1,
      },
      {
        id: "aud_reg_1",
        assetId: "aud_asset_1",
        label: "Bed",
        kind: "music",
        startMs: 0,
        endMs: 4000,
        sourceStartMs: 0,
        gain: 0.5,
        fadeInMs: 100,
        fadeOutMs: 100,
        duckUnderSpeech: true,
      }
    );

    expect(useProjectStore.getState().project.assets).toHaveLength(1);
    expect(useProjectStore.getState().project.timeline.audioRegions).toHaveLength(1);

    expect(useProjectStore.getState().undo()).toBe(true);
    expect(useProjectStore.getState().project.assets).toHaveLength(0);
    expect(useProjectStore.getState().project.timeline.audioRegions).toHaveLength(0);

    expect(useProjectStore.getState().redo()).toBe(true);
    expect(useProjectStore.getState().project.assets).toHaveLength(1);
    expect(useProjectStore.getState().project.timeline.audioRegions).toHaveLength(1);

    const timelineSrc = fs.readFileSync(
      path.resolve(__dirname, "../components/timeline/TimelinePanel.tsx"),
      "utf8"
    );
    expect(timelineSrc).toContain("passive: false");
    expect(timelineSrc).not.toContain('height: "260px"');

    const cssSrc = fs.readFileSync(path.resolve(__dirname, "../styles/studio.css"), "utf8");
    expect(cssSrc).toContain("@media (max-width: 480px)");
  });
});
