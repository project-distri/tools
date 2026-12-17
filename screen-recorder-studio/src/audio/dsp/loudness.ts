/**
 * @module audio/dsp/loudness
 *
 * Client-side broadcast loudness & dynamics processing pipeline:
 * - ITU-R BS.1770-4 stereo/mono K-weighting biquad filters & dual-gated integrated LUFS
 *   measurement (`-70 LKFS` absolute gate, `-10 LU` relative gate).
 * - `-16 LUFS` target gain staging + `-2 dBTP` (`0.794328`) lookahead peak limiter with
 *   4x cubic inter-sample true-peak estimation.
 * - `JOIN_FADE_SAMPLES = 240` (`5 ms` at `48 kHz`) raised-cosine cut crossfades preventing
 *   step clicks at contiguous non-destructive cut joins.
 * - Lookahead speech-triggered background music ducking (`-10 dB`, `0.5s` hold,
 *   `0.25s` attack, `0.6s` release).
 */

export const TARGET_INTEGRATED_LUFS = -16.0;
export const TRUE_PEAK_CEILING_DBTP = -2.0;
export const TRUE_PEAK_CEILING_LINEAR = Math.pow(10, TRUE_PEAK_CEILING_DBTP / 20); // ~0.794328
export const JOIN_FADE_SAMPLES = 240; // 5 ms @ 48 kHz

export const OFFLINE_MUSIC_DUCK_SETTINGS = {
  depthDb: -10,
  thresholdDbfs: -35,
  holdSec: 0.5,
  attackSec: 0.25,
  releaseSec: 0.6,
} as const;

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/**
 * Computes exact ITU-R BS.1770-4 Stage 1 (pre-filter high-shelf +4 dB @ 1681.97 Hz)
 * and Stage 2 (RLB high-pass @ 38.135 Hz) biquad coefficients for arbitrary sample rates
 * using the bilinear transform of the standard analog prototypes.
 */
function buildKWeightingStages(sampleRate: number): [BiquadCoeffs, BiquadCoeffs] {
  if (Math.abs(sampleRate - 48000) < 1) {
    // Exact ITU-R BS.1770-4 Annex 1 reference coefficients for 48 kHz
    return [
      {
        b0: 1.53512485958697,
        b1: -2.69169618940638,
        b2: 1.19839281085285,
        a1: -1.69065929318241,
        a2: 0.73248077421585,
      },
      {
        b0: 1.0,
        b1: -2.0,
        b2: 1.0,
        a1: -1.99004745483398,
        a2: 0.99007225036621,
      },
    ];
  }

  // Bilinear transform for arbitrary sample rates (e.g. 44.1 kHz, 96 kHz)
  const fs = Math.max(8000, sampleRate);

  // Stage 1: Head-diffraction shelf
  const db = 3.999843853973347;
  const f0 = 1681.974450955533;
  const Q = 0.7071752369554196;
  const K = Math.tan((Math.PI * f0) / fs);
  const Vh = Math.pow(10, db / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0_1 = 1 + K / Q + K * K;
  const stage1: BiquadCoeffs = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0_1,
    b1: (2 * (K * K - Vh)) / a0_1,
    b2: (Vh - (Vb * K) / Q + K * K) / a0_1,
    a1: (2 * (K * K - 1)) / a0_1,
    a2: (1 - K / Q + K * K) / a0_1,
  };

  // Stage 2: Revised Low-frequency B-weighting high-pass
  const f0Hp = 38.13547087602444;
  const QHp = 0.5003270373238773;
  const K2 = Math.tan((Math.PI * f0Hp) / fs);
  const a0_2 = 1 + K2 / QHp + K2 * K2;
  const stage2: BiquadCoeffs = {
    b0: 1 / a0_2,
    b1: -2 / a0_2,
    b2: 1 / a0_2,
    a1: (2 * (K2 * K2 - 1)) / a0_2,
    a2: (1 - K2 / QHp + K2 * K2) / a0_2,
  };

  return [stage1, stage2];
}

function applyBiquadToFloat64(input: Float32Array, c: BiquadCoeffs): Float64Array {
  const out = new Float64Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const raw = input[i] ?? 0;
    const x0 = Number.isFinite(raw) ? raw : 0;
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    out[i] = y0;
  }
  return out;
}

function cascadeBiquadInPlace(buf: Float64Array, c: BiquadCoeffs): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const x0 = buf[i] ?? 0;
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    buf[i] = y0;
  }
}

/**
 * Measures integrated program loudness in LUFS per ITU-R BS.1770-4 using:
 * - K-weighted mono/stereo filtering
 * - 400 ms gating blocks stepped every 100 ms (75% overlap)
 * - `-70 LKFS` absolute threshold gate
 * - `-10 LU` relative threshold gate above ungated average
 *
 * Returns `-Infinity` when signal has no gated energy above `-70 LUFS`.
 */
