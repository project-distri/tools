/**
 * @module audio/useAudioPreviewSync
 *
 * Pitch-preserving multi-track audio preview synchronizer for the timeline editor.
 *
 * Key architectural rules:
 * 1. Direct HTMLMediaElement playback WITHOUT wrapping in `MediaElementAudioSourceNode`
 *    during speed-altered preview — Chromium silently ignores `preservesPitch = true`
 *    whenever a media element is routed into Web Audio, causing speed-changed speech
 *    to shift pitch or stutter.
 * 2. Coalesced WeakMap seek scheduling (`syncPreviewAudioTime`) prevents cancelling
 *    an in-flight `seeking` operation on rapid scrub frames while latching the latest target.
 * 3. `SOURCES_SEEK_GAP_SEC` tolerance & paused drift threshold (`0.04s`) prevent audible
 *    re-seeking flutter during steady playback while snapping crisply on scrub/cut jumps.
 * 4. Smooth lookahead-style `MUSIC_DUCK` gain envelope (`-10 dB`, `0.5s` hold,
 *    `0.25s` attack, `0.6s` release) attenuates background music when voiceover or
 *    speech captions are active.
 */
import { useEffect, useRef } from "react";
import type { AudioRegion, CaptionCue, ClipRegion, StudioMediaAsset, StudioProject } from "../schema/project";
import { resolveProjectMediaBlob } from "../storage/projectPersistence";

export const SOURCE_AUDIO_PREVIEW_PAUSED_SEEK_DRIFT_SECONDS = 0.04;
export const SOURCE_AUDIO_PREVIEW_LIVE_SEEK_DRIFT_SECONDS = 0.9;
export const USER_AUDIO_PREVIEW_SEEK_DRIFT_SECONDS = 0.2;
export const SOURCES_SEEK_GAP_SEC = 5;

export const MUSIC_DUCK_CONFIG = {
  depthDb: -10,
  thresholdDbfs: -35,
  holdSec: 0.5,
  attackSec: 0.25,
  releaseSec: 0.6,
} as const;

interface PendingSeek {
  targetTime: number;
  src: string;
  pauseBeforeSeek: boolean;
  onSettled: () => void;
}

const pendingSeeks = new WeakMap<HTMLMediaElement, PendingSeek>();

interface ExtendedMediaElement extends HTMLMediaElement {
  webkitPreservesPitch?: boolean;
  mozPreservesPitch?: boolean;
}

/**
 * Forces browser time-domain pitch preservation so speed-adjusted timeline clips
 * keep natural human speech formants across 0.25x-4.0x preview speeds.
 */
export function enablePitchPreservingPlayback(media: HTMLMediaElement): void {
  const ext = media as ExtendedMediaElement;
  try {
    ext.preservesPitch = true;
    ext.webkitPreservesPitch = true;
    ext.mozPreservesPitch = true;
  } catch {
    // Non-critical if browser restricts property assignment on detached elements.
  }
}

/**
 * Coalesces rapid scrub/sync seeks on an HTMLMediaElement without interrupting
 * an unfinished seek operation (`media.seeking === true`).
 */
export function syncPreviewAudioTime(
  media: HTMLMediaElement,
  targetTime: number,
  tolerance = USER_AUDIO_PREVIEW_SEEK_DRIFT_SECONDS,
  pauseBeforeSeek = false
): void {
  const clampedTarget = Number.isFinite(targetTime) ? Math.max(0, targetTime) : 0;
  const activeSrc = media.currentSrc || media.src;
  const pending = pendingSeeks.get(media);

  if (media.seeking) {
    if (pending) {
      pending.targetTime = clampedTarget;
      pending.src = activeSrc;
      pending.pauseBeforeSeek ||= pauseBeforeSeek;
      return;
    }

    const nextPending: PendingSeek = {
      targetTime: clampedTarget,
      src: activeSrc,
      pauseBeforeSeek,
      onSettled: () => {
        media.removeEventListener("seeked", nextPending.onSettled);
        pendingSeeks.delete(media);
        if ((media.currentSrc || media.src) !== nextPending.src) {
          return;
        }
        const safeTime = clampToElementDuration(nextPending.targetTime, media);
        if (Math.abs(media.currentTime - safeTime) > 0.01) {
          if (nextPending.pauseBeforeSeek && !media.paused) {
            media.pause();
          }
          media.currentTime = safeTime;
        }
      },
    };
    pendingSeeks.set(media, nextPending);
    media.addEventListener("seeked", nextPending.onSettled);
    return;
  }

  const safeTarget = clampToElementDuration(clampedTarget, media);
  if (Math.abs(media.currentTime - safeTarget) > tolerance) {
    if (pauseBeforeSeek && !media.paused) {
      media.pause();
    }
    media.currentTime = safeTarget;
  }
}

