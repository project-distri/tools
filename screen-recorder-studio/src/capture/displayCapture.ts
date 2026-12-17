/**
 * @module capture/displayCapture
 *
 * Resilient browser screen, window, and tab capture acquisition with a 3-tier constraint
 * ladder, synchronous-vs-async macrotask cancellation guard, adaptive MediaRecorder codec
 * negotiation (`videoKeyFrameIntervalDuration: 2000`), and device enumeration helpers.
 */

export type DisplayTargetPreference = "screen" | "window" | "tab";

export const RECORDING_TIMESLICE_MS = 2000;
export const RECORDING_TIMESLICE_GUARD_MS = 4000;
export const KEYFRAME_INTERVAL_MS = 2000;

export const DISPLAY_MEDIA_IDEAL = {
  width: 1920,
  height: 1080,
  frameRate: 60,
} as const;

export const DISPLAY_MEDIA_VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: DISPLAY_MEDIA_IDEAL.width },
  height: { ideal: DISPLAY_MEDIA_IDEAL.height },
  frameRate: { ideal: DISPLAY_MEDIA_IDEAL.frameRate },
};

// Prioritize real-time 60fps-capable codecs (hardware H.264 / low-CPU VP8) ahead of heavy CPU VP9/AV1
export const WEBM_MIME_TYPES_WITH_AUDIO = [
  "video/webm;codecs=h264,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=av1,opus",
  "video/webm",
] as const;

export const WEBM_MIME_TYPES_VIDEO_ONLY = [
  "video/webm;codecs=h264",
  "video/webm;codecs=vp8",
  "video/webm;codecs=vp9",
  "video/webm;codecs=av1",
  "video/webm",
] as const;

export const MP4_MIME_TYPES_WITH_AUDIO = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4;codecs=avc1.4d002a,mp4a.40.2",
  "video/mp4",
] as const;

export const MP4_MIME_TYPES_VIDEO_ONLY = [
  "video/mp4;codecs=avc1.42E01E",
  "video/mp4;codecs=avc1.4d002a",
  "video/mp4",
] as const;

/** Selected recording container format and codecs supported by the active browser. */
export interface RecordingPipelineSelection {
  container: "webm" | "mp4";
  mimeType: string;
  fileExtension: "webm" | "mp4";
  videoCodec: string;
  audioCodec: string | null;
}

/** Extended `MediaRecorderOptions` supporting Chromium's experimental keyframe cadence hint. */
export interface ExtendedMediaRecorderOptions extends MediaRecorderOptions {
  videoKeyFrameIntervalDuration?: number;
}

/** Constraints and target hint passed to `acquireDisplayStream`. */
export interface DisplayCaptureOptions {
  target: DisplayTargetPreference;
  includeSystemAudio: boolean;
  onSystemAudioFallback?: () => void;
  /** Optional custom mediaDevices override for deterministic tests. */
  getDisplayMediaFn?: (constraints: DisplayMediaStreamOptions) => Promise<MediaStream>;
}

/** Normalized audio/video device metadata surfaced by `enumerateCaptureDevices`. */
export interface EnumeratedDeviceOption {
  deviceId: string;
  label: string;
  kind: "audioinput" | "videoinput";
}

function getErrorName(error: unknown): string {
  if (error instanceof DOMException) return error.name;
  if (error && typeof error === "object" && "name" in error) {
    return String((error as { name: unknown }).name);
  }
  return "";
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error ?? "");
}

/** Returns true when a `getDisplayMedia` rejection reflects user cancellation or denied prompt. */
export function isUserCancellationError(error: unknown): boolean {
  const name = getErrorName(error);
  const message = getErrorMessage(error).toLowerCase();
  if (name === "AbortError" || name === "NotAllowedError") return true;
  return (
    message.includes("permission denied") ||
    message.includes("cancelled") ||
    message.includes("canceled") ||
    message.includes("user denied")
  );
}

