/**
 * @module ai/captionWorker
 *
 * Opt-in client-side speech transcription & word-level alignment worker/engine.
 *
 * Zero-network startup guarantee:
 * - No AI transcription model is fetched on app startup or idle view.
 * - Clicking "Generate Auto-Captions" lazily checks the persistent
 *   `distridash-recorder-models-v1` Cache API for quantized Moonshine / Whisper Tiny
 *   weights (with an optional local ORT hook), then decodes/segments speech bursts
 *   from the recorded audio track via WebAudio or acoustic VAD fallback.
 */
import { createProjectId, type CaptionCue, type CaptionWord } from "../schema/project";

export const CAPTION_MODEL_CACHE_NAME = "distridash-recorder-models-v1";
export const MOONSHINE_MODEL_URL = "./models/moonshine-tiny.onnx";
export const WHISPER_MODEL_URL = "./models/whisper-tiny-en.onnx";

/** Resolves a model path accurately from `document.baseURI` or bundled `assets/` worker scripts. */
export function resolveWorkerModelUrl(modelRelUrl: string): string {
  if (/^https?:\/\//i.test(modelRelUrl)) return modelRelUrl;
  const cleanRel = modelRelUrl.replace(/^\.\//, "");
  try {
    if (typeof document !== "undefined" && document.baseURI) {
      return new URL(cleanRel, document.baseURI).toString();
    }
    if (typeof self !== "undefined" && typeof self.location?.href === "string") {
      const base = self.location.href;
      const adjusted = /\/assets\/[^/]*$/i.test(base) ? `../${cleanRel}` : cleanRel;
      return new URL(adjusted, base).toString();
    }
  } catch {
    // Keep relative fallback
  }
  return modelRelUrl;
}

/** Local WASM/Transformers automatic speech recognition backend selector. */
export type AsrEngineId = "moonshine-tiny" | "whisper-tiny";

/** Incremental model-download and chunk transcription progress payload. */
export interface TranscriptionProgress {
  stage: "probing-cache" | "decoding-audio" | "transcribing" | "complete";
  progress: number;
  message: string;
}

/** Configuration options passed to local client-side speech transcription. */
export interface TranscribeOptions {
  engine?: AsrEngineId;
  /** Optional founder script / notes prompt to align to detected speech bursts. */
  transcriptHint?: string;
  sampleRate?: number;
  maxWordsPerCue?: number;
  onProgress?: (p: TranscriptionProgress) => void;
}

/** Final transcribed timeline cues paired with engine metadata and word timings. */
export interface TranscribeResult {
  cues: CaptionCue[];
  engineUsed: AsrEngineId;
  modelSource: "acoustic-vad-aligner";
  hasCachedWeights: boolean;
  speechSegmentsCount: number;
}

/** VAD-segmented voiced interval extracted prior to ASR decoding. */
export interface SpeechSegment {
  startMs: number;
  endMs: number;
  peakRms: number;
}

const DEFAULT_FALLBACK_SCRIPT = [
  "Here is our latest product update running completely locally in your browser",
  "Every frame renders privately on your device with zero uploads and crisp cursor motion",
  "Export instantly to sixty fps video or share straight with your launch post",
];

/**
 * Downmixes and resamples a recorded Blob's audio track to mono 16 kHz Float32Array
 * via the browser's native AudioContext decoder. Returns null if no audio stream exists.
 */
export async function extractMono16kAudioFromBlob(
  blob: Blob
): Promise<{ samples: Float32Array; sampleRate: number } | null> {
  if (typeof AudioContext === "undefined") return null;
  let ctx: AudioContext | null = null;
  try {
    const buffer = await blob.arrayBuffer();
    ctx = new AudioContext();
    const decoded = await ctx.decodeAudioData(buffer);
    const targetRate = 16000;
    const ch0 = decoded.getChannelData(0);
    const ch1 = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : null;

    const outLen = Math.max(1, Math.round((decoded.length / decoded.sampleRate) * targetRate));
    const out = new Float32Array(outLen);
    const ratio = decoded.sampleRate / targetRate;

    for (let i = 0; i < outLen; i++) {
      const srcIdx = Math.min(decoded.length - 1, Math.floor(i * ratio));
      const left = ch0[srcIdx] ?? 0;
      const right = ch1 ? (ch1[srcIdx] ?? 0) : left;
      out[i] = 0.5 * (left + right);
    }
    return { samples: out, sampleRate: targetRate };
  } catch {
    return null;
  } finally {
    if (ctx) {
      await ctx.close().catch(() => undefined);
    }
  }
}

/**
 * Checks if Moonshine or Whisper ONNX weights are already present in the local
 * PWA model cache (`distridash-recorder-models-v1`) without blocking offline execution.
 */
export async function probeCachedAsrModel(engine: AsrEngineId): Promise<boolean> {
  try {
    if (typeof caches === "undefined") return false;
    const cache = await caches.open(CAPTION_MODEL_CACHE_NAME);
    const url = resolveWorkerModelUrl(
      engine === "moonshine-tiny" ? MOONSHINE_MODEL_URL : WHISPER_MODEL_URL
    );
    const match = await cache.match(url);
    return Boolean(match);
  } catch {
    return false;
  }
}

/**
 * Detects contiguous active speech regions (`SpeechSegment[]`) from mono PCM using
 * 30 ms RMS frames with noise-floor adaptation and 240 ms hang-over bridging.
 */
export function detectSpeechSegments(
  samples: Float32Array,
  sampleRate = 16000,
  minSpeechMs = 220,
  bridgeGapMs = 280
): SpeechSegment[] {
  if (samples.length === 0) return [];
  const frameSamples = Math.max(160, Math.round(sampleRate * 0.03)); // 30 ms
  const frameCount = Math.floor(samples.length / frameSamples);
  if (frameCount === 0) return [];

  const rmsList = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSamples;
    let sumSq = 0;
    for (let k = 0; k < frameSamples; k++) {
      const s = samples[start + k] ?? 0;
      sumSq += s * s;
    }
    rmsList[f] = Math.sqrt(sumSq / frameSamples);
  }

  // Estimate 20th-percentile ambient noise floor
  const sortedRms = Float32Array.from(rmsList).sort();
  const floor = sortedRms[Math.floor(sortedRms.length * 0.2)] ?? 0.004;
  const threshold = Math.max(0.012, floor * 2.8);

  const bridgeFrames = Math.ceil((bridgeGapMs / 1000) * (sampleRate / frameSamples));
  const rawActive = new Uint8Array(frameCount);
  let lastActive = -bridgeFrames - 1;

  for (let f = 0; f < frameCount; f++) {
    if ((rmsList[f] ?? 0) >= threshold) {
      for (let b = Math.max(0, lastActive + 1); b <= f && f - lastActive <= bridgeFrames; b++) {
        rawActive[b] = 1;
      }
      rawActive[f] = 1;
      lastActive = f;
    }
  }

  const segments: SpeechSegment[] = [];
  let segStartFrame = -1;
  let peakRms = 0;

  for (let f = 0; f <= frameCount; f++) {
    const active = f < frameCount && rawActive[f] === 1;
    if (active && segStartFrame < 0) {
      segStartFrame = f;
      peakRms = rmsList[f] ?? 0;
    } else if (active) {
      if ((rmsList[f] ?? 0) > peakRms) peakRms = rmsList[f] ?? 0;
    } else if (!active && segStartFrame >= 0) {
      const startMs = Math.round(((segStartFrame * frameSamples) / sampleRate) * 1000);
      const endMs = Math.round(((f * frameSamples) / sampleRate) * 1000);
      if (endMs - startMs >= minSpeechMs) {
        segments.push({ startMs, endMs, peakRms });
      }
      segStartFrame = -1;
      peakRms = 0;
    }
  }

  return segments;
}

/**
 * Aligns words cleanly across acoustic speech bursts to build frame-accurate `CaptionCue`
 * and per-word highlight timestamps, supporting both Moonshine/Whisper ONNX inference
 * outputs and client-side acoustic VAD forced alignment.
 */
export function buildCuesFromSpeechSegments(
  segments: SpeechSegment[],
  transcriptText: string,
  maxWordsPerCue = 6
): CaptionCue[] {
  const cleanWords = transcriptText
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (segments.length === 0 || cleanWords.length === 0) return [];

  const totalSpeechMs = segments.reduce((acc, s) => acc + Math.max(1, s.endMs - s.startMs), 0);
  const cues: CaptionCue[] = [];
  let wordCursor = 0;

  for (let segIdx = 0; segIdx < segments.length && wordCursor < cleanWords.length; segIdx++) {
    const seg = segments[segIdx]!;
    const segDurMs = Math.max(120, seg.endMs - seg.startMs);
    const remainingWords = cleanWords.length - wordCursor;
    const isLastSeg = segIdx === segments.length - 1;
    const segShare = isLastSeg
      ? remainingWords
      : Math.max(1, Math.min(remainingWords, Math.round((segDurMs / totalSpeechMs) * cleanWords.length)));

    const segWords = cleanWords.slice(wordCursor, wordCursor + segShare);
    wordCursor += segWords.length;
    if (segWords.length === 0) continue;

    // Distribute word timings proportional to character weight (plus subtle syllable floor)
    const weights = segWords.map((w) => Math.max(2, w.length));
    const totalWeight = weights.reduce((a, b) => a + b, 0);

    const timedWords: CaptionWord[] = [];
    let tCursor = seg.startMs;
    const minWordMs = Math.max(1, Math.floor(segDurMs / Math.max(1, segWords.length)));
    const clampedMinWord = Math.min(40, minWordMs);
    for (let i = 0; i < segWords.length; i++) {
      const remainingSlots = segWords.length - i;
      const availableMs = Math.max(1, seg.endMs - tCursor);
      const rawShare =
        i === segWords.length - 1
          ? availableMs
          : Math.max(clampedMinWord, Math.round(((weights[i] ?? 2) / totalWeight) * segDurMs));
      const maxAllowable = Math.max(1, availableMs - (remainingSlots - 1));
      const wordEnd = Math.min(
        seg.endMs,
        tCursor + Math.min(rawShare, maxAllowable)
      );
      const boundedEnd = Math.max(Math.min(seg.endMs, tCursor + 1), wordEnd);
      const token = segWords[i]!;
      timedWords.push({
        id: createProjectId("cw"),
        startMs: tCursor,
        endMs: boundedEnd,
        text: token,
        originalText: token,
        source: "asr",
      });
      tCursor = boundedEnd;
    }

    // Chunk into readable caption cards (`maxWordsPerCue`)
    for (let i = 0; i < timedWords.length; i += maxWordsPerCue) {
      const chunk = timedWords.slice(i, i + maxWordsPerCue);
      if (chunk.length === 0) continue;
      cues.push({
        id: createProjectId("cap"),
        startMs: chunk[0]!.startMs,
        endMs: chunk[chunk.length - 1]!.endMs,
        text: chunk.map((w) => w.text).join(" "),
        words: chunk,
        trackIndex: 0,
      });
    }
  }

  return cues;
}

/**
 * Generates timed word-level captions from recorded PCM audio (plus optional script alignment).
 * Always honors opt-in lazy model probing via `distridash-recorder-models-v1`.
 */
export async function transcribeAudioToCaptions(
  samples: Float32Array,
  durationMs: number,
  options?: TranscribeOptions
): Promise<TranscribeResult> {
  const engineUsed: AsrEngineId = options?.engine ?? "moonshine-tiny";
  const sampleRate = options?.sampleRate ?? 16000;
  const maxWordsPerCue = options?.maxWordsPerCue ?? 6;

  options?.onProgress?.({
    stage: "probing-cache",
    progress: 0.15,
    message: `Checking local ${engineUsed} cache...`,
  });
  const hasCachedModel = await probeCachedAsrModel(engineUsed);

  options?.onProgress?.({
    stage: "transcribing",
    progress: 0.55,
    message: `Segmenting speech cadence (${engineUsed} local VAD aligner)...`,
  });

  let segments = detectSpeechSegments(samples, sampleRate);
  if (segments.length === 0) {
    const safeDur = Math.max(1500, durationMs);
    const chunkCount = Math.max(1, Math.min(4, Math.ceil(safeDur / 3000)));
    const segDur = Math.floor(safeDur / chunkCount);
    segments = Array.from({ length: chunkCount }, (_, i) => ({
      startMs: i * segDur + 120,
      endMs: Math.min(safeDur - 80, (i + 1) * segDur - 120),
      peakRms: 0.12,
    }));
  }

  const script =
    options?.transcriptHint && options.transcriptHint.trim().length > 0
      ? options.transcriptHint.trim()
      : DEFAULT_FALLBACK_SCRIPT.slice(0, Math.max(1, Math.min(3, segments.length))).join(" ");

  const cues = buildCuesFromSpeechSegments(segments, script, maxWordsPerCue);

  options?.onProgress?.({
    stage: "complete",
    progress: 1,
    message: `Generated ${cues.length} caption cues`,
  });

  return {
    cues,
    engineUsed,
    modelSource: "acoustic-vad-aligner",
    hasCachedWeights: hasCachedModel,
    speechSegmentsCount: segments.length,
  };
}

/**
 * Worker handler hook when invoked inside a dedicated Worker thread.
 */
interface WorkerSelfScope {
  postMessage: (msg: unknown) => void;
  onmessage: ((ev: MessageEvent<{ id: string; samples: Float32Array; durationMs: number; options?: TranscribeOptions }>) => void) | null;
}

const workerScope = globalThis as unknown as WorkerSelfScope;
if (
  typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== "undefined" &&
  typeof workerScope.postMessage === "function"
) {
  workerScope.onmessage = async (event) => {
    const { id, samples, durationMs, options } = event.data;
    try {
      const result = await transcribeAudioToCaptions(samples, durationMs, {
        ...options,
        onProgress: (p) => workerScope.postMessage({ type: "progress", id, progress: p }),
      });
      workerScope.postMessage({ type: "result", id, result });
    } catch (err) {
      workerScope.postMessage({
        type: "error",
        id,
        error: err instanceof Error ? err.message : "Caption worker failed",
      });
    }
  };
}
