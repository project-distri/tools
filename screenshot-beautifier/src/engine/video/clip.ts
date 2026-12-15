/**
 * Screen Recording Clip Pure Geometry & Timeline Helpers
 *
 * Role in DistriDash Screenshot Beautifier:
 * Provides pure, codec-free math and planning utilities for screen recording clips:
 * detecting video-backed scenes, clamping trim in/out points, computing effective timeline
 * durations, mapping clip time into motion timelines, formatting timestamps, and planning
 * container-compatible audio handling (`copy` / `encode` / `none`).
 *
 * Architectural pipeline position:
 * Lightweight shared foundation imported by UI trimmers, `animation/timeline.ts`,
 * `animation/presets.ts`, `animation/export.ts`, and `video/export.ts` so initial app
 * boot never pulls heavy video encoder/demuxer bundles into the critical path.
 *
 * Data flow & invariants:
 * - {@link MIN_CLIP_SECONDS} (`0.2s`) and {@link MAX_CLIP_SECONDS} (`600s`) bound valid
 *   trimmed intervals; {@link trimClip} enforces the minimum span and rounds endpoints
 *   to millisecond precision (`0.001s`).
 * - {@link motionTimeInClip} keeps non-periodic keyframe animations clamped just below
 *   `spec.duration` (`* (1 - 1e-9)`) so modulo wrapping in `motionFrame` never jumps
 *   back to `t = 0` when a video clip outlasts a one-shot card entrance.
 *
 * Primary exports:
 * {@link MIN_CLIP_SECONDS}, {@link MAX_CLIP_SECONDS}, {@link MAX_VIDEO_BYTES},
 * {@link STILL_MOTION_ID}, {@link sceneClip}, {@link isVideoScene}, {@link clipLength},
 * {@link timelineDuration}, {@link sourceTime}, {@link motionTimeInClip}, {@link createClip},
 * {@link trimClip}, {@link formatClipTime}, {@link AudioPlan}, {@link audioPlan}.
 */
import type { AnimationSpec, Scene, VideoClip } from "../scene/types";

/** Shortest permissible trimmed screen recording duration in seconds. */
export const MIN_CLIP_SECONDS = 0.2;

/** Maximum supported screen recording duration in seconds (10 minutes). */
export const MAX_CLIP_SECONDS = 600;

/** Maximum allowed imported video file size in bytes (1 GiB). */
export const MAX_VIDEO_BYTES = 1024 * 1024 * 1024;

/** Identifier of the static motion preset used when playing a video with a steady card. */
export const STILL_MOTION_ID = "still";

/**
 * Extract the {@link VideoClip} descriptor from a scene when `content` references an
 * imported video asset, or `null` for static image/code/post scenes.
 *
 * @param scene Scene slice containing `content`.
 * @returns Active {@link VideoClip} metadata or `null`.
 */
export function sceneClip(scene: Pick<Scene, "content">): VideoClip | null {
  return scene.content.kind === "image" ? (scene.content.clip ?? null) : null;
}

/**
 * Return `true` when the scene's primary content is backed by a video clip.
 *
 * @param scene Scene slice containing `content`.
 * @returns Whether {@link sceneClip} is non-null.
 */
export function isVideoScene(scene: Pick<Scene, "content">): boolean {
  return sceneClip(scene) !== null;
}

/**
 * Compute the trimmed playback duration of a {@link VideoClip}, clamped to at least {@link MIN_CLIP_SECONDS}.
 *
 * @param clip Video clip trim descriptor.
 * @returns Trimmed duration in seconds (`>= 0.2`).
 */
export function clipLength(clip: VideoClip): number {
  return Math.max(MIN_CLIP_SECONDS, clip.end - clip.start);
}

/**
 * Resolve the authoritative animation/export timeline duration for a scene:
 * trimmed clip length for video scenes, otherwise `scene.animation?.duration` (default `3.5s`).
 *
 * @param scene Scene slice with `content` and optional `animation`.
 * @returns Timeline duration in seconds.
 */
export function timelineDuration(scene: Pick<Scene, "content" | "animation">): number {
  const clip = sceneClip(scene);
  if (clip) return clipLength(clip);
  return scene.animation?.duration ?? 3.5;
}

/**
 * Map a relative timeline offset `t` (seconds from clip trim start) to an absolute
 * source video timestamp clamped to `[clip.start, clip.end]`.
 *
 * @param clip Video clip trim descriptor.
 * @param t Elapsed seconds since trimmed clip start.
 * @returns Absolute timestamp inside the source recording.
 */
