/**
 * @module export/backpressure
 *
 * Adaptive WebCodecs/WASM queue backpressure, unified broadcast bitrate estimation,
 * Apple/iOS H.264 AVC Level clamping (`0x3e/0x34 -> 0x2a`), Firefox AAC/Opus audio codec
 * probing, and retry-safe in-memory vs streaming save policies.
 */

export type ExportQualityPreset = "maximum" | "social" | "web" | "potato";
export type ExportEncodingMode = "fast" | "balanced" | "quality";
export type ExportEncodeBackend = "webcodecs" | "wasm";

export const BITS_PER_PIXEL_BY_PRESET: Record<ExportQualityPreset, number> = {
  maximum: 0.3,
  social: 0.15,
  web: 0.08,
  potato: 0.04,
};

export const AVC_LEVEL_IOS_HARDWARE_CEILING = 0x34; // Level 5.2
export const AVC_LEVEL_MOBILE_SAFE_TARGET = 0x2a; // Level 4.2
const AVC_LEVEL_5_2_MAX_FRAME_MACROBLOCKS = 36_864;
const AVC_SAMPLE_ENTRY_TO_AVCC_BYTES = 86;

const MAX_LEVEL_4_2_WIDTH = 2048;
const MAX_LEVEL_4_2_HEIGHT = 1088;
const MAX_LEVEL_5_1_WIDTH = 4096;
const MAX_LEVEL_5_1_HEIGHT = 2304;

const LEVEL_4_2_CODEC = "avc1.64002A";
const LEVEL_5_1_CODEC = "avc1.640033";
const LEVEL_5_2_CODEC = "avc1.640034";

export const MAX_IN_MEMORY_EXPORT_BYTES = 0x7fffffff; // 2 GiB - 1

const BASELINE_PIXELS_PER_SECOND = 1280 * 720 * 60;

const TARGET_QUEUE_SECONDS: Record<ExportEncodingMode, number> = {
  fast: 1.25,
  balanced: 2.0,
  quality: 2.4,
};

const MIN_QUEUE_LIMIT: Record<ExportEncodingMode, number> = {
  fast: 36,
  balanced: 72,
  quality: 96,
};

const MAX_QUEUE_LIMIT: Record<ExportEncodingMode, number> = {
  fast: 96,
  balanced: 120,
  quality: 180,
};

const KEYFRAME_INTERVAL_SECONDS: Record<ExportEncodingMode, number> = {
  fast: 4,
  balanced: 3,
  quality: 2.5,
};

export interface ExportBackpressureProfile {
  name: string;
  maxEncodeQueue: number;
  maxDecodeQueue: number;
  maxPendingFrames: number;
  maxInFlightWrites: number;
}

