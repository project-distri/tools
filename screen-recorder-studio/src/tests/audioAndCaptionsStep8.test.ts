/**
 * @module tests/audioAndCaptionsStep8
 * Unit tests covering BS.1770 loudness leveling, WSOLA time-stretching, voice DSP filters,
 * music ducking, local caption synthesis/SRT-VTT export, word ripple deletion, and Pocket TTS.
 */
import { describe, expect, it } from "vitest";
import {
  deleteWordAndRippleTimeline,
  exportCaptionsToSrt,
  exportCaptionsToVtt,
  resolveActiveCaptionCue,
} from "../ai/captionRenderer";
import { transcribeAudioToCaptions } from "../ai/captionWorker";
import { synthesizePocketTtsVoiceover } from "../ai/pocketTtsWorker";
import {
  applyJoinFadesInPlace,
  applyMusicDuckingToPlanar,
  applyTruePeakLimiterInPlace,
  JOIN_FADE_SAMPLES,
  measureIntegratedLufs,
  measureTruePeakLinear,
  normalizeAndLimitAudio,
  TRUE_PEAK_CEILING_LINEAR,
} from "../audio/dsp/loudness";
import { stretchPlanarAudio } from "../audio/dsp/timeStretch";
import {
  applyVoiceTonePreset,
  compileToneSections,
  declickPlanarAudio,
  denoisePlanarAudioWithFrames,
  evaluateCascadeMagnitudeDb,
  getPresetToneBands,
} from "../audio/dsp/voiceEnhance";
import {
  computeAudioRegionEnvelopeGain,
  enablePitchPreservingPlayback,
  MUSIC_DUCK_CONFIG,
  resolveClipSourceTimeSec,
  stepMusicDuckDb,
  syncPreviewAudioTime,
} from "../audio/useAudioPreviewSync";
import { createEmptyProject } from "../schema/project";

