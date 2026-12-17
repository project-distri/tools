/**
 * @module export/exportWorker
 *
 * Offline Multi-Backend Exporter (`MP4 / H.264`, `WebM / VP9`, `GIF`, `Raw Stems ZIP`).
 *
 * Combines:
 * - Adaptive queue backpressure (`getExportBackpressureProfile`) keeping WebCodecs
 *   `encodeQueueSize` bounded so long 4K60 renders stay zero-OOM.
 * - Unified bitrate targeting (`computeTargetVideoBitrate`) with 2-second keyframe GOP.
 * - Chromium/iOS H.264 AVC Level clamping (`installAvcLevelClamp` + binary `patchMp4AvcLevel`).
 * - Direct `StreamTarget` streaming into `FileSystemWritableFileStream` (`showSaveFilePicker`)
 *   OR safe in-memory `BufferTarget` fallback.
 * - Full offline audio mixdown: WSOLA time-stretch, 240-sample cut crossfades, 5-band Float64
 *   Voice EQ, mouth de-clicker, RNNoise denoiser, `-10 dB` music ducking, and BS.1770
 *   `-16 LUFS` / `-2 dBTP` brickwall mastering.
 */
import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  WebMOutputFormat,
  type StreamTargetChunk,
} from "mediabunny";
import { renderBurnedCaptionOverlay } from "../ai/captionRenderer";
import {
  applyJoinFadesInPlace,
  applyMusicDuckingToPlanar,
  JOIN_FADE_SAMPLES,
  normalizeAndLimitAudio,
} from "../audio/dsp/loudness";
import { stretchPlanarAudio } from "../audio/dsp/timeStretch";
import {
  applyVoiceTonePreset,
  declickPlanarAudio,
  denoisePlanarAudioWithFrames,
  loadRnnoiseDenoiserOnDemand,
} from "../audio/dsp/voiceEnhance";
import {
  extractClickSoundTriggers,
  mixInputTriggersIntoStereoBuffer,
} from "../audio/inputSounds";
import {
  computeAudioRegionEnvelopeGain,
  resolveClipSourceTimeSec,
} from "../audio/useAudioPreviewSync";
import { WebcamCutoutProcessor } from "../camera-ai/webcamEffectProcessor";
import { WebglFallbackCompositor } from "../compositor/webgl/WebglFallbackCompositor";
import { CursorTimeline } from "../physics/cursorPipeline";
import { ZoomTransformTimeline } from "../physics/cameraMath";
import { resolveCameraSpringConfig } from "../physics/springMassDamper";
import type { ClipRegion, StudioProject } from "../schema/project";
import { resolveProjectMediaBlob } from "../storage/projectPersistence";
import {
  computeTargetVideoBitrate,
  getExportBackpressureProfile,
  getWebCodecsKeyFrameInterval,
  installAvcLevelClamp,
  patchAvcDecoderConfigRecord,
  patchMp4AvcLevel,
  pickMobileSafeAvcCodec,
  probeExportCodecCapabilities,
  resolveExportDimensions,
  type ExportEncodingMode,
  type ExportQualityPreset,
} from "./backpressure";
import { exportAnimatedGif } from "./gifExporter";
import { convertRgbaToNv12 } from "./rgbaToNv12";
import { exportRawStemsZip } from "./stemsExporter";

/** Supported container/codec targets for local compositor export. */
export type ExportFormat = "mp4" | "webm" | "gif" | "stems";
/** Preset output resolution tiers (`"source"`, `"720p"`, `"1080p"`, `"4k"`). */
export type ExportResolutionPreset = "720p" | "1080p" | "4k";

/** Full project, quality, audio-mastering, and progress callback options for `exportStudioMedia`. */
export interface ExportMediaOptions {
  format: ExportFormat;
  resolution?: ExportResolutionPreset;
  fps?: number;
  quality?: ExportQualityPreset;
  encodingMode?: ExportEncodingMode;
  useNv12Pack?: boolean;
  /** Optional `FileSystemFileHandle` from `showSaveFilePicker()` for zero-RAM streaming. */
  saveFileHandle?: {
    name?: string;
    createWritable: () => Promise<{
      write: (data: { type: "write"; position: number; data: Uint8Array } | Uint8Array) => Promise<void>;
      close: () => Promise<void>;
      abort?: () => Promise<void>;
    }>;
  } | null;
  onProgress?: (fraction: number, status: string) => void;
  isCancelled?: () => boolean;
}

/** Final encoded media Blob paired with measured export telemetry and timings. */
export interface ExportMediaResult {
  format: ExportFormat;
  mimeType: string;
  codecSummary: string;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  bytesWritten: number;
  streamedToDisk: boolean;
  fileName: string;
  avcPatched: boolean;
  outputLufs: number | null;
  blob: Blob | null;
}

const yieldMacrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function sanitizeTitleForFilename(title: string): string {
  return (
    title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "distridash-recording"
  );
}

/**
 * Computes hard-cut timeline sample indices where adjacent `ClipRegion`s are NOT
 * source-contiguous (so export applies `240`-sample raised-cosine fades).
 */