/**
 * Classifies errors emitted synchronously before the next macrotask turn as constraint
 * incompatibilities rather than interactive user picker cancellations.
 */
export function shouldRetryDisplayMediaWithoutPreferences(
  error: unknown,
  rejectedBeforeNextTask: boolean
): boolean {
  if (rejectedBeforeNextTask) {
    const name = getErrorName(error);
    if (name === "NotAllowedError") return false;
    return true;
  }
  const name = getErrorName(error);
  return (
    name === "TypeError" ||
    name === "OverconstrainedError" ||
    name === "ConstraintNotSatisfiedError" ||
    name === "NotSupportedError"
  );
}

/**
 * Wraps `getDisplayMedia` inside a `setTimeout(0)` macrotask guard so we know with high
 * confidence whether a failure happened synchronously (unsupported option dictionary) versus
 * asynchronously after the user dismissed the OS screen-picker dialog (preventing a phantom
 * second picker).
 */
async function invokeDisplayPickerOnce(
  getDisplayMediaFn: (constraints: DisplayMediaStreamOptions) => Promise<MediaStream>,
  constraints: DisplayMediaStreamOptions
): Promise<{ stream?: MediaStream; error?: unknown; rejectedBeforeNextTask: boolean }> {
  let nextTaskReached = false;
  const timer = globalThis.setTimeout(() => {
    nextTaskReached = true;
  }, 0);
  try {
    const stream = await getDisplayMediaFn(constraints);
    return { stream, rejectedBeforeNextTask: !nextTaskReached };
  } catch (error) {
    return { error, rejectedBeforeNextTask: !nextTaskReached };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function targetToDisplaySurface(target: DisplayTargetPreference): "monitor" | "window" | "browser" {
  if (target === "tab") return "browser";
  if (target === "window") return "window";
  return "monitor";
}

/**
 * Acquires a display `MediaStream` via a 3-tier constraint ladder:
 * 1. Rich Chromium hint dictionary (`displaySurface`, `surfaceSwitching`, `systemAudio`).
 * 2. Clean standard `{ video: DISPLAY_MEDIA_VIDEO_CONSTRAINTS, audio: includeSystemAudio }`.
 * 3. Video-only fallback `{ video: DISPLAY_MEDIA_VIDEO_CONSTRAINTS, audio: false }` with callback.
 */
export async function acquireDisplayStream(
  options: DisplayCaptureOptions
): Promise<MediaStream> {
  const getDisplayMediaFn =
    options.getDisplayMediaFn ??
    (typeof navigator !== "undefined" && navigator.mediaDevices?.getDisplayMedia
      ? (c: DisplayMediaStreamOptions) => navigator.mediaDevices.getDisplayMedia(c)
      : null);

  if (!getDisplayMediaFn) {
    throw new Error(
      "Screen capture (getDisplayMedia) is unavailable in this browser context. Open via HTTPS or localhost."
    );
  }

  const displaySurface = targetToDisplaySurface(options.target);
  const preferredConstraints: Record<string, unknown> = {
    video: {
      ...DISPLAY_MEDIA_VIDEO_CONSTRAINTS,
      displaySurface,
    },
    audio: options.includeSystemAudio,
    surfaceSwitching: "include",
    selfBrowserSurface: options.target === "tab" ? "include" : "exclude",
    monitorTypeSurfaces: "include",
    systemAudio: options.includeSystemAudio ? "include" : "exclude",
    suppressLocalAudioPlayback: false,
  };

  const firstAttempt = await invokeDisplayPickerOnce(
    getDisplayMediaFn,
    preferredConstraints as DisplayMediaStreamOptions
  );
  if (firstAttempt.stream) return firstAttempt.stream;

  const firstError = firstAttempt.error;
  if (
    !shouldRetryDisplayMediaWithoutPreferences(firstError, firstAttempt.rejectedBeforeNextTask)
  ) {
    throw firstError;
  }

  const standardConstraints: DisplayMediaStreamOptions = {
    video: DISPLAY_MEDIA_VIDEO_CONSTRAINTS,
    audio: options.includeSystemAudio,
  };

  const secondAttempt = await invokeDisplayPickerOnce(getDisplayMediaFn, standardConstraints);
  if (secondAttempt.stream) return secondAttempt.stream;

  const secondError = secondAttempt.error;
  if (!options.includeSystemAudio) {
    throw secondError;
  }

  const audiolessRetryEligible =
    shouldRetryDisplayMediaWithoutPreferences(secondError, secondAttempt.rejectedBeforeNextTask) ||
    getErrorName(secondError) === "NotReadableError" ||
    getErrorName(secondError) === "NotFoundError";

  if (!audiolessRetryEligible) {
    throw secondError;
  }

  const thirdAttempt = await invokeDisplayPickerOnce(getDisplayMediaFn, {
    video: DISPLAY_MEDIA_VIDEO_CONSTRAINTS,
    audio: false,
  });
  if (thirdAttempt.stream) {
    options.onSystemAudioFallback?.();
    return thirdAttempt.stream;
  }
  throw thirdAttempt.error ?? secondError;
}

/** Acquires a clear voice microphone stream with echo/noise filtering enabled. */
export async function acquireMicrophoneStream(deviceId?: string): Promise<MediaStream> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Microphone capture is unavailable in this browser.");
  }
  return navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  });
}