function makeSine(freqHz: number, durationSec: number, sampleRate: number, amp = 0.5): Float32Array {
  const n = Math.round(durationSec * sampleRate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

function estimateDominantZeroCrossingHz(samples: Float32Array, sampleRate: number): number {
  const start = Math.floor(samples.length * 0.15);
  const end = Math.floor(samples.length * 0.85);
  let crossings = 0;
  for (let i = start + 1; i < end; i++) {
    if ((samples[i - 1] ?? 0) <= 0 && (samples[i] ?? 0) > 0) {
      crossings++;
    }
  }
  const spanSec = (end - start) / sampleRate;
  return spanSec > 0 ? crossings / spanSec : 0;
}

describe("Step 8: Broadcast Loudness, WSOLA, Voice DSP, Captions & Pocket TTS", () => {
  it("normalizes stereo sine to -16 LUFS and limits inter-sample true peaks below -2 dBTP", () => {
    const sr = 48000;
    const chL = makeSine(1000, 1.5, sr, 0.45);
    const chR = makeSine(1000, 1.5, sr, 0.45);

    const mastered = normalizeAndLimitAudio([chL, chR], sr, {
      normalize: true,
      targetLufs: -16,
    });
    expect(mastered.outputLufs).toBeCloseTo(-16, 0.6);

    // Inject hot +2.4 overshoot transients and verify brickwall ceiling <= -2 dBTP
    const hotL = makeSine(1200, 0.25, sr, 2.4);
    const hotR = makeSine(1200, 0.25, sr, 2.4);
    applyTruePeakLimiterInPlace([hotL, hotR], sr);
    const peak = measureTruePeakLinear([hotL, hotR]);
    expect(peak).toBeLessThanOrEqual(TRUE_PEAK_CEILING_LINEAR + 0.01);
  });

  it("applies 240-sample (5 ms) raised-cosine cut crossfades eliminating step pops", () => {
    const len = 4000;
    const left = new Float32Array(len).fill(1.0);
    const right = new Float32Array(len).fill(1.0);

    applyJoinFadesInPlace([left, right], [1000], JOIN_FADE_SAMPLES);

    expect(left[999]).toBeLessThan(0.001);
    expect(left[1000]).toBeLessThan(0.001);
    expect(left[1000 - JOIN_FADE_SAMPLES]!).toBeCloseTo(1.0, 2);
    expect(left[1000 + JOIN_FADE_SAMPLES]!).toBeCloseTo(1.0, 2);
    expect(left[100]).toBe(1.0);
    expect(right[999]).toBe(left[999]);
  });

  it("stretches audio via WSOLA without chipmunk pitch-shifting", () => {
    const sr = 48000;
    const sine = makeSine(440, 1.4, sr, 0.4);

    const faster = stretchPlanarAudio([sine, sine], sr, 1.5);
    const expectedFastLen = Math.round(sine.length / 1.5);
    expect(Math.abs(faster[0]!.length - expectedFastLen)).toBeLessThan(sr * 0.08);
    const hzFast = estimateDominantZeroCrossingHz(faster[0]!, sr);
    expect(Math.abs(hzFast - 440)).toBeLessThan(12);

    const slower = stretchPlanarAudio([sine, sine], sr, 0.75);
    const expectedSlowLen = Math.round(sine.length / 0.75);
    expect(Math.abs(slower[0]!.length - expectedSlowLen)).toBeLessThan(sr * 0.08);
    const hzSlow = estimateDominantZeroCrossingHz(slower[0]!, sr);
    expect(Math.abs(hzSlow - 440)).toBeLessThan(12);
  });

  it("ducks music bed -10 dB smoothly during speech hold & release", () => {
    let duckDb = 0;
    // Attack over 0.25s while speech is active
    for (let i = 0; i < 20; i++) {
      duckDb = stepMusicDuckDb(duckDb, true, 0, 0.02);
    }
    expect(duckDb).toBeCloseTo(MUSIC_DUCK_CONFIG.depthDb, 2);

    // Hold cleanly for 0.4s (< 0.5s holdSec)
    for (let i = 0; i < 20; i++) {
      duckDb = stepMusicDuckDb(duckDb, false, (i + 1) * 0.02, 0.02);
    }
    expect(duckDb).toBeCloseTo(MUSIC_DUCK_CONFIG.depthDb, 2);

    // Release back toward 0 dB after hold expires
    for (let i = 0; i < 40; i++) {
      duckDb = stepMusicDuckDb(duckDb, false, 0.6 + i * 0.02, 0.02);
    }
    expect(duckDb).toBeCloseTo(0, 2);

    // Offline planar ducking reduces music energy under speech bursts
    const sr = 48000;
    const music = makeSine(220, 2.0, sr, 0.5);
    const voice = new Float32Array(sr * 2);
    const speechStart = Math.round(0.4 * sr);
    const speechEnd = Math.round(1.0 * sr);
    for (let i = speechStart; i < speechEnd; i++) {
      voice[i] = 0.25 * Math.sin((2 * Math.PI * 300 * i) / sr);
    }
    const ducked = applyMusicDuckingToPlanar([music], [voice], sr);
    const quietPeak = Math.max(...ducked[0]!.slice(Math.round(0.75 * sr), Math.round(0.95 * sr)).map(Math.abs));
    expect(quietPeak).toBeLessThan(0.2);
  });

  it("applies 5-band Float64 Voice EQ, de-clicking, and RNNoise 480/960 VAD denoising", () => {
    const sr = 48000;
    const sections = compileToneSections(getPresetToneBands("studio-clarity"), sr);
    expect(evaluateCascadeMagnitudeDb(sections, 30, sr)).toBeLessThan(-15);
    expect(evaluateCascadeMagnitudeDb(sections, 3200, sr)).toBeGreaterThan(2.0);

    const dirty = makeSine(400, 0.2, sr, 0.2);
    dirty[3000] = 0.96; // Mouth click transient
    const eqd = applyVoiceTonePreset([dirty], "studio-clarity", sr);
    expect(eqd[0]!.length).toBe(dirty.length);

    const declicked = declickPlanarAudio([dirty], "strong");
    expect(Math.abs(declicked[0]![3000]!)).toBeLessThan(0.3);

    // Stationary low hiss followed by speech tone
    const stream = new Float32Array(sr);
    for (let i = 0; i < sr; i++) {
      stream[i] =
        i > sr * 0.3 && i < sr * 0.8
          ? 0.3 * Math.sin((2 * Math.PI * 300 * i) / sr)
          : (i % 7 - 3) * 0.002;
    }
    const denoised = denoisePlanarAudioWithFrames([stream]);
    expect(denoised.channels[0]!.length).toBe(stream.length);
    expect(denoised.speechFrames).toBeGreaterThan(10);
  });

  it("preserves pitch and coalesces pending seeks during audio preview sync", () => {
    let settledCb: (() => void) | null = null;
    const mockMedia = {
      currentTime: 0,
      duration: 20,
      seeking: true,
      paused: false,
      src: "blob:clip-1",
      currentSrc: "blob:clip-1",
      preservesPitch: false,
      pause() {
        this.paused = true;
      },
      addEventListener(evt: string, fn: () => void) {
        if (evt === "seeked") settledCb = fn;
      },
      removeEventListener(evt: string) {
        if (evt === "seeked") settledCb = null;
      },
    } as unknown as HTMLMediaElement;

    enablePitchPreservingPlayback(mockMedia);
    expect(mockMedia.preservesPitch).toBe(true);

    // Two seeks while media is busy seeking should coalesce rather than restart
    syncPreviewAudioTime(mockMedia, 4.0, 0.2);
    syncPreviewAudioTime(mockMedia, 7.25, 0.2, true);
    expect(mockMedia.currentTime).toBe(0);

    (mockMedia as unknown as { seeking: boolean }).seeking = false;
    settledCb?.();
    expect(mockMedia.currentTime).toBeCloseTo(7.25, 2);

    // Speed-aware clip source timestamp resolver
    const mapped = resolveClipSourceTimeSec(2000, [
      {
        id: "c1",
        assetId: "a1",
        startMs: 1000,
        endMs: 5000,
        sourceStartMs: 500,
        speed: 2,
        muted: false,
        gain: 1,
        showSourceAudio: true,
      },
    ]);
    expect(mapped.inClip).toBe(true);
    expect(mapped.sourceTimeSec).toBeCloseTo(2.5, 2);

    // Envelope fade shape check
    const env = computeAudioRegionEnvelopeGain(
      {
        id: "r1",
        label: "Bed",
        kind: "music",
        startMs: 0,
        endMs: 4000,
        sourceStartMs: 0,
        gain: 0.8,
        fadeInMs: 400,
        fadeOutMs: 400,
        duckUnderSpeech: true,
      },
      200
    );
    expect(env).toBeCloseTo(0.4, 2);
  });

  it("generates captions, exports SRT/VTT, and ripples timeline when cutting a transcript word", async () => {
    const sr = 16000;
    const pcm = new Float32Array(sr * 4);
    for (let i = sr * 0.4; i < sr * 3.6; i++) {
      pcm[Math.floor(i)] = 0.25 * Math.sin((2 * Math.PI * 260 * i) / sr);
    }

    const res = await transcribeAudioToCaptions(pcm, 4000, {
      engine: "moonshine-tiny",
      transcriptHint: "Ship studio demos locally today",
    });
    expect(res.cues.length).toBeGreaterThan(0);

    const srt = exportCaptionsToSrt(res.cues);
    const vtt = exportCaptionsToVtt(res.cues);
    expect(srt).toContain("-->");
    expect(vtt.startsWith("WEBVTT")).toBe(true);

    const project = createEmptyProject("Cut Demo");
    project.timeline.clipRegions = [
      {
        id: "clip_1",
        assetId: "asset_1",
        startMs: 0,
        endMs: 4000,
        sourceStartMs: 0,
        sourceEndMs: 4000,
        speed: 1,
        muted: false,
        gain: 1,
        showSourceAudio: true,
      },
    ];
    project.timeline.captionCues = res.cues;
    project.timeline.zoomRegions = [
      {
        id: "zoom_after",
        startMs: 3600,
        endMs: 4000,
        depth: 2,
        focus: { cx: 0.5, cy: 0.5 },
        mode: "manual",
        focusSpace: "source",
      },
    ];

    const secondWord = res.cues[0]!.words[1]!;
    const cutLen = secondWord.endMs - secondWord.startMs;
    const ok = deleteWordAndRippleTimeline(project.timeline, secondWord.id);
    expect(ok).toBe(true);
    expect(project.timeline.clipRegions.reduce((acc, c) => acc + (c.endMs - c.startMs), 0)).toBeLessThan(
      4000 - cutLen + 40
    );
    expect(project.timeline.zoomRegions[0]!.startMs).toBeLessThan(3600);

    const active = resolveActiveCaptionCue(project.timeline.captionCues, res.cues[0]!.startMs + 10);
    expect(active).not.toBeNull();
  });

  it("synthesizes Kyutai Pocket TTS WAV narration & aligned word CaptionCues", async () => {
    const out = await synthesizePocketTtsVoiceover("Zero uploads, instant export!", {
      voice: "warm-baritone",
      speed: 1.05,
      startAtMs: 500,
    });

    expect(out.durationMs).toBeGreaterThan(500);
    expect(out.pcmMono.length).toBeGreaterThan(10000);
    expect(out.wordCues.length).toBeGreaterThanOrEqual(1);
    expect(out.wordCues[0]!.startMs).toBeGreaterThanOrEqual(500);

    const headerBytes = new Uint8Array(await out.wavBlob.slice(0, 12).arrayBuffer());
    const riff = String.fromCharCode(...headerBytes.slice(0, 4));
    const wave = String.fromCharCode(...headerBytes.slice(8, 12));
    expect(riff).toBe("RIFF");
    expect(wave).toBe("WAVE");

    const built = out.buildRegionAndAsset("tts_key_1");
    expect(built.region.kind).toBe("pocket-tts");
    expect(built.asset.kind).toBe("audio");
    expect(built.region.endMs).toBe(500 + out.durationMs);
  });

  it("measures negative LUFS cleanly on quiet audio and ignores silence below -70 LUFS", () => {
    const sr = 48000;
    const silence = new Float32Array(sr);
    expect(measureIntegratedLufs([silence], sr)).toBe(-Infinity);

    const tone = makeSine(1000, 1.0, sr, 0.1);
    const lufs = measureIntegratedLufs([tone], sr);
    expect(lufs).toBeLessThan(-10);
    expect(lufs).toBeGreaterThan(-30);
  });
});