export interface ExportBackpressureOptions {
  encodeBackend: ExportEncodeBackend;
  width: number;
  height: number;
  frameRate: number;
  encodingMode?: ExportEncodingMode;
  hardwareConcurrency?: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

/**
 * Ensures even integer video dimensions >= 2px required by 4:2:0 YUV chroma subsampling.
 */
export function normalizeEvenDimension(value: number): number {
  return Math.max(2, Math.floor(value / 2) * 2);
}

/**
 * Resolves bounding export dimensions matching aspect ratio without exceeding `targetHeight`
 * (when `targetHeight` > 0) and enforcing even YUV-4:2:0 pixel counts.
 */
export function resolveExportDimensions(
  aspectRatio: "16:9" | "9:16" | "1:1" | "4:5" | "21:9",
  resolutionPreset: "720p" | "1080p" | "4k"
): { width: number; height: number } {
  const shortSide = resolutionPreset === "4k" ? 2160 : resolutionPreset === "1080p" ? 1080 : 720;
  switch (aspectRatio) {
    case "9:16":
      return {
        width: normalizeEvenDimension(shortSide),
        height: normalizeEvenDimension((shortSide * 16) / 9),
      };
    case "1:1": {
      const side = resolutionPreset === "4k" ? 2160 : resolutionPreset === "1080p" ? 1080 : 720;
      return { width: normalizeEvenDimension(side), height: normalizeEvenDimension(side) };
    }
    case "4:5": {
      const w = resolutionPreset === "4k" ? 1728 : resolutionPreset === "1080p" ? 1080 : 720;
      return { width: normalizeEvenDimension(w), height: normalizeEvenDimension((w * 5) / 4) };
    }
    case "21:9": {
      const h = resolutionPreset === "4k" ? 1646 : resolutionPreset === "1080p" ? 1080 : 720;
      return { width: normalizeEvenDimension((h * 21) / 9), height: normalizeEvenDimension(h) };
    }
    case "16:9":
    default:
      return {
        width: normalizeEvenDimension((shortSide * 16) / 9),
        height: normalizeEvenDimension(shortSide),
      };
  }
}

/**
 * Unified broadcast bitrate equation with high-FPS sublinear scaling:
 * `B = W * H * ((max(fps - 30, 0) * 0.6) + 30) * bpp`
 * clamped safely above 500 kbps.
 */
export function computeTargetVideoBitrate(
  width: number,
  height: number,
  fps: number,
  quality: ExportQualityPreset
): number {
  const safeW = Math.max(2, width);
  const safeH = Math.max(2, height);
  const safeFps = Math.max(1, fps);
  const bpp = BITS_PER_PIXEL_BY_PRESET[quality];
  const effectiveRate = Math.max(safeFps - 30, 0) * 0.6 + 30;
  return Math.max(500_000, Math.round(safeW * safeH * effectiveRate * bpp));
}

/**
 * Estimates final output byte size from unified video bitrate + stereo audio bitrate (`192 kbps`).
 */
export function estimateExportSizeBytes(
  width: number,
  height: number,
  fps: number,
  quality: ExportQualityPreset,
  durationMs: number,
  includeAudio = true
): number {
  const durationSec = Math.max(0.5, durationMs / 1000);
  const videoBits = computeTargetVideoBitrate(width, height, fps, quality) * durationSec;
  const audioBits = includeAudio ? 192_000 * durationSec : 0;
  return Math.round((videoBits + audioBits) / 8);
}

/**
 * Fixed 2-second GOP interval for crisp seekable MP4/WebM playback, or scaled interval per mode.
 */
export function getWebCodecsKeyFrameInterval(
  frameRate: number,
  encodingMode?: ExportEncodingMode
): number {
  if (!encodingMode) {
    return Math.max(1, Math.round(frameRate * 2));
  }
  return Math.max(1, Math.round(frameRate * KEYFRAME_INTERVAL_SECONDS[encodingMode]));
}

export function getWebCodecsEncodeQueueLimit(
  frameRate: number,
  encodingMode: ExportEncodingMode = "balanced"
): number {
  const target = Math.round(frameRate * TARGET_QUEUE_SECONDS[encodingMode]);
  return clamp(target, MIN_QUEUE_LIMIT[encodingMode], MAX_QUEUE_LIMIT[encodingMode]);
}

function getEffectiveHardwareConcurrency(hardwareConcurrency?: number): number {
  if (typeof hardwareConcurrency === "number" && Number.isFinite(hardwareConcurrency)) {
    return Math.max(1, Math.floor(hardwareConcurrency));
  }
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.hardwareConcurrency === "number" &&
    Number.isFinite(navigator.hardwareConcurrency)
  ) {
    return Math.max(1, Math.floor(navigator.hardwareConcurrency));
  }
  return 8;
}

/**
 * Computes hardware-aware decode/encode queue depths so heavy 4K60 or low-core laptops
 * never exhaust GPU/JS memory or trigger OOM tab crashes.
 */