export function computeHardCutSampleIndices(
  clips: ClipRegion[],
  sampleRate = 48000
): number[] {
  if (clips.length < 2) return [];
  const joins: number[] = [];
  for (let i = 1; i < clips.length; i++) {
    const prev = clips[i - 1]!;
    const cur = clips[i]!;
    const prevEndSrc = prev.sourceEndMs ?? (prev.sourceStartMs ?? prev.startMs) + (prev.endMs - prev.startMs) * prev.speed;
    const curStartSrc = cur.sourceStartMs ?? cur.startMs;
    const continuous =
      prev.assetId === cur.assetId && Math.abs(prevEndSrc - curStartSrc) <= 25;
    if (!continuous) {
      joins.push(Math.round((cur.startMs / 1000) * sampleRate));
    }
  }
  return joins;
}

async function decodeBlobStereo48k(
  blob: Blob,
  sampleRate = 48000
): Promise<[Float32Array, Float32Array] | null> {
  if (typeof AudioContext === "undefined") return null;
  let ctx: AudioContext | null = null;
  try {
    const ab = await blob.arrayBuffer();
    ctx = new AudioContext();
    const decoded = await ctx.decodeAudioData(ab);
    const outLen = Math.max(1, Math.round((decoded.length / decoded.sampleRate) * sampleRate));
    const left = new Float32Array(outLen);
    const right = new Float32Array(outLen);
    const srcL = decoded.getChannelData(0);
    const srcR = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : srcL;
    const ratio = decoded.sampleRate / sampleRate;
    for (let i = 0; i < outLen; i++) {
      const idx = Math.min(decoded.length - 1, Math.floor(i * ratio));
      left[i] = srcL[idx] ?? 0;
      right[i] = srcR[idx] ?? 0;
    }
    return [left, right];
  } catch {
    return null;
  } finally {
    await ctx?.close().catch(() => undefined);
  }
}

/**
 * Renders and masters the offline stereo 48 kHz soundtrack across clips, WSOLA speed
 * changes, hard-cut crossfades, Voice EQ, RNNoise, music ducking, and -16 LUFS / -2 dBTP.
 */
