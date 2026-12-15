/**
 * Screen Recording Clip Pure Geometry & Timeline Helpers
 * Ported closely from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 * Keeps trim clamping, timeline duration calculation, and audio planning pure without
 * importing heavy video codecs on initial page load.
 */
import type { AnimationSpec, Scene, VideoClip } from "../scene/types";

export const MIN_CLIP_SECONDS = 0.2;
export const MAX_CLIP_SECONDS = 600;
export const MAX_VIDEO_BYTES = 1024 * 1024 * 1024;
export const STILL_MOTION_ID = "still";

export function sceneClip(scene: Pick<Scene, "content">): VideoClip | null {
  return scene.content.kind === "image" ? (scene.content.clip ?? null) : null;
}

export function isVideoScene(scene: Pick<Scene, "content">): boolean {
  return sceneClip(scene) !== null;
}

export function clipLength(clip: VideoClip): number {
  return Math.max(MIN_CLIP_SECONDS, clip.end - clip.start);
}

export function timelineDuration(scene: Pick<Scene, "content" | "animation">): number {
  const clip = sceneClip(scene);
  if (clip) return clipLength(clip);
  return scene.animation?.duration ?? 3.5;
}

export function sourceTime(clip: VideoClip, t: number): number {
  return Math.min(clip.end, Math.max(clip.start, clip.start + t));
}

export function motionTimeInClip(spec: AnimationSpec, periodic: boolean, t: number): number {
  if (periodic) return t;
  return Math.min(Math.max(0, t), Math.max(0.2, spec.duration) * (1 - 1e-9));
}

export function createClip(duration: number, audio: boolean): VideoClip {
  const d = Math.min(MAX_CLIP_SECONDS, Math.max(MIN_CLIP_SECONDS, duration));
  return { duration: d, start: 0, end: d, audio, muted: false };
}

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

export function formatClipTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  return m > 0 ? `${m}:${rem.toFixed(1).padStart(4, "0")}` : `${rem.toFixed(1)}s`;
}

export type AudioPlan =
  | { mode: "none" }
  | { mode: "copy" }
  | { mode: "encode"; codec: "aac" | "opus"; bitrate: number };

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