export function getExportBackpressureProfile(
  options: ExportBackpressureOptions
): ExportBackpressureProfile {
  const cores = getEffectiveHardwareConcurrency(options.hardwareConcurrency);
  const relPixelRate =
    (Math.max(1, options.width) * Math.max(1, options.height) * Math.max(1, options.frameRate)) /
    BASELINE_PIXELS_PER_SECOND;
  const isLowCore = cores <= 4;
  const isHighCore = cores >= 8;
  const isHeavy = relPixelRate >= 1.5;
  const isExtreme = relPixelRate >= 3;
  const maxEncodeQueue = getWebCodecsEncodeQueueLimit(
    options.frameRate,
    options.encodingMode ?? "balanced"
  );

  if (options.encodeBackend === "wasm") {
    if (isLowCore || isExtreme) {
      return {
        name: "wasm-conservative",
        maxEncodeQueue,
        maxDecodeQueue: 8,
        maxPendingFrames: 16,
        maxInFlightWrites: 2,
      };
    }
    if (isHighCore && !isHeavy) {
      return {
        name: "wasm-balanced-plus",
        maxEncodeQueue,
        maxDecodeQueue: 14,
        maxPendingFrames: 40,
        maxInFlightWrites: 8,
      };
    }
    return {
      name: "wasm-balanced",
      maxEncodeQueue,
      maxDecodeQueue: 12,
      maxPendingFrames: 28,
      maxInFlightWrites: 4,
    };
  }

  if (isLowCore || isExtreme) {
    return {
      name: "webcodecs-conservative",
      maxEncodeQueue,
      maxDecodeQueue: 8,
      maxPendingFrames: 20,
      maxInFlightWrites: 1,
    };
  }
  if (isHighCore && !isHeavy) {
    return {
      name: "webcodecs-balanced-plus",
      maxEncodeQueue,
      maxDecodeQueue: 12,
      maxPendingFrames: 32,
      maxInFlightWrites: 1,
    };
  }
  return {
    name: "webcodecs-balanced",
    maxEncodeQueue,
    maxDecodeQueue: 10,
    maxPendingFrames: 24,
    maxInFlightWrites: 1,
  };
}

/**
 * Selects the minimum H.264 High Profile level required by frame resolution so mobile
 * hardware decoders (iOS Safari / QuickTime) never reject over-labelled L5.2/L6.2 streams.
 */
export function pickMobileSafeAvcCodec(width?: number, height?: number): string {
  const w = typeof width === "number" && width > 0 ? width : 0;
  const h = typeof height === "number" && height > 0 ? height : 0;
  if (w === 0 || h === 0) return LEVEL_4_2_CODEC;
  if (w <= MAX_LEVEL_4_2_WIDTH && h <= MAX_LEVEL_4_2_HEIGHT) return LEVEL_4_2_CODEC;
  if (w <= MAX_LEVEL_5_1_WIDTH && h <= MAX_LEVEL_5_1_HEIGHT) return LEVEL_5_1_CODEC;
  return LEVEL_5_2_CODEC;
}

export function rewriteAvcCodecString(
  codec: string,
  width?: number,
  height?: number
): string {
  if (!codec.toLowerCase().startsWith("avc1.")) return codec;
  return pickMobileSafeAvcCodec(width, height);
}

/**
 * Temporarily wraps `VideoEncoder.prototype.configure` to clamp over-high H.264 levels
 * during encoding and returns a clean restore callback.
 */
export function installAvcLevelClamp(): () => void {
  if (typeof globalThis === "undefined") return () => {};
  const Ctor = (
    globalThis as unknown as { VideoEncoder?: { prototype: Record<string, unknown> } }
  ).VideoEncoder;
  if (!Ctor?.prototype) return () => {};

  const desc = Object.getOwnPropertyDescriptor(Ctor.prototype, "configure");
  if (!desc || typeof desc.value !== "function") return () => {};

  const orig = desc.value as (this: unknown, cfg: VideoEncoderConfig) => void;
  const wrapped = function patchedConfigure(this: unknown, cfg: VideoEncoderConfig) {
    const nextCodec = rewriteAvcCodecString(cfg.codec, cfg.width, cfg.height);
    if (nextCodec === cfg.codec) return orig.call(this, cfg);
    return orig.call(this, { ...cfg, codec: nextCodec });
  };

  try {
    Object.defineProperty(Ctor.prototype, "configure", { ...desc, value: wrapped });
  } catch {
    return () => {};
  }

  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    try {
      Object.defineProperty(Ctor.prototype, "configure", desc);
    } catch {
      // Ignore cleanup failures if global prototype was locked.
    }
  };
}