export async function renderMasteredProjectAudio48k(
  project: StudioProject,
  durationMs: number,
  options?: { isCancelled?: () => boolean }
): Promise<{ left: Float32Array; right: Float32Array; sampleRate: number; outputLufs: number } | null> {
  const checkCancelled = () => {
    if (options?.isCancelled?.()) {
      throw new Error("Export cancelled");
    }
  };
  checkCancelled();
  const sampleRate = 48000;
  const totalSamples = Math.max(1, Math.round((durationMs / 1000) * sampleRate));
  const assetsById = new Map(project.assets.map((a) => [a.id, a]));

  const voiceL = new Float32Array(totalSamples);
  const voiceR = new Float32Array(totalSamples);
  const musicL = new Float32Array(totalSamples);
  const musicR = new Float32Array(totalSamples);
  const otherL = new Float32Array(totalSamples);
  const otherR = new Float32Array(totalSamples);

  let anyAudioPresent = false;
  const decodedCache = new Map<string, [Float32Array, Float32Array] | null>();

  const getDecoded = async (assetId: string) => {
    if (decodedCache.has(assetId)) return decodedCache.get(assetId) ?? null;
    const asset = assetsById.get(assetId);
    if (!asset) {
      decodedCache.set(assetId, null);
      return null;
    }
    const blob = await resolveProjectMediaBlob(asset);
    const pcm = blob ? await decodeBlobStereo48k(blob, sampleRate) : null;
    decodedCache.set(assetId, pcm);
    return pcm;
  };

  // 1. Assemble primary ClipRegions with WSOLA speed stretch
  for (const clip of project.timeline.clipRegions) {
    checkCancelled();
    if (clip.muted || !clip.showSourceAudio || clip.gain <= 0) continue;
    const decoded = await getDecoded(clip.assetId);
    if (!decoded) continue;

    const srcStartMs = clip.sourceStartMs ?? clip.startMs;
    const srcSpanMs = (clip.endMs - clip.startMs) * clip.speed;
    const sIdx = Math.max(0, Math.round((srcStartMs / 1000) * sampleRate));
    const eIdx = Math.min(decoded[0].length, Math.round(((srcStartMs + srcSpanMs) / 1000) * sampleRate));
    if (eIdx <= sIdx) continue;

    const sliceL = decoded[0].slice(sIdx, eIdx);
    const sliceR = decoded[1].slice(sIdx, eIdx);
    const stretched =
      Math.abs(clip.speed - 1) > 1e-3
        ? stretchPlanarAudio([sliceL, sliceR], sampleRate, clip.speed)
        : [sliceL, sliceR];

    const outStart = Math.max(0, Math.round((clip.startMs / 1000) * sampleRate));
    const maxCopy = Math.min(
      stretched[0]!.length,
      Math.round(((clip.endMs - clip.startMs) / 1000) * sampleRate),
      totalSamples - outStart
    );
    for (let i = 0; i < maxCopy; i++) {
      voiceL[outStart + i] = (voiceL[outStart + i] ?? 0) + (stretched[0]![i] ?? 0) * clip.gain;
      voiceR[outStart + i] = (voiceR[outStart + i] ?? 0) + (stretched[1]![i] ?? 0) * clip.gain;
    }
    anyAudioPresent = true;
  }

  // Apply 240-sample raised-cosine fades at hard cut joins
  const hardCutSamples = computeHardCutSampleIndices(project.timeline.clipRegions, sampleRate);
  if (hardCutSamples.length > 0 && anyAudioPresent) {
    applyJoinFadesInPlace([voiceL, voiceR], hardCutSamples, JOIN_FADE_SAMPLES);
  }

  // 2. Assemble external AudioRegions (music, Pocket TTS, mic, SFX)
  for (const reg of project.timeline.audioRegions) {
    checkCancelled();
    if (!reg.assetId || reg.gain <= 0) continue;
    const decoded = await getDecoded(reg.assetId);
    if (!decoded) continue;

    const sIdx = Math.max(0, Math.round((reg.sourceStartMs / 1000) * sampleRate));
    const outStart = Math.max(0, Math.round((reg.startMs / 1000) * sampleRate));
    const outEnd = Math.min(totalSamples, Math.round((reg.endMs / 1000) * sampleRate));
    const targetL =
      reg.kind === "music" ? musicL : reg.kind === "mic" || reg.kind === "pocket-tts" ? voiceL : otherL;
    const targetR =
      reg.kind === "music" ? musicR : reg.kind === "mic" || reg.kind === "pocket-tts" ? voiceR : otherR;

    for (let outPos = outStart; outPos < outEnd; outPos++) {
      const srcPos = sIdx + (outPos - outStart);
      if (srcPos >= decoded[0].length) break;
      const playMs = (outPos / sampleRate) * 1000;
      const envGain = computeAudioRegionEnvelopeGain(reg, playMs);
      targetL[outPos] = (targetL[outPos] ?? 0) + (decoded[0][srcPos] ?? 0) * envGain;
      targetR[outPos] = (targetR[outPos] ?? 0) + (decoded[1][srcPos] ?? 0) * envGain;
    }
    anyAudioPresent = true;
  }

  const app = project.timeline.appearance;
  const clickTriggers =
    app.cursorSoundPack !== "off"
      ? extractClickSoundTriggers(project.cursorSamples, 0.72)
      : [];

  if (!anyAudioPresent && clickTriggers.length === 0) return null;

  if (clickTriggers.length > 0 && app.cursorSoundPack !== "off") {
    const foleyInterleaved = new Float32Array(totalSamples * 2);
    mixInputTriggersIntoStereoBuffer(
      foleyInterleaved,
      clickTriggers,
      app.cursorSoundPack,
      sampleRate
    );
    for (let i = 0; i < totalSamples; i++) {
      otherL[i] = (otherL[i] ?? 0) + (foleyInterleaved[i * 2] ?? 0);
      otherR[i] = (otherR[i] ?? 0) + (foleyInterleaved[i * 2 + 1] ?? 0);
    }
  }

  checkCancelled();

  // 3. Apply Voice Cleanup (RNNoise, De-click, 5-band Float64 EQ) onto voice bus
  let cleanedVoice: Float32Array[] = [voiceL, voiceR];
  if (app.audioDeclickStrength !== "off") {
    cleanedVoice = declickPlanarAudio(cleanedVoice, app.audioDeclickStrength);
  }
  checkCancelled();
  if (app.audioDenoiseEnabled) {
    const denoiser = await loadRnnoiseDenoiserOnDemand();
    checkCancelled();
    cleanedVoice = denoisePlanarAudioWithFrames(cleanedVoice, denoiser).channels;
  }
  checkCancelled();
  if (app.audioEqPreset !== "flat") {
    cleanedVoice = applyVoiceTonePreset(cleanedVoice, app.audioEqPreset, sampleRate);
  }

  checkCancelled();
  // 4. Apply lookahead music ducking under speech
  let duckedMusic: Float32Array[] = [musicL, musicR];
  if (app.audioDuckMusic) {
    duckedMusic = applyMusicDuckingToPlanar(duckedMusic, cleanedVoice, sampleRate);
  }
  checkCancelled();

  // 5. Sum buses and run BS.1770 -16 LUFS normalize + -2 dBTP brickwall limiter
  // (skip LUFS normalization on click-only projects so sparse transients aren't over-boosted)
  const mixL = new Float32Array(totalSamples);
  const mixR = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    mixL[i] = (cleanedVoice[0]![i] ?? 0) + (duckedMusic[0]![i] ?? 0) + (otherL[i] ?? 0);
    mixR[i] = (cleanedVoice[1]![i] ?? 0) + (duckedMusic[1]![i] ?? 0) + (otherR[i] ?? 0);
  }

  const mastered = normalizeAndLimitAudio([mixL, mixR], sampleRate, {
    normalize: anyAudioPresent ? app.audioNormalizeLufs : false,
  });

  return {
    left: mastered.channels[0]!,
    right: mastered.channels[1]!,
    sampleRate,
    outputLufs: mastered.outputLufs,
  };
}

function seekVideoElement(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    const hasFiniteDuration = Number.isFinite(video.duration) && video.duration > 0;
    const maxSec = hasFiniteDuration ? Math.max(0, video.duration - 0.005) : Math.max(0, timeSec);
    const safeSec = Math.max(0, Math.min(maxSec, timeSec));
    if (Math.abs(video.currentTime - safeSec) < 0.002 && video.readyState >= 2) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener("seeked", onSeeked);
      clearTimeout(timer);
      resolve();
    };
    const onSeeked = () => {
      const rVfc = (
        video as HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: () => void) => number;
        }
      ).requestVideoFrameCallback;
      if (typeof rVfc === "function") {
        rVfc.call(video, finish);
      } else {
        finish();
      }
    };
    const timer = setTimeout(finish, 450);
    video.addEventListener("seeked", onSeeked);
    video.currentTime = safeSec;
  });
}

