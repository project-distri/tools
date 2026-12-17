/**
 * @module tests/capturePipeline
 * Unit tests covering zero-sink audio mixer configuration and bounded track chunk spooling.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUDIO_COMPRESSOR_CONFIG,
  createNoSinkAudioContext,
} from "../capture/audioMixer";
import {
  attachRecorderChunkPipeline,
  createTrackChunkSink,
  type RecorderLike,
  type SpoolLike,
} from "../capture/chunkSink";
import {
  acquireDisplayStream,
  getMediaRecorderOptions,
  isUserCancellationError,
  KEYFRAME_INTERVAL_MS,
  selectRecordingPipelineFromSupport,
} from "../capture/displayCapture";
import { formatStopwatch } from "../capture/documentPip";
import { resolveCameraBubbleRadius } from "../capture/instantCompositor";
import {
  computeCountdownSchedule,
  COUNTDOWN_FADE_MS,
  COUNTDOWN_REMOVE_LEAD_MS,
} from "../components/CountdownOverlay";

describe("Step 3: Capture Ladder, Bluetooth-Safe Audio & Chunk Durability", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("retries down 3-tier constraint ladder cleanly on synchronous incompatibilities", async () => {
    const fakeStream = {
      getTracks: () => [],
      getVideoTracks: () => [],
      getAudioTracks: () => [],
    } as unknown as MediaStream;

    let attempts = 0;
    let fallbackTriggered = false;
    const getDisplayMediaFn = vi.fn(() => {
      attempts += 1;
      if (attempts <= 2) {
        return Promise.reject(new DOMException("audio constraint unsupported", "OverconstrainedError"));
      }
      return Promise.resolve(fakeStream);
    });

    const stream = await acquireDisplayStream({
      target: "screen",
      includeSystemAudio: true,
      onSystemAudioFallback: () => {
        fallbackTriggered = true;
      },
      getDisplayMediaFn,
    });

    expect(stream).toBe(fakeStream);
    expect(attempts).toBe(3);
    expect(fallbackTriggered).toBe(true);
    expect(getDisplayMediaFn.mock.calls[2]?.[0]).toMatchObject({ audio: false });
  });

  it("aborts without opening a phantom second picker when user async-cancels dialog", async () => {
    const getDisplayMediaFn = vi.fn(() => {
      return new Promise<MediaStream>((_resolve, reject) => {
        setTimeout(() => {
          reject(new DOMException("Permission denied by user", "NotAllowedError"));
        }, 25);
      });
    });

    const promise = acquireDisplayStream({
      target: "window",
      includeSystemAudio: true,
      getDisplayMediaFn,
    });
    const caughtPromise = promise.catch((err) => err);

    await vi.advanceTimersByTimeAsync(30);
    const err = await caughtPromise;
    expect(isUserCancellationError(err)).toBe(true);
    expect(getDisplayMediaFn).toHaveBeenCalledTimes(1);
  });

  it("negotiates codecs reliably and enforces 2000 ms keyframe interval", () => {
    const selected = selectRecordingPipelineFromSupport(
      true,
      (mime) => mime === "video/webm;codecs=vp8,opus" || mime === "video/webm"
    );
    expect(selected).toMatchObject({
      container: "webm",
      mimeType: "video/webm;codecs=vp8,opus",
      videoCodec: "vp8",
      audioCodec: "opus",
    });

    const mp4Preferred = selectRecordingPipelineFromSupport(
      true,
      (mime) => mime.startsWith("video/mp4") || mime === "video/webm",
      "mp4"
    );
    expect(mp4Preferred?.container).toBe("mp4");
    expect(mp4Preferred?.audioCodec).toBe("aac");

    const opts = getMediaRecorderOptions("video/webm;codecs=vp9,opus");
    expect(opts.videoKeyFrameIntervalDuration).toBe(KEYFRAME_INTERVAL_MS);
    expect(opts.videoKeyFrameIntervalDuration).toBe(2000);
  });

  it("initializes AudioContext with sinkId: none and falls back gracefully on unsupported engines", () => {
    const seenOptions: unknown[] = [];
    class ModernAudioContext {
      constructor(opts?: Record<string, unknown>) {
        seenOptions.push(opts);
      }
    }
    const modern = createNoSinkAudioContext(ModernAudioContext as never);
    expect(modern.sinkNoneSupported).toBe(true);
    expect(seenOptions[0]).toEqual({ sinkId: { type: "none" } });

    class LegacyAudioContext {
      constructor(opts?: Record<string, unknown>) {
        if (opts && "sinkId" in opts) {
          throw new TypeError("sinkId object unsupported");
        }
      }
    }
    const fallback = createNoSinkAudioContext(LegacyAudioContext as never);
    expect(fallback.sinkNoneSupported).toBe(false);
    expect(AUDIO_COMPRESSOR_CONFIG).toEqual({
      threshold: -3,
      knee: 2,
      ratio: 20,
      attack: 0.002,
      release: 0.05,
    });
  });

  it("serializes out-of-order chunk writes via writeChain and runs 15s heartbeat touches", async () => {
    const writtenOrder: string[] = [];
    let touchCount = 0;

    const fakeSpool: SpoolLike = {
      sessionId: "spool_test_1",
      async appendChunk(chunk) {
        const text = await chunk.text();
        // Make chunk 1 intentionally slower than chunk 2 to prove writeChain strictly serializes writes
        const delayMs = text === "chunk-1" ? 40 : 5;
        await new Promise((r) => setTimeout(r, delayMs));
        writtenOrder.push(text);
      },
      async touch() {
        touchCount += 1;
      },
      async flush() {
        return;
      },
      async toBlob() {
        return new Blob(writtenOrder, { type: "video/webm" });
      },
      async dispose() {
        return;
      },
    };

    const sink = await createTrackChunkSink({
      entryKey: "test-track.webm",
      mimeType: "video/webm",
      heartbeatIntervalMs: 15_000,
      spoolFactory: async () => fakeSpool,
    });

    const p1 = sink.appendChunk(new Blob(["chunk-1"]));
    const p2 = sink.appendChunk(new Blob(["chunk-2"]));
    await vi.advanceTimersByTimeAsync(100);
    await Promise.all([p1, p2]);

    expect(writtenOrder).toEqual(["chunk-1", "chunk-2"]);

    // Verify 15s pause-safe liveness heartbeat ticks repeatedly before finalize()
    await vi.advanceTimersByTimeAsync(45_000);
    expect(touchCount).toBe(3);

    const out = await sink.finalize();
    expect(out.storageBackend).toBe("idb-spool");
    expect(out.storageKey).toBe("spool_test_1");

    // Verify heartbeat stops completely after finalize()
    await vi.advanceTimersByTimeAsync(30_000);
    expect(touchCount).toBe(3);
  });

  it("switches to manual requestData() polling when timeslice emits no chunks within 3s guard", async () => {
    const requestData = vi.fn();
    let currentState: RecordingState = "inactive";
    const fakeRecorder: RecorderLike = {
      get state() {
        return currentState;
      },
      ondataavailable: null,
      onstop: null,
      onerror: null,
      start: () => {
        currentState = "recording";
      },
      stop: () => {
        currentState = "inactive";
        fakeRecorder.onstop?.({} as Event);
      },
      pause: () => {
        currentState = "paused";
      },
      resume: () => {
        currentState = "recording";
      },
      requestData: () => {
        requestData();
        fakeRecorder.ondataavailable?.({ data: new Blob(["manual-chunk"]) } as BlobEvent);
      },
    };

    const sink = await createTrackChunkSink({
      entryKey: "guard-test.webm",
      mimeType: "video/webm",
      heartbeatIntervalMs: 60_000,
    });

    const pipeline = attachRecorderChunkPipeline({
      recorder: fakeRecorder,
      sink,
      timesliceMs: 1000,
      guardMs: 3000,
    });

    pipeline.start();
    expect(pipeline.getMode()).toBe("timeslice");

    await vi.advanceTimersByTimeAsync(3100);
    expect(pipeline.getMode()).toBe("manual");
    expect(requestData).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2000);
    expect(requestData.mock.calls.length).toBeGreaterThanOrEqual(3);

    const drained = await pipeline.stopAndDrain();
    await sink.finalize();
    expect(drained.sizeBytes).toBeGreaterThan(0);
  });

  it("computes 140 ms countdown unmount lead, camera bubble radii, and PiP stopwatch formatting", () => {
    const schedule = computeCountdownSchedule(3);
    expect(schedule.totalDurationMs).toBe(3000);
    expect(schedule.unmountMs).toBe(3000 - COUNTDOWN_REMOVE_LEAD_MS);
    expect(schedule.fadeStartMs).toBe(schedule.unmountMs - COUNTDOWN_FADE_MS);

    expect(resolveCameraBubbleRadius("circle", 200)).toBe(100);
    expect(resolveCameraBubbleRadius("squircle", 200)).toBe(56);
    expect(resolveCameraBubbleRadius("rect", 200)).toBe(10);

    expect(formatStopwatch(0)).toBe("00:00");
    expect(formatStopwatch(65_000)).toBe("01:05");
    expect(formatStopwatch(3_723_000)).toBe("1:02:03");
  });

  it("prioritizes low-latency real-time H.264/VP8 over software VP9 and preserves high bitrate scaling", () => {
    const selected = selectRecordingPipelineFromSupport(
      true,
      (mime) =>
        mime === "video/webm;codecs=vp9,opus" ||
        mime === "video/webm;codecs=h264,opus" ||
        mime === "video/webm"
    );
    expect(selected?.videoCodec).toBe("h264");

    const opts60 = getMediaRecorderOptions("video/webm;codecs=h264,opus", {
      getVideoTracks: () => [
        { getSettings: () => ({ width: 1920, height: 1080, frameRate: 60 }) },
      ],
    } as unknown as MediaStream);
    expect(opts60.videoBitsPerSecond).toBeGreaterThanOrEqual(18_000_000);
  });
});