function clampToElementDuration(targetSec: number, media: HTMLMediaElement): number {
  const duration = media.duration;
  if (!Number.isFinite(duration) || duration <= 0) {
    return Math.max(0, targetSec);
  }
  return Math.max(0, Math.min(Math.max(0, duration - 0.01), targetSec));
}

/**
 * Bounded micro-rate adjustment for companion audio beds to softly converge drift
 * without hard seeks unless drift crosses `USER_AUDIO_PREVIEW_SEEK_DRIFT_SECONDS`.
 */
export function getMediaSyncPlaybackRate(
  baseRate: number,
  currentTimeSec: number,
  targetTimeSec: number
): number {
  const drift = targetTimeSec - currentTimeSec;
  if (Math.abs(drift) < 0.025 || Math.abs(drift) > USER_AUDIO_PREVIEW_SEEK_DRIFT_SECONDS) {
    return baseRate;
  }
  const nudge = Math.max(-0.04, Math.min(0.04, drift * 0.25));
  return Math.max(0.25, Math.min(4, baseRate + nudge));
}

/**
 * Converts a decibel level to a linear amplitude gain multiplier.
 */
export function dbToLinearGain(db: number): number {
  if (!Number.isFinite(db)) return 1;
  return Math.pow(10, db / 20);
}

/**
 * Advances the smooth music-ducking attenuation envelope in dB toward `-10 dB`
 * during speech + `0.5s` hold (`0.25s` attack) or back toward `0 dB` (`0.6s` release).
 */
export function stepMusicDuckDb(
  currentDb: number,
  speechActive: boolean,
  sinceLastSpeechSec: number,
  frameSec: number
): number {
  const dt = Math.max(0, frameSec);
  if (dt === 0) return currentDb;

  const shouldDuck = speechActive || sinceLastSpeechSec <= MUSIC_DUCK_CONFIG.holdSec;
  if (shouldDuck) {
    const step = (Math.abs(MUSIC_DUCK_CONFIG.depthDb) / MUSIC_DUCK_CONFIG.attackSec) * dt;
    return Math.max(MUSIC_DUCK_CONFIG.depthDb, currentDb - step);
  }
  const step = (Math.abs(MUSIC_DUCK_CONFIG.depthDb) / MUSIC_DUCK_CONFIG.releaseSec) * dt;
  return Math.min(0, currentDb + step);
}

/**
 * Evaluates linear fade-in/fade-out gain envelope `[0, 2]` for an AudioRegion at `playheadMs`.
 */
export function computeAudioRegionEnvelopeGain(
  region: AudioRegion,
  playheadMs: number
): number {
  if (playheadMs < region.startMs || playheadMs >= region.endMs) {
    return 0;
  }
  const durationMs = Math.max(1, region.endMs - region.startMs);
  const relMs = playheadMs - region.startMs;
  const remMs = region.endMs - playheadMs;

  let env = 1;
  if (region.fadeInMs > 0) {
    const fadeIn = Math.min(region.fadeInMs, durationMs * 0.5);
    if (relMs < fadeIn) {
      env = Math.min(env, relMs / Math.max(1, fadeIn));
    }
  }
  if (region.fadeOutMs > 0) {
    const fadeOut = Math.min(region.fadeOutMs, durationMs * 0.5);
    if (remMs < fadeOut) {
      env = Math.min(env, remMs / Math.max(1, fadeOut));
    }
  }
  return Math.max(0, Math.min(2, region.gain * env));
}

/** Resolved timeline-to-source clip time mapping returned by `resolveClipSourceTimeSec`. */
export interface ClipAudioMapping {
  clip: ClipRegion | null;
  sourceTimeSec: number;
  inClip: boolean;
}

/**
 * Resolves which non-destructive ClipRegion spans `playheadMs` and what source
 * timestamp (accounting for clip speed and source trim) corresponds to that moment.
 */