export function measureIntegratedLufs(
  channels: Float32Array[],
  sampleRate = 48000
): number {
  if (channels.length === 0) return -Infinity;
  const first = channels[0];
  if (!first || first.length === 0) return -Infinity;

  const length = first.length;
  const chCount = Math.min(channels.length, 5);
  const [stage1, stage2] = buildKWeightingStages(sampleRate);

  const weighted: Float64Array[] = [];
  for (let c = 0; c < chCount; c++) {
    const src = channels[c]!;
    const filtered = applyBiquadToFloat64(src, stage1);
    cascadeBiquadInPlace(filtered, stage2);
    weighted.push(filtered);
  }

  // ITU-R BS.1770 channel weights (1.0 for L/R/C, 1.41 for surround if >= 4ch)
  const blockSamples = Math.max(1, Math.round(sampleRate * 0.4));
  const hopSamples = Math.max(1, Math.round(sampleRate * 0.1));

  const blockMeans: number[] = [];
  const startCount = length <= blockSamples ? 1 : Math.floor((length - blockSamples) / hopSamples) + 1;

  for (let b = 0; b < startCount; b++) {
    const start = b * hopSamples;
    const end = Math.min(length, start + blockSamples);
    const span = end - start;
    if (span <= 0) continue;

    let zSum = 0;
    for (let c = 0; c < chCount; c++) {
      const buf = weighted[c]!;
      const weight = c >= 3 ? 1.41 : 1.0;
      let sumSq = 0;
      for (let i = start; i < end; i++) {
        const s = buf[i] ?? 0;
        sumSq += s * s;
      }
      zSum += weight * (sumSq / span);
    }
    blockMeans.push(zSum);
  }

  if (blockMeans.length === 0) return -Infinity;

  // Step 1: Absolute gate (-70 LKFS) -> linear threshold 10^((-70 + 0.691) / 10)
  const absThreshold = Math.pow(10, (-70 + 0.691) / 10);
  const absPassing = blockMeans.filter((z) => z > absThreshold);
  if (absPassing.length === 0) return -Infinity;

  let ungatedMean = 0;
  for (let i = 0; i < absPassing.length; i++) {
    ungatedMean += absPassing[i]!;
  }
  ungatedMean /= absPassing.length;

  const ungatedLufs = -0.691 + 10 * Math.log10(ungatedMean);
  // Step 2: Relative gate (-10 LU below first-stage gated loudness)
  const relThreshold = Math.pow(10, (ungatedLufs - 10 + 0.691) / 10);
  const relPassing = absPassing.filter((z) => z > relThreshold);
  const finalSet = relPassing.length > 0 ? relPassing : absPassing;

  let finalMean = 0;
  for (let i = 0; i < finalSet.length; i++) {
    finalMean += finalSet[i]!;
  }
  finalMean /= finalSet.length;
  if (finalMean <= 0) return -Infinity;

  return -0.691 + 10 * Math.log10(finalMean);
}

/**
 * Computes gain in dB to reach `targetLufs` (`-16 LUFS` default), clamped to
 * safe bounds `[-18 dB, +24 dB]` and bypassing near-silent tracks `< -60 LUFS`.
 */
export function computeNormalizationGainDb(
  measuredLufs: number,
  targetLufs = TARGET_INTEGRATED_LUFS
): number {
  if (!Number.isFinite(measuredLufs) || measuredLufs < -60) {
    return 0;
  }
  return Math.max(-18, Math.min(24, targetLufs - measuredLufs));
}

/** Evaluates 4x Catmull-Rom cubic inter-sample peak across `[i, i + 1]` on a mono buffer. */
function sampleInterval4xTruePeak(ch: Float32Array, i: number): number {
  const n = ch.length;
  const s1 = ch[i] ?? 0;
  let peak = Math.abs(s1);
  if (i + 1 < n) {
    const s0 = ch[Math.max(0, i - 1)] ?? 0;
    const s2 = ch[i + 1] ?? 0;
    const s3 = ch[Math.min(n - 1, i + 2)] ?? 0;
    for (const t of [0.25, 0.5, 0.75]) {
      const t2 = t * t;
      const t3 = t2 * t;
      const interp =
        0.5 *
        (2 * s1 +
          (-s0 + s2) * t +
          (2 * s0 - 5 * s1 + 4 * s2 - s3) * t2 +
          (-s0 + 3 * s1 - 3 * s2 + s3) * t3);
      const absI = Math.abs(interp);
      if (absI > peak) peak = absI;
    }
  }
  return peak;
}

/**
 * Estimates 4x oversampled inter-sample true peak across all channels using
 * Catmull-Rom cubic interpolation to catch fast between-sample overshoots.
 */