/** Acquires a 16:9 720p webcam feed for Studio separate track or Instant corner overlay. */
export async function acquireCameraStream(deviceId?: string): Promise<MediaStream> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Webcam capture is unavailable in this browser.");
  }
  return navigator.mediaDevices.getUserMedia({
    video: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
    },
    audio: false,
  });
}

/** Enumerates currently visible microphones and cameras without forcing extra prompts. */
export async function enumerateCaptureDevices(): Promise<{
  microphones: EnumeratedDeviceOption[];
  cameras: EnumeratedDeviceOption[];
}> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
    return { microphones: [], cameras: [] };
  }
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const microphones: EnumeratedDeviceOption[] = [];
  const cameras: EnumeratedDeviceOption[] = [];

  for (const d of devices) {
    if (d.kind === "audioinput") {
      microphones.push({
        deviceId: d.deviceId,
        label: d.label || `Microphone ${microphones.length + 1}`,
        kind: "audioinput",
      });
    } else if (d.kind === "videoinput") {
      cameras.push({
        deviceId: d.deviceId,
        label: d.label || `Camera ${cameras.length + 1}`,
        kind: "videoinput",
      });
    }
  }
  return { microphones, cameras };
}

/** Infers short video/audio codec tags from a MediaRecorder MIME string. */
export function describeRecordingCodecs(
  mimeType: string,
  hasAudio: boolean
): { videoCodec: string; audioCodec: string | null } {
  const lower = mimeType.toLowerCase();
  let videoCodec = lower.includes("mp4") ? "avc1" : "vp9";
  if (lower.includes("vp8")) videoCodec = "vp8";
  else if (lower.includes("av1")) videoCodec = "av1";
  else if (lower.includes("h264") || lower.includes("avc1")) videoCodec = "h264";
  else if (lower.includes("vp9")) videoCodec = "vp9";

  const audioCodec = !hasAudio ? null : lower.includes("mp4") ? "aac" : "opus";
  return { videoCodec, audioCodec };
}