export function resolveClipSourceTimeSec(
  playheadMs: number,
  clips: ClipRegion[]
): ClipAudioMapping {
  for (const clip of clips) {
    if (playheadMs >= clip.startMs && playheadMs < clip.endMs) {
      const sourceStartMs = clip.sourceStartMs ?? clip.startMs;
      const offsetMs = (playheadMs - clip.startMs) * clip.speed;
      return {
        clip,
        sourceTimeSec: Math.max(0, (sourceStartMs + offsetMs) / 1000),
        inClip: true,
      };
    }
  }
  return { clip: null, sourceTimeSec: 0, inClip: false };
}

/**
 * Determines whether speech is active at `playheadMs` based on speech-bearing
 * audio regions (`mic`, `pocket-tts`) or generated/edited caption cues.
 */
export function isSpeechActiveAtTime(
  playheadMs: number,
  audioRegions: AudioRegion[],
  captionCues: CaptionCue[]
): boolean {
  for (const cue of captionCues) {
    if (playheadMs >= cue.startMs && playheadMs <= cue.endMs) {
      return true;
    }
  }
  for (const region of audioRegions) {
    if (
      (region.kind === "mic" || region.kind === "pocket-tts") &&
      playheadMs >= region.startMs &&
      playheadMs <= region.endMs &&
      region.gain > 0.01
    ) {
      return true;
    }
  }
  return false;
}

/** Hook configuration synchronizing preview multi-track audio and source video audio with playback state. */
export interface UseAudioPreviewSyncOptions {
  project: StudioProject;
  playheadMs: number;
  playing: boolean;
  masterVolume?: number;
  muted?: boolean;
  /** Optional override to sync primary screen asset's own audio track alongside regions. */
  syncPrimaryClipAudio?: boolean;
}

/**
 * Synchronizes multi-track `AudioRegion`s (`music`, `pocket-tts`, `mic`, `system`, `sfx`)
 * and optional clip source audio using unrouted `HTMLAudioElement`s with
 * `preservesPitch = true` so Chromium preserves pitch on speed-altered segments.
 */