export interface PatchMp4AvcLevelResult {
  patched: boolean;
  originalLevel: number | null;
}

/**
 * Binary patcher rewriting over-labelled MP4 `avcC` `AVCLevelIndication` and embedded
 * SPS NALU `level_idc` bytes (e.g., Chromium/Hardware WebCodecs stamping `0x34` / `0x3e`
 * on 1080p footage -> `0x2a` Level 4.2) so iOS Safari & QuickTime decode immediately.
 */
export function patchMp4AvcLevel(
  bytes: Uint8Array,
  options?: { maxAllowedLevel?: number; targetLevel?: number }
): PatchMp4AvcLevelResult {
  const maxAllowed = options?.maxAllowedLevel ?? AVC_LEVEL_IOS_HARDWARE_CEILING;
  const target = options?.targetLevel ?? AVC_LEVEL_MOBILE_SAFE_TARGET;

  let patched = false;
  let firstObservedLevel: number | null = null;

  for (let i = 0; i + 16 < bytes.length; i++) {
    if (
      bytes[i] !== 0x61 || // 'a'
      bytes[i + 1] !== 0x76 || // 'v'
      bytes[i + 2] !== 0x63 || // 'c'
      bytes[i + 3] !== 0x43 // 'C'
    ) {
      continue;
    }

    const payloadStart = i + 4;
    if (bytes[payloadStart] !== 0x01) continue; // configurationVersion === 1
    const levelOffset = payloadStart + 3;
    const observed = bytes[levelOffset];
    if (observed === undefined) continue;
    if (firstObservedLevel === null) firstObservedLevel = observed;
    if (observed <= maxAllowed) continue;

    bytes[levelOffset] = target;
    patched = true;

    const numSpsByte = bytes[payloadStart + 5];
    if (numSpsByte === undefined) continue;
    const numSps = numSpsByte & 0x1f;
    let cursor = payloadStart + 6;

    for (let s = 0; s < numSps && cursor + 2 <= bytes.length; s++) {
      const hi = bytes[cursor];
      const lo = bytes[cursor + 1];
      if (hi === undefined || lo === undefined) break;
      const spsLen = (hi << 8) | lo;
      cursor += 2;
      if (spsLen < 4 || cursor + spsLen > bytes.length) break;

      const spsLevelOffset = cursor + 3;
      const spsLevel = bytes[spsLevelOffset];
      if (spsLevel !== undefined && spsLevel > maxAllowed) {
        bytes[spsLevelOffset] = target;
      }
      cursor += spsLen;
    }
  }

  return { patched, originalLevel: firstObservedLevel };
}

export interface Mp4AvcProbe {
  level: number;
  width: number | null;
  height: number | null;
}

export function readAvcFromMp4Prefix(bytes: Uint8Array): Mp4AvcProbe | null {
  for (let i = 0; i + 8 < bytes.length; i++) {
    if (
      bytes[i] === 0x61 &&
      bytes[i + 1] === 0x76 &&
      bytes[i + 2] === 0x63 &&
      bytes[i + 3] === 0x43 &&
      bytes[i + 4] === 0x01
    ) {
      const level = bytes[i + 7];
      if (typeof level !== "number") return null;
      const entry = i - AVC_SAMPLE_ENTRY_TO_AVCC_BYTES;
      let width: number | null = null;
      let height: number | null = null;
      if (entry >= 0 && bytes[entry] === 0x61 && bytes[entry + 1] === 0x76 && bytes[entry + 2] === 0x63) {
        const w = ((bytes[entry + 28] ?? 0) << 8) | (bytes[entry + 29] ?? 0);
        const h = ((bytes[entry + 30] ?? 0) << 8) | (bytes[entry + 31] ?? 0);
        if (w > 0 && h > 0) {
          width = w;
          height = h;
        }
      }
      return { level, width, height };
    }
  }
  return null;
}