/**
 * Builds the unified offscreen canvas renderer used identically by WebCodecs MP4, WebM,
 * and GIF exporters so exported pixels match stage backdrop, zoom crop, cursor, webcam PiP,
 * privacy blur masks, and burned captions.
 */
async function createExportFrameRenderer(
  project: StudioProject,
  width: number,
  height: number,
  totalDurationMs: number
): Promise<{
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  drawAtMs: (timeMs: number) => Promise<void>;
  dispose: () => void;
}> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Failed creating 2D export canvas context.");

  const urlsToRevoke: string[] = [];
  const screenAsset =
    project.assets.find((a) => a.kind === "screen" || a.kind === "mixed") ?? null;
  const webcamAsset =
    [...project.assets].reverse().find((a) => a.kind === "webcam") ?? null;

  const loadVideo = async (asset: NonNullable<typeof screenAsset>): Promise<HTMLVideoElement | null> => {
    const blob = await resolveProjectMediaBlob(asset);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    urlsToRevoke.push(url);
    const vid = document.createElement("video");
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = "auto";
    vid.src = url;
    await new Promise<void>((resolve) => {
      const done = () => {
        vid.removeEventListener("loadeddata", done);
        vid.removeEventListener("error", done);
        clearTimeout(t);
        resolve();
      };
      const t = setTimeout(done, 1500);
      vid.addEventListener("loadeddata", done);
      vid.addEventListener("error", done);
    });
    return vid;
  };

  // Preload video elements for EVERY clip assetId plus optional webcam track so multi-clip timelines render seamlessly.
  const clipAssetIds = Array.from(new Set(project.timeline.clipRegions.map((c) => c.assetId)));
  const videoAssetsToLoad = clipAssetIds
    .map((id) => project.assets.find((a) => a.id === id))
    .filter((a): a is NonNullable<typeof screenAsset> => Boolean(a));
  if (screenAsset && !videoAssetsToLoad.some((a) => a.id === screenAsset.id)) {
    videoAssetsToLoad.push(screenAsset);
  }

  const loadedScreenEntries = await Promise.all(
    videoAssetsToLoad.map(async (asset) => [asset.id, await loadVideo(asset)] as const)
  );
  const screenVideosByAssetId = new Map<string, HTMLVideoElement>();
  for (const [id, vid] of loadedScreenEntries) {
    if (vid) screenVideosByAssetId.set(id, vid);
  }
  const fallbackScreenVideo = screenAsset ? screenVideosByAssetId.get(screenAsset.id) ?? null : null;
  const webcamVideo = webcamAsset ? await loadVideo(webcamAsset) : null;

  const app = project.timeline.appearance;
  const cutoutProcessor =
    webcamVideo && app.webcamCutoutMode !== "off" ? new WebcamCutoutProcessor() : null;
  let bgImageEl: HTMLImageElement | null = null;
  if (app.backgroundType === "image" && app.backgroundValue) {
    bgImageEl = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      const timer = setTimeout(() => resolve(null), 1500);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = app.backgroundValue;
    });
  }

  const zoomTimeline = new ZoomTransformTimeline({
    zoomRegions: project.timeline.zoomRegions,
    cursorSamples: project.cursorSamples,
    totalDurationMs,
    spring: resolveCameraSpringConfig(app.zoomSpringPreset),
  });
  const cursorTimeline = new CursorTimeline(project.cursorSamples, totalDurationMs, {
    mode: app.cursorMode,
    cursorScale: app.cursorScale,
  });

  // Share WebglFallbackCompositor + overlayRenderer with live preview so exported MP4/WebM/GIF
  // match 3D tilt homography, squircle SDF, zoom crop, cropped masks, cursor, and PiP identically.
  const baseCanvas = document.createElement("canvas");
  baseCanvas.width = width;
  baseCanvas.height = height;
  const overlayCanvas = document.createElement("canvas");
  overlayCanvas.width = width;
  overlayCanvas.height = height;
  const compositor = new WebglFallbackCompositor(baseCanvas, overlayCanvas);
  compositor.resize(width, height);

  let exportFrameToken = 0;

  const drawAtMs = async (timeMs: number) => {
    const clipMap = resolveClipSourceTimeSec(timeMs, project.timeline.clipRegions);
    const activeScreenVideo =
      (clipMap.clip ? screenVideosByAssetId.get(clipMap.clip.assetId) : undefined) ??
      fallbackScreenVideo;
    const seekSec =
      project.timeline.clipRegions.length > 0 && clipMap.inClip
        ? clipMap.sourceTimeSec
        : timeMs / 1000;
    if (activeScreenVideo) await seekVideoElement(activeScreenVideo, seekSec);
    if (webcamVideo) await seekVideoElement(webcamVideo, seekSec);
    exportFrameToken += 1;

    const z = zoomTimeline.sample(timeMs);
    const cursor = cursorTimeline.sample(timeMs);
    const screenReady =
      Boolean(
        activeScreenVideo &&
          activeScreenVideo.readyState >= 2 &&
          activeScreenVideo.videoWidth > 0
      );
    const camReady =
      Boolean(webcamVideo && webcamVideo.readyState >= 2 && webcamVideo.videoWidth > 0);

    let camSource: CanvasImageSource | null = webcamVideo;
    let camW = webcamVideo?.videoWidth || 1280;
    let camH = webcamVideo?.videoHeight || 720;
    if (camReady && webcamVideo && cutoutProcessor && app.webcamCutoutMode !== "off") {
      const processed = cutoutProcessor.processFrame(webcamVideo, camW, camH, app, timeMs);
      if (processed) {
        camSource = processed;
        camW = processed.width;
        camH = processed.height;
      }
    }

    compositor.renderFrame({
      timeMs,
      outputWidth: width,
      outputHeight: height,
      screenSource: screenReady && activeScreenVideo ? activeScreenVideo : null,
      screenFrameToken: screenReady ? exportFrameToken : undefined,
      screenWidth: screenReady && activeScreenVideo ? activeScreenVideo.videoWidth : 1920,
      screenHeight: screenReady && activeScreenVideo ? activeScreenVideo.videoHeight : 1080,
      zoomBounds: z.bounds,
      zoomAmount: z.amount,
      zoomCenter: z.center,
      zoomVelocity: z.zoomVelocity,
      panVector: z.panVector,
      appearance: app,
      masks: project.timeline.maskRegions,
      cursor,
      webcam:
        camReady && camSource
          ? {
              source: camSource,
              width: camW,
              height: camH,
              zoomActivity: z.t,
              mirrored: true,
            }
          : null,
      highResSettle: true,
    });

    ctx.clearRect(0, 0, width, height);
    if (bgImageEl && bgImageEl.naturalWidth > 0 && bgImageEl.naturalHeight > 0) {
      const iw = bgImageEl.naturalWidth;
      const ih = bgImageEl.naturalHeight;
      const coverScale = Math.max(width / iw, height / ih) * (app.backgroundBlur > 0 ? 1.08 : 1);
      const dw = iw * coverScale;
      const dh = ih * coverScale;
      ctx.save();
      if (app.backgroundBlur > 0) {
        ctx.filter = `blur(${Math.round(app.backgroundBlur * Math.max(20, width * 0.022))}px)`;
      }
      ctx.drawImage(bgImageEl, (width - dw) * 0.5, (height - dh) * 0.5, dw, dh);
      ctx.restore();
    }
    ctx.drawImage(baseCanvas, 0, 0, width, height);
    ctx.drawImage(overlayCanvas, 0, 0, width, height);

    if (app.burnCaptions && project.timeline.captionCues.length > 0) {
      renderBurnedCaptionOverlay(
        ctx,
        width,
        height,
        project.timeline.captionCues,
        timeMs,
        app.captionPosition
      );
    }
  };

  return {
    canvas,
    ctx,
    drawAtMs,
    dispose: () => {
      cutoutProcessor?.dispose();
      compositor.dispose();
      for (const vid of screenVideosByAssetId.values()) {
        vid.pause();
        vid.removeAttribute("src");
        vid.load();
      }
      if (webcamVideo) {
        webcamVideo.pause();
        webcamVideo.removeAttribute("src");
        webcamVideo.load();
      }
      for (const u of urlsToRevoke) URL.revokeObjectURL(u);
    },
  };
}