export function sourceTime(clip: VideoClip, t: number): number {
  return Math.min(clip.end, Math.max(clip.start, clip.start + t));
}

/**
 * Map elapsed video clip time `t` onto the motion preset clock.
 * Periodic presets wrap naturally across the full clip, whereas one-shot presets hold at
 * their settled end pose once `t` reaches `spec.duration`.
 *
 * @param spec Active {@link AnimationSpec}.
 * @param periodic Whether the preset repeats seamlessly (`MotionPreset.periodic`).
 * @param t Elapsed clip playback time in seconds.
 * @returns Effective timestamp passed to `motionFrame()`.
 */
export function motionTimeInClip(spec: AnimationSpec, periodic: boolean, t: number): number {
  if (periodic) return t;
  // Subtract 1e-9 epsilon so `t % D` in `motionFrame` lands at phase ~1 instead of wrapping to 0.
  return Math.min(Math.max(0, t), Math.max(0.2, spec.duration) * (1 - 1e-9));
}

/**
 * Construct an initial untrimmed {@link VideoClip} for a newly imported recording.
 *
 * @param duration Probed source video duration in seconds.
 * @param audio Whether the recording contains an audio track.
 * @returns Initialized {@link VideoClip} covering `[0, clampedDuration]`.
 */
export function createClip(duration: number, audio: boolean): VideoClip {
  const d = Math.min(MAX_CLIP_SECONDS, Math.max(MIN_CLIP_SECONDS, duration));
  return { duration: d, start: 0, end: d, audio, muted: false };
}

/**
 * Update `start` and/or `end` trim handles on a {@link VideoClip} while enforcing bounds
 * `[0, clip.duration]`, preserving at least {@link MIN_CLIP_SECONDS} of span, and rounding
 * timestamps to millisecond precision.
 *
 * @param clip Existing clip state.
 * @param patch Partial trim update for `start` and/or `end`.
 * @returns New immutable {@link VideoClip} with validated trim boundaries.
 */
export function trimClip(
  clip: VideoClip,
  patch: Partial<Pick<VideoClip, "start" | "end">>,
): VideoClip {
  const d = clip.duration;
  let start = Math.max(0, Math.min(d - MIN_CLIP_SECONDS, patch.start ?? clip.start));
  let end = Math.max(MIN_CLIP_SECONDS, Math.min(d, patch.end ?? clip.end));
  if (end - start < MIN_CLIP_SECONDS) {
    if (patch.start !== undefined && patch.end === undefined) start = end - MIN_CLIP_SECONDS;
    else end = Math.min(d, start + MIN_CLIP_SECONDS);
  }
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  return { ...clip, start: round3(start), end: round3(end) };
}

/**
 * Format a clip timestamp in seconds for scrubber readouts (`"4.2s"` under 1 minute,
 * `"1:04.2"` at or above 1 minute).
 *
 * @param seconds Non-negative timestamp or duration in seconds.
 * @returns Compact human-readable timecode string.
 */
export function formatClipTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  return m > 0 ? `${m}:${rem.toFixed(1).padStart(4, "0")}` : `${rem.toFixed(1)}s`;
}

/**
 * Discriminated plan instructing the video exporter how to handle source audio tracks:
 * - `"none"`: discard audio (no track present or user muted clip).
 * - `"copy"`: stream-copy audio packets without re-encoding when codec matches container.
 * - `"encode"`: transcode audio to container-native `"aac"` (MP4) or `"opus"` (WebM) at 128 kbps.
 */
export type AudioPlan =
  | { mode: "none" }
  | { mode: "copy" }
  | { mode: "encode"; codec: "aac" | "opus"; bitrate: number };

/**
 * Choose the optimal {@link AudioPlan} for an exported MP4 or WebM container given the
 * source audio codec and clip mute state.
 *
 * @param format Target video container (`"mp4"` or `"webm"`).
 * @param audioCodec Detected source audio codec identifier, or `null` if no audio track exists.
 * @param clip Active {@link VideoClip} carrying `audio` and `muted` flags.
 * @returns Audio disposition plan for `mediabunny.Conversion`.
 */
export function audioPlan(
  format: "mp4" | "webm",
  audioCodec: string | null,
  clip: VideoClip,
): AudioPlan {
  if (!clip.audio || clip.muted || !audioCodec) return { mode: "none" };
  if (format === "mp4") {
    return audioCodec === "aac"
      ? { mode: "copy" }
      : { mode: "encode", codec: "aac", bitrate: 128_000 };
  }
  return audioCodec === "opus"
    ? { mode: "copy" }
    : { mode: "encode", codec: "opus", bitrate: 128_000 };
}