export function shouldPatchAvcLevelForIos(probe: Mp4AvcProbe | null): boolean {
  if (!probe || probe.level <= AVC_LEVEL_IOS_HARDWARE_CEILING) return false;
  if (probe.width === null || probe.height === null) return true;
  const macroblocks = Math.ceil(probe.width / 16) * Math.ceil(probe.height / 16);
  return macroblocks <= AVC_LEVEL_5_2_MAX_FRAME_MACROBLOCKS;
}

export interface BrowserCodecCapabilities {
  webCodecsAvailable: boolean;
  h264HardwareSupported: boolean;
  h264SoftwareSupported: boolean;
  vp9Supported: boolean;
  aacAudioSupported: boolean;
  opusAudioSupported: boolean;
  filePickerStreamSupported: boolean;
}

/**
 * Probes WebCodecs video/audio capabilities cleanly (including Firefox's occasional lack
 * of `AudioEncoder` AAC `mp4a.40.2` support so MP4/WebM fallbacks pick Opus or PCM safely).
 */
export async function probeExportCodecCapabilities(
  width = 1920,
  height = 1080,
  fps = 30
): Promise<BrowserCodecCapabilities> {
  const filePickerStreamSupported =
    typeof window !== "undefined" &&
    typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === "function";

  const hasVideoEnc = typeof VideoEncoder !== "undefined" && typeof VideoEncoder.isConfigSupported === "function";
  const hasAudioEnc = typeof AudioEncoder !== "undefined" && typeof AudioEncoder.isConfigSupported === "function";

  if (!hasVideoEnc) {
    return {
      webCodecsAvailable: false,
      h264HardwareSupported: false,
      h264SoftwareSupported: false,
      vp9Supported: false,
      aacAudioSupported: false,
      opusAudioSupported: false,
      filePickerStreamSupported,
    };
  }

  const codec = pickMobileSafeAvcCodec(width, height);
  const w = normalizeEvenDimension(width);
  const h = normalizeEvenDimension(height);

  const checkVideo = async (
    c: string,
    hw: "prefer-hardware" | "prefer-software"
  ): Promise<boolean> => {
    try {
      const sup = await VideoEncoder.isConfigSupported({
        codec: c,
        width: w,
        height: h,
        framerate: fps,
        bitrate: computeTargetVideoBitrate(w, h, fps, "social"),
        hardwareAcceleration: hw,
      });
      return Boolean(sup.supported);
    } catch {
      return false;
    }
  };

  const checkAudio = async (c: string): Promise<boolean> => {
    if (!hasAudioEnc) return false;
    try {
      const sup = await AudioEncoder.isConfigSupported({
        codec: c,
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 192_000,
      });
      return Boolean(sup.supported);
    } catch {
      return false;
    }
  };

  const [h264HardwareSupported, h264SoftwareSupported, vp9Supported, aacAudioSupported, opusAudioSupported] =
    await Promise.all([
      checkVideo(codec, "prefer-hardware"),
      checkVideo(codec, "prefer-software"),
      checkVideo("vp09.00.41.08", "prefer-hardware").then((ok) =>
        ok ? true : checkVideo("vp09.00.41.08", "prefer-software")
      ),
      checkAudio("mp4a.40.2"),
      checkAudio("opus"),
    ]);

  return {
    webCodecsAvailable: h264HardwareSupported || h264SoftwareSupported || vp9Supported,
    h264HardwareSupported,
    h264SoftwareSupported,
    vp9Supported,
    aacAudioSupported,
    opusAudioSupported,
    filePickerStreamSupported,
  };
}

export function canUseInMemorySave(byteLength: number): boolean {
  return byteLength > 0 && byteLength <= MAX_IN_MEMORY_EXPORT_BYTES;
}