export function useAudioPreviewSync({
  project,
  playheadMs,
  playing,
  masterVolume = 1,
  muted = false,
  syncPrimaryClipAudio = false,
}: UseAudioPreviewSyncOptions): void {
  const userElementsRef = useRef(new Map<string, HTMLAudioElement>());
  const userUrlsRef = useRef(new Map<string, { assetKey: string; url: string }>());
  const sourceElementRef = useRef<HTMLAudioElement | null>(null);
  const sourceAssetKeyRef = useRef<string | null>(null);
  const sourceUrlRef = useRef<string | null>(null);
  const duckStateRef = useRef<{ currentDb: number; sinceSpeechSec: number; lastPlayheadMs: number }>({
    currentDb: 0,
    sinceSpeechSec: 10,
    lastPlayheadMs: 0,
  });

  const audioRegions = project.timeline.audioRegions;
  const assets = project.assets;
  const clips = project.timeline.clipRegions;
  const captionCues = project.timeline.captionCues;
  const audioDuckMusic = project.timeline.appearance.audioDuckMusic;
  const activeClipAssetId = resolveClipSourceTimeSec(playheadMs, clips).clip?.assetId ?? null;

  // 1. Resolve & tear down per-region HTMLAudioElements whenever assets or regions change.
  useEffect(() => {
    let cancelled = false;
    const activeRegionIds = new Set<string>();
    const assetsById = new Map<string, StudioMediaAsset>(assets.map((a) => [a.id, a]));

    for (const region of audioRegions) {
      if (!region.assetId) continue;
      const asset = assetsById.get(region.assetId);
      if (!asset) continue;
      activeRegionIds.add(region.id);

      const assetKey = `${asset.id}:${asset.storageKey}`;
      let audio = userElementsRef.current.get(region.id);
      if (!audio) {
        audio = new Audio();
        audio.preload = "auto";
        enablePitchPreservingPlayback(audio);
        userElementsRef.current.set(region.id, audio);
      }

      const existingUrl = userUrlsRef.current.get(region.id);
      if (!existingUrl || existingUrl.assetKey !== assetKey) {
        if (existingUrl) {
          URL.revokeObjectURL(existingUrl.url);
          userUrlsRef.current.delete(region.id);
        }
        void resolveProjectMediaBlob(asset).then((blob) => {
          if (cancelled || !blob) return;
          const targetAudio = userElementsRef.current.get(region.id);
          if (!targetAudio) return;
          const url = URL.createObjectURL(blob);
          const stale = userUrlsRef.current.get(region.id);
          if (stale) URL.revokeObjectURL(stale.url);
          userUrlsRef.current.set(region.id, { assetKey, url });
          targetAudio.src = url;
          enablePitchPreservingPlayback(targetAudio);
        });
      }
    }

    for (const [id, audio] of userElementsRef.current.entries()) {
      if (!activeRegionIds.has(id)) {
        audio.pause();
        audio.src = "";
        userElementsRef.current.delete(id);
        const urlRec = userUrlsRef.current.get(id);
        if (urlRec) {
          URL.revokeObjectURL(urlRec.url);
          userUrlsRef.current.delete(id);
        }
      }
    }

    return () => {
      cancelled = true;
    };
  }, [audioRegions, assets]);

  // 2. Resolve optional companion source audio element matched to active clip's assetId.
  useEffect(() => {
    const screenAsset =
      (activeClipAssetId ? assets.find((a) => a.id === activeClipAssetId) : undefined) ??
      assets.find((a) => a.kind === "screen" || a.kind === "mixed") ??
      null;

    if (!syncPrimaryClipAudio || !screenAsset) {
      if (sourceElementRef.current) {
        sourceElementRef.current.pause();
        sourceElementRef.current.src = "";
        sourceElementRef.current = null;
      }
      if (sourceUrlRef.current) {
        URL.revokeObjectURL(sourceUrlRef.current);
        sourceUrlRef.current = null;
      }
      sourceAssetKeyRef.current = null;
      return;
    }
    const key = `${screenAsset.id}:${screenAsset.storageKey}`;
    if (sourceAssetKeyRef.current === key && sourceElementRef.current) return;

    let cancelled = false;
    sourceAssetKeyRef.current = key;
    if (!sourceElementRef.current) {
      const el = new Audio();
      el.preload = "auto";
      enablePitchPreservingPlayback(el);
      sourceElementRef.current = el;
    }

    void resolveProjectMediaBlob(screenAsset).then((blob) => {
      if (cancelled || !blob || !sourceElementRef.current) return;
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
      const url = URL.createObjectURL(blob);
      sourceUrlRef.current = url;
      sourceElementRef.current.src = url;
      enablePitchPreservingPlayback(sourceElementRef.current);
    });

    return () => {
      cancelled = true;
    };
  }, [activeClipAssetId, assets, syncPrimaryClipAudio]);

  // 3. Synchronize playback, drift, fade envelope & smooth music ducking each frame/tick.
  useEffect(() => {
    const dtMs = Math.max(0, playheadMs - duckStateRef.current.lastPlayheadMs);
    const frameSec = playing && dtMs > 0 && dtMs < 250 ? dtMs / 1000 : 1 / 60;
    duckStateRef.current.lastPlayheadMs = playheadMs;

    const speechActive =
      audioDuckMusic && isSpeechActiveAtTime(playheadMs, audioRegions, captionCues);
    if (speechActive) {
      duckStateRef.current.sinceSpeechSec = 0;
    } else if (playing) {
      duckStateRef.current.sinceSpeechSec = Math.min(10, duckStateRef.current.sinceSpeechSec + frameSec);
    } else {
      duckStateRef.current.sinceSpeechSec = 10;
    }

    duckStateRef.current.currentDb = playing
      ? stepMusicDuckDb(
          duckStateRef.current.currentDb,
          speechActive,
          duckStateRef.current.sinceSpeechSec,
          frameSec
        )
      : speechActive
        ? MUSIC_DUCK_CONFIG.depthDb
        : 0;
    const duckLinear = audioDuckMusic ? dbToLinearGain(duckStateRef.current.currentDb) : 1;

    const safeMaster = muted ? 0 : Math.max(0, Math.min(1, masterVolume));

    // Synchronize external AudioRegions
    for (const region of audioRegions) {
      const audio = userElementsRef.current.get(region.id);
      if (!audio || !audio.src) continue;

      const inRegion = playheadMs >= region.startMs && playheadMs < region.endMs;
      const envGain = computeAudioRegionEnvelopeGain(region, playheadMs);
      const duckMult =
        region.kind === "music" && region.duckUnderSpeech && audioDuckMusic ? duckLinear : 1;
      audio.volume = Math.max(0, Math.min(1, envGain * duckMult * safeMaster));

      if (playing && inRegion && !muted) {
        const targetSec = (playheadMs - region.startMs + region.sourceStartMs) / 1000;
        const dur = audio.duration;
        const pastEnd = Number.isFinite(dur) && dur > 0 && targetSec >= dur - 0.02;
        if (pastEnd || audio.ended) {
          if (!audio.paused) audio.pause();
          continue;
        }
        enablePitchPreservingPlayback(audio);
        syncPreviewAudioTime(audio, targetSec, USER_AUDIO_PREVIEW_SEEK_DRIFT_SECONDS);
        const nextRate = getMediaSyncPlaybackRate(1, audio.currentTime, targetSec);
        if (Math.abs(audio.playbackRate - nextRate) > 0.002) {
          audio.playbackRate = nextRate;
        }
        if (audio.paused && !audio.seeking) {
          void audio.play().catch(() => undefined);
        }
      } else {
        if (!audio.paused) {
          audio.pause();
        }
        if (inRegion) {
          const pausedTarget = (playheadMs - region.startMs + region.sourceStartMs) / 1000;
          syncPreviewAudioTime(
            audio,
            pausedTarget,
            SOURCE_AUDIO_PREVIEW_PAUSED_SEEK_DRIFT_SECONDS,
            true
          );
        }
      }
    }

    // Synchronize optional primary clip source audio with preservesPitch & clip speed
    const srcAudio = sourceElementRef.current;
    if (syncPrimaryClipAudio && srcAudio && srcAudio.src) {
      const mapping = resolveClipSourceTimeSec(playheadMs, clips);
      const activeClip = mapping.clip;
      if (activeClip && !activeClip.muted && activeClip.showSourceAudio) {
        const dur = srcAudio.duration;
        const pastEnd =
          Number.isFinite(dur) && dur > 0 && mapping.sourceTimeSec >= dur - 0.02;
        if (playing && !muted && pastEnd) {
          if (!srcAudio.paused) srcAudio.pause();
        } else {
          enablePitchPreservingPlayback(srcAudio);
          srcAudio.volume = Math.max(0, Math.min(1, activeClip.gain * safeMaster));
          const tolerance = playing
            ? SOURCE_AUDIO_PREVIEW_LIVE_SEEK_DRIFT_SECONDS
            : SOURCE_AUDIO_PREVIEW_PAUSED_SEEK_DRIFT_SECONDS;
          syncPreviewAudioTime(srcAudio, mapping.sourceTimeSec, tolerance, !playing);
          if (Math.abs(srcAudio.playbackRate - activeClip.speed) > 0.001) {
            srcAudio.playbackRate = Math.max(0.25, Math.min(4, activeClip.speed));
          }
          if (playing && !muted && srcAudio.paused && !srcAudio.seeking && !srcAudio.ended) {
            void srcAudio.play().catch(() => undefined);
          } else if ((!playing || muted) && !srcAudio.paused) {
            srcAudio.pause();
          }
        }
      } else if (!srcAudio.paused) {
        srcAudio.pause();
      }
    }
  }, [
    audioDuckMusic,
    audioRegions,
    captionCues,
    clips,
    masterVolume,
    muted,
    playheadMs,
    playing,
    syncPrimaryClipAudio,
  ]);

  // 4. Clean unmount teardown of pooled elements and Blob URLs.
  useEffect(() => {
    const userEls = userElementsRef.current;
    const userUrls = userUrlsRef.current;
    return () => {
      for (const audio of userEls.values()) {
        audio.pause();
        audio.src = "";
      }
      for (const rec of userUrls.values()) {
        URL.revokeObjectURL(rec.url);
      }
      userEls.clear();
      userUrls.clear();
      if (sourceElementRef.current) {
        sourceElementRef.current.pause();
        sourceElementRef.current.src = "";
        sourceElementRef.current = null;
      }
      if (sourceUrlRef.current) {
        URL.revokeObjectURL(sourceUrlRef.current);
        sourceUrlRef.current = null;
      }
    };
  }, []);
}