/** Selects the best supported MediaRecorder container & codecs given current browser support. */
export function selectRecordingPipelineFromSupport(
  hasAudio: boolean,
  isTypeSupported: (mimeType: string) => boolean,
  preferredContainer: "webm" | "mp4" = "webm"
): RecordingPipelineSelection | null {
  const webmCandidates = hasAudio ? WEBM_MIME_TYPES_WITH_AUDIO : WEBM_MIME_TYPES_VIDEO_ONLY;
  const mp4Candidates = hasAudio ? MP4_MIME_TYPES_WITH_AUDIO : MP4_MIME_TYPES_VIDEO_ONLY;

  const order: readonly string[] =
    preferredContainer === "mp4"
      ? [...mp4Candidates, ...webmCandidates]
      : [...webmCandidates, ...mp4Candidates];

  for (const mimeType of order) {
    if (isTypeSupported(mimeType)) {
      const container: "webm" | "mp4" = mimeType.startsWith("video/mp4") ? "mp4" : "webm";
      const { videoCodec, audioCodec } = describeRecordingCodecs(mimeType, hasAudio);
      return {
        container,
        mimeType,
        fileExtension: container,
        videoCodec,
        audioCodec,
      };
    }
  }
  return null;
}

/** Probes browser `MediaRecorder.isTypeSupported` and selects the best container/codec pair. */
export function selectRecordingPipeline(
  hasAudio: boolean,
  preferredContainer: "webm" | "mp4" = "webm"
): RecordingPipelineSelection | null {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return null;
  }
  return selectRecordingPipelineFromSupport(
    hasAudio,
    (mime) => MediaRecorder.isTypeSupported(mime),
    preferredContainer
  );
}

/**
 * Computes resolution-aware `MediaRecorder` options forcing `2000 ms` keyframes so downstream
 * trims and WebCodecs re-muxing seek cleanly.
 */
export function getMediaRecorderOptions(
  mimeType: string,
  stream?: MediaStream
): ExtendedMediaRecorderOptions {
  const track = stream?.getVideoTracks?.()[0];
  const settings = track?.getSettings?.();
  const pixels = (settings?.width ?? 1920) * (settings?.height ?? 1080);
  const fps = settings?.frameRate ?? 30;
  const baseMbps = pixels >= 3840 * 2160 ? 28 : pixels >= 2560 * 1440 ? 20 : 14;
  const videoBitsPerSecond = Math.round((fps >= 50 ? baseMbps * 1.4 : baseMbps) * 1_000_000);

  return {
    mimeType,
    videoBitsPerSecond,
    audioBitsPerSecond: 192_000,
    videoKeyFrameIntervalDuration: KEYFRAME_INTERVAL_MS,
  };
}

/**
 * Instantiates `MediaRecorder` with automatic option degradation when the runtime throws
 * `NotSupportedError` (or any constructor rejection) for experimental fields like
 * `videoKeyFrameIntervalDuration` or explicit `audioBitsPerSecond`.
 */
export function createMediaRecorderWithFallback(
  stream: MediaStream,
  mimeType: string,
  RecorderCtor: new (stream: MediaStream, options?: ExtendedMediaRecorderOptions) => MediaRecorder = MediaRecorder
): MediaRecorder {
  const full = getMediaRecorderOptions(mimeType, stream);
  const candidates: Array<ExtendedMediaRecorderOptions | undefined> = [
    full,
    {
      mimeType: full.mimeType,
      videoBitsPerSecond: full.videoBitsPerSecond,
      audioBitsPerSecond: full.audioBitsPerSecond,
    },
    {
      mimeType: full.mimeType,
      videoBitsPerSecond: full.videoBitsPerSecond,
    },
    mimeType ? { mimeType } : undefined,
    undefined,
  ];

  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return candidate ? new RecorderCtor(stream, candidate) : new RecorderCtor(stream);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Failed to construct MediaRecorder with supported options.");
}

/** Produces a concise user-facing error message for capture failures. */
export function getCaptureErrorMessage(error: unknown, targetLabel = "screen"): string {
  if (isUserCancellationError(error)) {
    return `Screen share cancelled before recording started (${targetLabel}).`;
  }
  const msg = getErrorMessage(error);
  if (!msg) return `Unable to access ${targetLabel} capture.`;
  if (msg.toLowerCase().includes("notfound") || getErrorName(error) === "NotFoundError") {
    return `No available capture source or device was found.`;
  }
  return msg;
}