export function measureTruePeakLinear(channels: Float32Array[]): number {
  let maxPeak = 0;
  for (const ch of channels) {
    const n = ch.length;
    for (let i = 0; i < n; i++) {
      const peak = sampleInterval4xTruePeak(ch, i);
      if (peak > maxPeak) maxPeak = peak;
    }
  }
  return maxPeak;
}

/**
 * Lookahead envelope-smoothed true-peak brickwall limiter ensuring no output sample
 * (and 4x oversampled inter-sample envelope peaks) exceeds `ceilingLinear` (`-2 dBTP = 0.794328`).
 */
export function applyTruePeakLimiterInPlace(
  channels: Float32Array[],
  sampleRate = 48000,
  ceilingLinear = TRUE_PEAK_CEILING_LINEAR
): void {
  if (channels.length === 0) return;
  const length = channels[0]?.length ?? 0;
  if (length === 0 || ceilingLinear <= 0) return;

  const lookahead = Math.max(1, Math.round(sampleRate * 0.002));
  const releaseCoeff = Math.exp(-1 / Math.max(1, sampleRate * 0.06));
  const peakEnv = new Float32Array(length);

  // Compute multichannel linked 4x inter-sample peak curve covering interval neighbors
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c]!;
    for (let i = 0; i < length; i++) {
      const p = sampleInterval4xTruePeak(ch, i);
      if (p > peakEnv[i]!) peakEnv[i] = p;
      if (i + 1 < length && p > peakEnv[i + 1]!) peakEnv[i + 1] = p;
    }
  }

  // Sliding lookahead maximum + smooth gain recovery
  const targetGain = new Float32Array(length);
  targetGain.fill(1);

  for (let i = 0; i < length; i++) {
    const end = Math.min(length, i + lookahead + 1);
    let localPeak = peakEnv[i] ?? 0;
    for (let j = i + 1; j < end; j++) {
      const pj = peakEnv[j] ?? 0;
      if (pj > localPeak) localPeak = pj;
    }
    if (localPeak > ceilingLinear) {
      targetGain[i] = ceilingLinear / localPeak;
    }
  }

  let smoothedGain = 1;
  for (let i = 0; i < length; i++) {
    const desired = targetGain[i] ?? 1;
    if (desired < smoothedGain) {
      // Fast lookahead attack across window
      smoothedGain = smoothedGain + (desired - smoothedGain) * 0.55;
      if (desired * (peakEnv[i] ?? 0) <= ceilingLinear && (peakEnv[i] ?? 0) * smoothedGain > ceilingLinear) {
        smoothedGain = ceilingLinear / Math.max(peakEnv[i] ?? 1, ceilingLinear);
      }
    } else {
      smoothedGain = desired + (smoothedGain - desired) * releaseCoeff;
    }
    const maxSafe = (peakEnv[i] ?? 0) > 1e-9 ? Math.min(smoothedGain, ceilingLinear / (peakEnv[i] ?? 1)) : smoothedGain;
    const applied = Math.min(1, Math.max(0, maxSafe));
    for (let c = 0; c < channels.length; c++) {
      channels[c]![i] = (channels[c]![i] ?? 0) * applied;
    }
  }

  // Final post-scaling 4x inter-sample verification clamp across rapid attack transitions
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c]!;
    for (let i = 0; i < length; i++) {
      const isp = sampleInterval4xTruePeak(ch, i);
      if (isp > ceilingLinear) {
        const ratio = ceilingLinear / isp;
        ch[i] = ch[i]! * ratio;
        if (i + 1 < length) ch[i + 1] = ch[i + 1]! * ratio;
      }
    }
  }
}

/** Mastered planar PCM channels alongside measured pre/post EBU R128 loudness and peak metrics. */
export interface LoudnessMasterResult {
  channels: Float32Array[];
  inputLufs: number;
  appliedGainDb: number;
  outputLufs: number;
  peakLinear: number;
}

/**
 * Copies and masters planar audio channels to `-16 LUFS` target loudness followed by
 * `-2 dBTP` brickwall true-peak limiting.
 */
export function normalizeAndLimitAudio(
  channels: Float32Array[],
  sampleRate = 48000,
  options?: {
    normalize?: boolean;
    targetLufs?: number;
    ceilingDbtp?: number;
  }
): LoudnessMasterResult {
  const out = channels.map((ch) => new Float32Array(ch));
  const inputLufs = measureIntegratedLufs(out, sampleRate);
  const normalize = options?.normalize ?? true;
  const targetLufs = options?.targetLufs ?? TARGET_INTEGRATED_LUFS;
  const appliedGainDb = normalize ? computeNormalizationGainDb(inputLufs, targetLufs) : 0;

  if (appliedGainDb !== 0) {
    const gainLin = Math.pow(10, appliedGainDb / 20);
    for (const ch of out) {
      for (let i = 0; i < ch.length; i++) {
        ch[i] = (ch[i] ?? 0) * gainLin;
      }
    }
  }

  const ceilingLinear =
    options?.ceilingDbtp !== undefined
      ? Math.pow(10, options.ceilingDbtp / 20)
      : TRUE_PEAK_CEILING_LINEAR;
  applyTruePeakLimiterInPlace(out, sampleRate, ceilingLinear);

  const outputLufs = measureIntegratedLufs(out, sampleRate);
  const peakLinear = measureTruePeakLinear(out);
  return { channels: out, inputLufs, appliedGainDb, outputLufs, peakLinear };
}