/**
 * Computes conservative track `maximumPacketCount` bounds required by `Mp4OutputFormat` when
 * `fastStart: "reserve"` is active during direct disk streaming.
 */
export function computeExportReservePacketCounts(
  totalFrames: number,
  totalDurationMs: number
): { videoMaxPackets: number; audioMaxPackets: number } {
  const safeFrames = Math.max(1, Math.ceil(totalFrames));
  const safeSec = Math.max(0.1, totalDurationMs / 1000);
  return {
    videoMaxPackets: safeFrames + 16,
    audioMaxPackets: Math.ceil(safeSec * 65) + 64,
  };
}

/**
 * Exports a `StudioProject` offline in-browser using WebCodecs + `mediabunny` (MP4/WebM),
 * palette-quantized GIF (`gifenc`), or uncomposited Raw Stems ZIP (`fflate`), supporting
 * direct streaming via `showSaveFilePicker` (`StreamTarget`) or iOS-patched `Blob` output.
 */
export async function exportProjectMedia(
  project: StudioProject,
  options: ExportMediaOptions
): Promise<ExportMediaResult> {
  const baseName = sanitizeTitleForFilename(project.title);
  const totalDurationMs =
    project.timeline.clipRegions.length > 0
      ? project.timeline.clipRegions.reduce((max, c) => Math.max(max, c.endMs), 0)
      : 6000;

  if (options.format === "stems") {
    const res = await exportRawStemsZip(project, options.onProgress, {
      isCancelled: options.isCancelled,
    });
    const dims = resolveExportDimensions(project.timeline.appearance.aspectRatio, "1080p");
    return {
      format: "stems",
      mimeType: "application/zip",
      codecSummary: `ZIP (${res.fileCount} files)`,
      width: dims.width,
      height: dims.height,
      fps: 0,
      durationMs: totalDurationMs,
      bytesWritten: res.bytes.byteLength,
      streamedToDisk: false,
      fileName: `${baseName}-stems.zip`,
      avcPatched: false,
      outputLufs: null,
      blob: res.blob,
    };
  }

  const resPreset = options.resolution ?? "1080p";
  const dims = resolveExportDimensions(project.timeline.appearance.aspectRatio, resPreset);
  const quality = options.quality ?? "social";
  const encodingMode = options.encodingMode ?? "balanced";
  const fps = Math.max(
    5,
    Math.min(options.format === "gif" ? 24 : 60, Math.round(options.fps ?? (options.format === "gif" ? 15 : 30)))
  );

  const renderer = await createExportFrameRenderer(project, dims.width, dims.height, totalDurationMs);

  try {
    if (options.format === "gif") {
      const gifRes = await exportAnimatedGif({
        width: dims.width,
        height: dims.height,
        fps,
        durationMs: totalDurationMs,
        transparent: project.timeline.appearance.backgroundType === "transparent",
        renderRgbaFrame: async (timeMs) => {
          await renderer.drawAtMs(timeMs);
          return renderer.ctx.getImageData(0, 0, dims.width, dims.height).data;
        },
        onProgress: options.onProgress,
        isCancelled: options.isCancelled,
      });
      return {
        format: "gif",
        mimeType: "image/gif",
        codecSummary: `GIF89a (${gifRes.fps} fps)`,
        width: dims.width,
        height: dims.height,
        fps: gifRes.fps,
        durationMs: totalDurationMs,
        bytesWritten: gifRes.bytes.byteLength,
        streamedToDisk: false,
        fileName: `${baseName}.gif`,
        avcPatched: false,
        outputLufs: null,
        blob: gifRes.blob,
      };
    }

    // Video Export (MP4 H.264 primary or WebM VP9 fallback)
    const caps = await probeExportCodecCapabilities(dims.width, dims.height, fps);
    if (!caps.webCodecsAvailable) {
      throw new Error("WebCodecs VideoEncoder is unavailable in this browser.");
    }

    let containerFormat: "mp4" | "webm" = options.format;
    if (containerFormat === "mp4" && !caps.h264HardwareSupported && !caps.h264SoftwareSupported) {
      if (caps.vp9Supported) {
        containerFormat = "webm";
      } else {
        throw new Error("Neither H.264 nor VP9 WebCodecs encoding is supported here.");
      }
    }

    const totalFrames = Math.max(1, Math.round((totalDurationMs / 1000) * fps));
    const frameDurSec = 1 / fps;
    const bitrate = computeTargetVideoBitrate(dims.width, dims.height, fps, quality);
    const keyInterval = getWebCodecsKeyFrameInterval(fps, encodingMode);
    const backpressure = getExportBackpressureProfile({
      encodeBackend: "webcodecs",
      width: dims.width,
      height: dims.height,
      frameRate: fps,
      encodingMode,
    });

    // Offline mastered stereo 48 kHz audio track
    options.onProgress?.(0.05, "Mastering audio (-16 LUFS / -2 dBTP)...");
    const masteredAudio = await renderMasteredProjectAudio48k(project, totalDurationMs, {
      isCancelled: options.isCancelled,
    });

    const fileName = `${baseName}.${containerFormat}`;
    let fileWritable: Awaited<
      ReturnType<NonNullable<ExportMediaOptions["saveFileHandle"]>["createWritable"]>
    > | null = null;
    let totalBytesStreamed = 0;

    const target = options.saveFileHandle
      ? (() => {
          const writableStream = new WritableStream<StreamTargetChunk>({
            write: async ({ data, position }) => {
              if (!fileWritable && options.saveFileHandle) {
                fileWritable = await options.saveFileHandle.createWritable();
              }
              await fileWritable!.write({ type: "write", position, data });
              totalBytesStreamed = Math.max(totalBytesStreamed, position + data.byteLength);
            },
          });
          return new StreamTarget(writableStream, { chunked: true, chunkSize: 4 * 1024 * 1024 });
        })()
      : new BufferTarget();

    const audioMastered = masteredAudio;
    const { videoMaxPackets, audioMaxPackets } = computeExportReservePacketCounts(
      totalFrames,
      totalDurationMs
    );

    const output = new Output({
      format:
        containerFormat === "mp4"
          ? new Mp4OutputFormat({ fastStart: options.saveFileHandle ? "reserve" : "in-memory" })
          : new WebMOutputFormat(),
      target,
    });

    const videoSource = new EncodedVideoPacketSource(containerFormat === "mp4" ? "avc" : "vp9");
    output.addVideoTrack(videoSource, {
      frameRate: fps,
      maximumPacketCount: videoMaxPackets,
    });

    let audioSampleSource: AudioSampleSource | null = null;
    if (audioMastered) {
      const audioCodec =
        containerFormat === "webm"
          ? caps.opusAudioSupported
            ? "opus"
            : null
          : caps.aacAudioSupported
            ? "aac"
            : "pcm-s16";
      if (audioCodec) {
        audioSampleSource = new AudioSampleSource(
          audioCodec === "pcm-s16" ? { codec: "pcm-s16" } : { codec: audioCodec, bitrate: 192_000 }
        );
        output.addAudioTrack(audioSampleSource, {
          maximumPacketCount: audioMaxPackets,
        });
      }
    }

    const restoreAvcClamp = installAvcLevelClamp();
    let encoderError: Error | null = null;
    let packetAddChain: Promise<void> = Promise.resolve();
    let firstChunkMeta: EncodedVideoChunkMetadata | undefined;
    let avcPatched = false;

    const codecString =
      containerFormat === "mp4"
        ? pickMobileSafeAvcCodec(dims.width, dims.height)
        : "vp09.00.41.08";

    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => {
        let effectiveMeta = meta;
        if (containerFormat === "mp4" && meta?.decoderConfig?.description) {
          const rawDesc = meta.decoderConfig.description;
          const descBytes =
            rawDesc instanceof ArrayBuffer
              ? new Uint8Array(rawDesc.slice(0))
              : ArrayBuffer.isView(rawDesc)
                ? new Uint8Array(rawDesc.buffer.slice(rawDesc.byteOffset, rawDesc.byteOffset + rawDesc.byteLength))
                : null;
          if (descBytes) {
            const descPatch = patchAvcDecoderConfigRecord(descBytes, {
              width: dims.width,
              height: dims.height,
            });
            if (descPatch.patched) {
              avcPatched = true;
              effectiveMeta = {
                ...meta,
                decoderConfig: {
                  ...meta.decoderConfig,
                  description: descBytes,
                },
              };
            }
          }
        }
        if (!firstChunkMeta && effectiveMeta) firstChunkMeta = effectiveMeta;
        const packet = EncodedPacket.fromEncodedChunk(chunk);
        packetAddChain = packetAddChain
          .then(() => videoSource.add(packet, effectiveMeta ?? firstChunkMeta))
          .catch((err) => {
            if (!encoderError) {
              encoderError = err instanceof Error ? err : new Error(String(err));
            }
          });
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });

    const preferHw =
      containerFormat === "mp4" ? caps.h264HardwareSupported : caps.vp9HardwareSupported;
    const baseEncoderConfig: VideoEncoderConfig = {
      codec: codecString,
      width: dims.width,
      height: dims.height,
      bitrate,
      framerate: fps,
      hardwareAcceleration: preferHw ? "prefer-hardware" : "prefer-software",
      latencyMode: encodingMode === "quality" ? "quality" : "realtime",
    };

    try {
      videoEncoder.configure(baseEncoderConfig);
    } catch {
      videoEncoder.configure({ ...baseEncoderConfig, hardwareAcceleration: "prefer-software" });
    }

    const audioChunkFrames = audioMastered
      ? Math.max(4800, Math.round(audioMastered.sampleRate * 0.25))
      : 12000;
    let nextAudioOffset = 0;

    const pumpAudioUpToSec = async (targetSec: number) => {
      if (!audioSampleSource || !audioMastered) return;
      const totalSamples = audioMastered.left.length;
      while (nextAudioOffset < totalSamples) {
        const chunkTimestampSec = nextAudioOffset / audioMastered.sampleRate;
        if (chunkTimestampSec > targetSec + 0.25) break;
        const len = Math.min(audioChunkFrames, totalSamples - nextAudioOffset);
        const interleaved = new Float32Array(len * 2);
        for (let n = 0; n < len; n++) {
          interleaved[n * 2] = audioMastered.left[nextAudioOffset + n] ?? 0;
          interleaved[n * 2 + 1] = audioMastered.right[nextAudioOffset + n] ?? 0;
        }
        const sample = new AudioSample({
          data: interleaved,
          format: "f32",
          numberOfChannels: 2,
          sampleRate: audioMastered.sampleRate,
          timestamp: chunkTimestampSec,
        });
        await audioSampleSource.add(sample);
        sample.close();
        nextAudioOffset += len;
      }
    };

    try {
      await output.start();

      // Interleave encoded video frames and 250ms audio packets synchronously so StreamTarget
      // flushes directly to disk without buffering the entire video stream in RAM.
      for (let i = 0; i < totalFrames; i++) {
        if (options.isCancelled?.()) throw new Error("Export cancelled");
        if (encoderError) throw encoderError;

        while (videoEncoder.encodeQueueSize >= backpressure.maxEncodeQueue) {
          if (options.isCancelled?.()) throw new Error("Export cancelled");
          if (encoderError) throw encoderError;
          if (videoEncoder.state !== "configured") {
            throw new Error("VideoEncoder closed unexpectedly during export");
          }
          await new Promise((r) => setTimeout(r, 4));
        }

        const timeMs = Math.min(totalDurationMs - 1, Math.round(i * frameDurSec * 1000));
        await renderer.drawAtMs(timeMs);

        const tsUs = Math.round(i * frameDurSec * 1_000_000);
        const durUs = Math.round(frameDurSec * 1_000_000);

        let vFrame: VideoFrame;
        if (options.useNv12Pack) {
          const rgba = renderer.ctx.getImageData(0, 0, dims.width, dims.height).data;
          const nv12 = convertRgbaToNv12(rgba, dims.width, dims.height);
          vFrame = new VideoFrame(nv12, {
            format: "NV12",
            codedWidth: dims.width,
            codedHeight: dims.height,
            timestamp: tsUs,
            duration: durUs,
          });
        } else {
          vFrame = new VideoFrame(renderer.canvas, { timestamp: tsUs, duration: durUs });
        }

        videoEncoder.encode(vFrame, { keyFrame: i % keyInterval === 0 });
        vFrame.close();

        await pumpAudioUpToSec(i * frameDurSec);

        if (i % 5 === 0 || i === totalFrames - 1) {
          options.onProgress?.(
            0.12 + 0.72 * ((i + 1) / totalFrames),
            `Encoding ${containerFormat.toUpperCase()} frame ${i + 1}/${totalFrames}...`
          );
          await yieldMacrotask();
        }
      }

      options.onProgress?.(0.88, "Flushing video encoder...");
      await videoEncoder.flush();
      await packetAddChain;
      if (encoderError) throw encoderError;
      videoSource.close();

      if (audioSampleSource && audioMastered) {
        options.onProgress?.(0.92, "Finalizing mastered stereo audio...");
        await pumpAudioUpToSec(Infinity);
        audioSampleSource.close();
      }

      options.onProgress?.(0.97, "Finalizing container boxes...");
      await output.finalize();
      if (fileWritable) {
        await (fileWritable as { close: () => Promise<void> }).close();
        fileWritable = null;
      }
    } catch (err) {
      await packetAddChain.catch(() => undefined);
      await output.cancel().catch(() => undefined);
      if (fileWritable) {
        const fw = fileWritable as { abort?: () => Promise<void>; close?: () => Promise<void> };
        await (fw.abort ? fw.abort() : fw.close?.())?.catch(() => undefined);
        fileWritable = null;
      }
      throw err;
    } finally {
      restoreAvcClamp();
      try {
        if (videoEncoder.state !== "closed") videoEncoder.close();
      } catch {
        // Ignore close errors if encoder already terminated on error.
      }
    }

    let blob: Blob | null = null;
    let bytesWritten = totalBytesStreamed;
    const mimeType = containerFormat === "mp4" ? "video/mp4" : "video/webm";

    if (target instanceof BufferTarget && target.buffer) {
      const u8 = new Uint8Array(target.buffer);
      if (containerFormat === "mp4") {
        const patchRes = patchMp4AvcLevel(u8, { width: dims.width, height: dims.height });
        avcPatched = avcPatched || patchRes.patched;
      }
      bytesWritten = u8.byteLength;
      blob = new Blob([u8], { type: mimeType });
    }

    options.onProgress?.(1, "Export finished cleanly!");

    return {
      format: containerFormat,
      mimeType,
      codecSummary:
        containerFormat === "mp4"
          ? `H.264 (${codecString}${avcPatched ? " + iOS L4.2" : ""})`
          : "VP9 / WebM",
      width: dims.width,
      height: dims.height,
      fps,
      durationMs: totalDurationMs,
      bytesWritten,
      streamedToDisk: Boolean(options.saveFileHandle),
      fileName,
      avcPatched,
      outputLufs: masteredAudio?.outputLufs ?? null,
      blob,
    };
  } finally {
    renderer.dispose();
  }
}

