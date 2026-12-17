/**
 * @module audio/inputSounds
 *
 * Zero-asset procedural keyboard and mouse-click Foley synthesizer & stereo PCM mixer with
 * deterministic per-event pitch jitter (`+-1.5%`), cursor-X stereo panning, and smooth `tanh`
 * soft-ceiling limiting (`-1 dBFS` knee `0.891`, ceiling `0.999`) to guarantee crisp, clip-free
 * click and keystroke audio on both live preview and offline export.
 */
import type { CursorSample } from "../schema/project";

export const SOUND_CEILING_KNEE = 0.891; // -1 dBFS knee
export const SOUND_CEILING = 0.999;
export const DEFAULT_INPUT_SAMPLE_RATE = 48_000;

/** Identifier for built-in synthesized click and keystroke Foley sound packs. */
export type InputSoundPackId = "mechanical" | "laptop" | "soft-pop" | "mouse-click";

/** Scheduled stereo input-sound synthesis event derived from cursor or typing telemetry. */
export interface InputSoundTrigger {
  timeSec: number;
  kind: "click" | "key";
  pan: number;
  seed: number;
  gain: number;
}

/** Smooth hyperbolic soft limiter at `-1 dBFS` preserving underlying program dynamics. */
export function addUnderCeiling(under: number, addition: number): number {
  const mixed = under + addition;
  const level = Math.abs(mixed);
  const underAbs = Math.abs(under);
  if (level <= SOUND_CEILING_KNEE || level <= underAbs) {
    return mixed;
  }
  const room = SOUND_CEILING - SOUND_CEILING_KNEE;
  const bent = SOUND_CEILING_KNEE + room * Math.tanh((level - SOUND_CEILING_KNEE) / room);
  return Math.max(underAbs, bent) * (mixed < 0 ? -1 : 1);
}

function hashSeedUnit(seed: number, shift: number): number {
  const x = Math.imul((seed ^ (seed >>> 13)) + shift * 1013904223, 0x27d4eb2d) >>> 0;
  return (x & 0xffff) / 65_535;
}

/** Synthesizes a clean mono transient click/keystroke grain at `sampleRate`. */
export function synthesizeInputGrain(
  pack: InputSoundPackId,
  seed: number,
  sampleRate = DEFAULT_INPUT_SAMPLE_RATE
): Float32Array {
  const pitchJitter = 1 + (hashSeedUnit(seed, 3) - 0.5) * 0.03; // +-1.5% pitch jitter
  const durationSec = pack === "soft-pop" ? 0.042 : pack === "mouse-click" ? 0.032 : 0.05;
  const len = Math.max(64, Math.round(sampleRate * durationSec));
  const out = new Float32Array(len);

  const baseFreq =
    pack === "mechanical"
      ? 1650 * pitchJitter
      : pack === "laptop"
        ? 2350 * pitchJitter
        : pack === "soft-pop"
          ? 760 * pitchJitter
          : 2800 * pitchJitter;

  const decayRate = pack === "mechanical" ? 85 : pack === "laptop" ? 135 : 110;
  const bodyFreq = pack === "mechanical" ? 290 * pitchJitter : 190 * pitchJitter;

  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const env = Math.exp(-t * decayRate);
    const attack = Math.min(1, i / Math.max(1, sampleRate * 0.0012));
    const transientNoise = (hashSeedUnit(seed + i * 7, 11) * 2 - 1) * Math.exp(-t * 280) * 0.35;
    const tone =
      Math.sin(2 * Math.PI * baseFreq * t) * 0.52 +
      Math.sin(2 * Math.PI * bodyFreq * t) * 0.48;
    out[i] = attack * env * (tone * 0.65 + transientNoise);
  }
  return out;
}

/** Converts cursor press events (`type === "down"`) into panned triggers. */
export function extractClickSoundTriggers(
  cursorSamples: readonly CursorSample[],
  gain = 0.75
): InputSoundTrigger[] {
  const triggers: InputSoundTrigger[] = [];
  let idx = 1;
  for (const s of cursorSamples) {
    if (s.type !== "down") continue;
    triggers.push({
      timeSec: Math.max(0, s.tMs / 1000),
      kind: "click",
      pan: Math.max(-0.75, Math.min(0.75, (s.x - 0.5) * 1.4)),
      seed: Math.imul(idx++, 2654435761) ^ Math.round(s.tMs),
      gain,
    });
  }
  return triggers;
}

/** Mixes triggers cleanly onto an interleaved stereo `Float32Array` buffer via `addUnderCeiling`. */
export function mixInputTriggersIntoStereoBuffer(
  interleavedStereo: Float32Array,
  triggers: readonly InputSoundTrigger[],
  pack: InputSoundPackId,
  sampleRate = DEFAULT_INPUT_SAMPLE_RATE
): void {
  const totalFrames = Math.floor(interleavedStereo.length / 2);
  for (const tr of triggers) {
    const startFrame = Math.round(tr.timeSec * sampleRate);
    if (startFrame < 0 || startFrame >= totalFrames) continue;

    const grain = synthesizeInputGrain(pack, tr.seed, sampleRate);
    const level = Math.max(0, Math.min(1.5, tr.gain));
    const leftGain = level * (1 - Math.max(0, tr.pan));
    const rightGain = level * (1 + Math.min(0, tr.pan));

    const maxFrames = Math.min(grain.length, totalFrames - startFrame);
    for (let i = 0; i < maxFrames; i++) {
      const sample = grain[i]!;
      const outIdx = (startFrame + i) * 2;
      interleavedStereo[outIdx] = addUnderCeiling(interleavedStereo[outIdx]!, sample * leftGain);
      interleavedStereo[outIdx + 1] = addUnderCeiling(
        interleavedStereo[outIdx + 1]!,
        sample * rightGain
      );
    }
  }
}

let sharedInputAudioCtx: AudioContext | null = null;

function getSharedInputAudioContext(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  if (!sharedInputAudioCtx || sharedInputAudioCtx.state === "closed") {
    sharedInputAudioCtx = new AudioContext();
  }
  if (sharedInputAudioCtx.state === "suspended") {
    void sharedInputAudioCtx.resume().catch(() => undefined);
  }
  return sharedInputAudioCtx;
}

/** Plays a single low-latency synthesized click grain during live playback or UI audition. */
export function playInputSoundTrigger(
  pack: InputSoundPackId,
  volume = 0.75,
  pan = 0,
  seed = Date.now() & 0xfffffff
): void {
  const ctx = getSharedInputAudioContext();
  if (!ctx) return;
  const sampleRate = ctx.sampleRate || DEFAULT_INPUT_SAMPLE_RATE;
  const grain = synthesizeInputGrain(pack, seed, sampleRate);
  const buffer = ctx.createBuffer(1, grain.length, sampleRate);
  buffer.getChannelData(0).set(grain);

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = Math.max(0, Math.min(1, volume));
  if (typeof ctx.createStereoPanner === "function" && Math.abs(pan) > 0.01) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.75, Math.min(0.75, pan));
    src.connect(gain);
    gain.connect(panner);
    panner.connect(ctx.destination);
  } else {
    src.connect(gain);
    gain.connect(ctx.destination);
  }
  src.start();
}

/** Plays an instant Web Audio preview of a click/key sound pack without external audio files. */
export function auditionInputSoundPack(pack: InputSoundPackId, volume = 0.75): void {
  playInputSoundTrigger(pack, volume, 0, Date.now() & 0xfffffff);
}