/**
 * Raised-cosine window gain at sample distance `distance >= 1` from a hard cut boundary.
 * Reaches near-zero (`< 0.001`) directly adjacent to the join and `1.0` at `fadeSamples`.
 */
export function joinFadeGain(distance: number, fadeSamples = JOIN_FADE_SAMPLES): number {
  const clamped = Math.max(1, Math.min(fadeSamples, distance));
  const t = (clamped - 0.5) / Math.max(1, fadeSamples);
  return 0.5 - 0.5 * Math.cos(Math.PI * t);
}

/**
 * Applies symmetric `5 ms` (`240` samples at `48 kHz`) raised-cosine fade-out / fade-in
 * across hard-cut join indices in planar PCM channels to eliminate discontinuous clicks
 * without audibly dipping speech.
 */
export function applyJoinFadesInPlace(
  channels: Float32Array[],
  cutSampleIndices: number[],
  fadeSamples = JOIN_FADE_SAMPLES
): void {
  if (channels.length === 0 || cutSampleIndices.length === 0 || fadeSamples <= 0) return;
  const length = channels[0]?.length ?? 0;
  if (length === 0) return;

  const sorted = [...cutSampleIndices].sort((a, b) => a - b);
  for (const join of sorted) {
    const from = Math.max(0, join - fadeSamples);
    const to = Math.min(length, join + fadeSamples);
    for (let pos = from; pos < to; pos++) {
      const distance = pos < join ? join - pos : pos - join + 1;
      const gain = joinFadeGain(distance, fadeSamples);
      for (let c = 0; c < channels.length; c++) {
        channels[c]![pos] = (channels[c]![pos] ?? 0) * gain;
      }
    }
  }
}

/**
 * Computes and applies background music ducking (`-10 dB`, `-35 dBFS` voice trigger,
 * `0.5s` hold, `0.25s` attack, `0.6s` release) from a voice reference buffer onto planar
 * music channels for offline mixdown & export parity with live preview ducking.
 */
export function applyMusicDuckingToPlanar(
  musicChannels: Float32Array[],
  voiceChannels: Float32Array[],
  sampleRate = 48000
): Float32Array[] {
  const out = musicChannels.map((ch) => new Float32Array(ch));
  const length = out[0]?.length ?? 0;
  if (length === 0 || voiceChannels.length === 0) return out;

  const { depthDb, thresholdDbfs, holdSec, attackSec, releaseSec } = OFFLINE_MUSIC_DUCK_SETTINGS;
  const thresholdLinear = Math.pow(10, thresholdDbfs / 20);
  const windowSamples = Math.max(1, Math.round(sampleRate * 0.02)); // 20 ms RMS detector
  const rmsBlockStep = windowSamples;

  let currentDb = 0;
  let sinceVoiceSec = holdSec + 1;

  for (let start = 0; start < length; start += rmsBlockStep) {
    const end = Math.min(length, start + rmsBlockStep);
    const blockSec = (end - start) / sampleRate;

    let sumSq = 0;
    let count = 0;
    for (const vCh of voiceChannels) {
      const cap = Math.min(end, vCh.length);
      for (let i = start; i < cap; i++) {
        const s = vCh[i] ?? 0;
        sumSq += s * s;
        count++;
      }
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    const voiceActive = rms >= thresholdLinear;

    if (voiceActive) {
      sinceVoiceSec = 0;
    } else {
      sinceVoiceSec += blockSec;
    }

    const startDb = currentDb;
    if (voiceActive || sinceVoiceSec <= holdSec) {
      currentDb = Math.max(depthDb, currentDb - (Math.abs(depthDb) / attackSec) * blockSec);
    } else {
      currentDb = Math.min(0, currentDb + (Math.abs(depthDb) / releaseSec) * blockSec);
    }

    const blockLen = Math.max(1, end - start);
    for (let i = start; i < end; i++) {
      const alpha = (i - start) / blockLen;
      const interpDb = startDb + (currentDb - startDb) * alpha;
      const gain = Math.pow(10, interpDb / 20);
      for (let c = 0; c < out.length; c++) {
        out[c]![i] = (out[c]![i] ?? 0) * gain;
      }
    }
  }

  return out;
}