/**
 * Headless smoke helper exercising `mediabunny` (`Mp4OutputFormat` + `BufferTarget` +
 * `EncodedVideoPacketSource` + `AudioSampleSource`) and `patchMp4AvcLevel` cleanly in Node/Vitest.
 */
export async function runSyntheticExportSmokeTest(options?: {
  width?: number;
  height?: number;
  fps?: number;
}): Promise<{ mp4Bytes: Uint8Array; patched: boolean; avcLevelAfterPatch: number | null }> {
  const width = options?.width ?? 1920;
  const height = options?.height ?? 1080;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });

  // Synthetic minimal avcC extradata with High Profile Level 6.2 (0x3e) + SPS NALU (level_idc 0x3e)
  const syntheticDescription = new Uint8Array([
    0x01, 0x64, 0x00, 0x3e, 0xff, 0xe1, 0x00, 0x07,
    0x67, 0x64, 0x00, 0x3e, 0xac, 0xd9, 0x40,
    0x01, 0x00, 0x04, 0x68, 0xeb, 0xe3, 0xcb,
  ]);
  const dummyIdrPayload = new Uint8Array([0x00, 0x00, 0x00, 0x02, 0x65, 0x88]);

  const vSource = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(vSource, { frameRate: options?.fps ?? 30 });

  const aSource = new AudioSampleSource({ codec: "pcm-s16" });
  output.addAudioTrack(aSource);

  await output.start();
  await vSource.add(
    new EncodedPacket(dummyIdrPayload, "key", 0, 1 / (options?.fps ?? 30)),
    {
      decoderConfig: {
        codec: "avc1.64003E",
        codedWidth: width,
        codedHeight: height,
        description: syntheticDescription,
      },
    }
  );

  const sampleFrames = 2400;
  const pcm = new Int16Array(sampleFrames * 2);
  for (let i = 0; i < sampleFrames; i++) {
    pcm[i * 2] = Math.round(6000 * Math.sin((2 * Math.PI * 440 * i) / 48000));
    pcm[i * 2 + 1] = pcm[i * 2]!;
  }
  const sample = new AudioSample({
    data: pcm,
    format: "s16",
    numberOfChannels: 2,
    sampleRate: 48000,
    timestamp: 0,
  });
  await aSource.add(sample);
  sample.close();

  await output.finalize();
  const buf = target.buffer;
  if (!buf) throw new Error("Smoke export failed to produce MP4 buffer.");

  const mp4Bytes = new Uint8Array(buf);
  const patchRes = patchMp4AvcLevel(mp4Bytes);
  let levelAfter: number | null = null;
  for (let i = 0; i + 8 < mp4Bytes.length; i++) {
    if (
      mp4Bytes[i] === 0x61 &&
      mp4Bytes[i + 1] === 0x76 &&
      mp4Bytes[i + 2] === 0x63 &&
      mp4Bytes[i + 3] === 0x43 &&
      mp4Bytes[i + 4] === 0x01
    ) {
      levelAfter = mp4Bytes[i + 7] ?? null;
      break;
    }
  }

  return { mp4Bytes, patched: patchRes.patched, avcLevelAfterPatch: levelAfter };
}
