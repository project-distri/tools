/**
 * @module audio/dsp/timeStretch
 *
 * Pitch-preserving streaming WSOLA (Waveform Similarity Overlap-Add) time-stretcher
 * for speed-altered timeline segments and offline audio export.
 *
 * Operates on arbitrary planar Float32 channels using 40 ms Hann grains (`DEFAULT_FRAME_SEC`)
 * and ±10 ms normalized mono cross-correlation search (`DEFAULT_SEARCH_SEC`), normalizing
 * output overlap-add weights so total gain remains strictly 1.0 across first/last edges.
 */

const DEFAULT_FRAME_SEC = 0.04; // 40 ms Hann grain
const MIN_FRAME_SEC = 0.005;
const DEFAULT_SEARCH_SEC = 0.01; // ±10 ms similarity search
const TARGET_GRAINS = 8;
const PASSTHROUGH_EPSILON = 1e-3;

/** Tuning parameters for the WSOLA grain window and correlation search half-width. */
export interface WsolaOptions {
  frameSec?: number;
  searchSec?: number;
}

/**
 * Stateful streaming Waveform Similarity Overlap-Add (WSOLA) time-stretcher that preserves
 * voice pitch while scaling clip playback speed.
 */
export class WsolaTimeStretcher {
  private readonly channels: number;
  private readonly tempo: number;
  private readonly N: number;
  private readonly Hs: number;
  private readonly W: number;
  private readonly window: Float32Array;
  private readonly passthrough: boolean;

  private buf: Float32Array[];
  private mono: Float32Array;
  private bufLen = 0;
  private bufReadOffset = 0;
  private bufStart = 0;
  private nextAnalysis = 0;
  private frame = 0;

  private out: Float32Array[];
  private winSum: Float32Array;
  private outReadOffset = 0;
  private outWrittenEnd = 0;
  private outStart = 0;
  private placedAny = false;
  private flushed = false;

  constructor(
    sampleRate: number,
    channels: number,
    tempo: number,
    inputFrameEstimate?: number,
    options?: WsolaOptions
  ) {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
      throw new Error(`Invalid sampleRate: ${sampleRate}`);
    }
    if (!Number.isInteger(channels) || channels < 1) {
      throw new Error(`Invalid channels: ${channels}`);
    }
    if (!Number.isFinite(tempo) || tempo <= 0) {
      throw new Error(`Invalid tempo: ${tempo}`);
    }

    this.channels = channels;
    this.tempo = tempo;
    this.passthrough = Math.abs(tempo - 1) < PASSTHROUGH_EPSILON;

    let frameSec = options?.frameSec ?? DEFAULT_FRAME_SEC;
    if (inputFrameEstimate !== undefined && inputFrameEstimate > 0) {
      const cap = inputFrameEstimate / (TARGET_GRAINS * sampleRate);
      if (cap < frameSec) frameSec = Math.max(MIN_FRAME_SEC, cap);
    }

    let N = Math.max(16, Math.round(sampleRate * frameSec));
    if (N % 2 === 1) N += 1;
    this.N = N;
    this.Hs = Math.max(1, Math.round(N / 4));
    this.W = Math.max(1, Math.round(sampleRate * (options?.searchSec ?? DEFAULT_SEARCH_SEC)));

    const win = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      win[k] = 0.5 * (1 - Math.cos((2 * Math.PI * k) / N));
    }
    this.window = win;

    this.buf = Array.from({ length: channels }, () => new Float32Array(0));
    this.mono = new Float32Array(0);
    this.out = Array.from({ length: channels }, () => new Float32Array(0));
    this.winSum = new Float32Array(0);
  }

  /**
   * Feeds planar channel chunks into the WSOLA buffer and returns any finalized
   * time-stretched planar output frames ready up to this point.
   */
  process(planarInput: Float32Array[]): Float32Array[] {
    if (this.flushed) {
      throw new Error("WsolaTimeStretcher.process() called after flush()");
    }
    if (planarInput.length !== this.channels) {
      throw new Error(`Expected ${this.channels} channels, got ${planarInput.length}`);
    }
    const len = planarInput[0]?.length ?? 0;
    if (len === 0) {
      return Array.from({ length: this.channels }, () => new Float32Array(0));
    }

    if (this.passthrough) {
      return planarInput.map((ch) => new Float32Array(ch));
    }

    this.ensureInputCapacity(len);
    for (let c = 0; c < this.channels; c++) {
      const ch = planarInput[c];
      if (!ch || ch.length !== len) {
        throw new Error("All planar channels in a block must share identical sample counts");
      }
      this.buf[c]!.set(ch, this.bufLen);
    }

    const invCh = 1 / this.channels;
    for (let i = 0; i < len; i++) {
      let sum = 0;
      for (let c = 0; c < this.channels; c++) {
        sum += planarInput[c]![i] ?? 0;
      }
      this.mono[this.bufLen + i] = sum * invCh;
    }
    this.bufLen += len;

    return this.drain(false);
  }

  private ensureInputCapacity(extra: number): void {
    const needed = this.bufLen + extra;
    const cap = this.mono.length;
    if (needed <= cap) return;
    const nextCap = Math.max(needed, cap * 2, this.N * 8, 8192);
    for (let c = 0; c < this.channels; c++) {
      const next = new Float32Array(nextCap);
      if (this.bufLen > 0) next.set(this.buf[c]!.subarray(0, this.bufLen), 0);
      this.buf[c] = next;
    }
    const nextMono = new Float32Array(nextCap);
    if (this.bufLen > 0) nextMono.set(this.mono.subarray(0, this.bufLen), 0);
    this.mono = nextMono;
  }

  /**
   * Flushes any trailing samples remaining in the analysis window and marks the stretcher complete.
   */
  flush(): Float32Array[] {
    if (this.flushed) {
      return Array.from({ length: this.channels }, () => new Float32Array(0));
    }
    this.flushed = true;
    if (this.passthrough) {
      return Array.from({ length: this.channels }, () => new Float32Array(0));
    }
    return this.drain(true);
  }

  private get bufAvail(): number {
    return this.bufLen - this.bufReadOffset;
  }

  private drain(final: boolean): Float32Array[] {
    const chunkLists: Float32Array[][] = Array.from({ length: this.channels }, () => []);

    while (true) {
      const bufEnd = this.bufStart + this.bufAvail;
      const pos = this.nextAnalysis;
      if (!final) {
        if (pos + this.W + this.N + this.Hs * this.tempo > bufEnd) break;
      } else {
        if (pos >= bufEnd) break;
      }

      this.placeGrain(pos);

      const refStart = pos + this.Hs;
      const nominalNext = Math.round((this.frame + 1) * this.Hs * this.tempo);
      const delta = this.findBestDelta(refStart, nominalNext);

      this.nextAnalysis = nominalNext + delta;
      this.frame++;

      const readyEnd = this.frame * this.Hs - (this.N - this.Hs);
      if (readyEnd > this.outStart) {
        this.collect(readyEnd, chunkLists);
      }

      const safeKeep = Math.min(refStart, nominalNext - this.W) - 1;
      if (safeKeep > this.bufStart) {
        this.discardBelow(safeKeep);
      }
    }

    if (final) {
      this.collectAll(chunkLists);
    }

    return chunkLists.map(joinFloat32Chunks);
  }

  private sampleAt(channel: number, absIndex: number): number {
    const rel = absIndex - this.bufStart;
    if (rel < 0 || rel >= this.bufAvail) return 0;
    return this.buf[channel]![this.bufReadOffset + rel] ?? 0;
  }

  private monoAt(absIndex: number): number {
    const rel = absIndex - this.bufStart;
    if (rel < 0 || rel >= this.bufAvail) return 0;
    return this.mono[this.bufReadOffset + rel] ?? 0;
  }

  private placeGrain(pos: number): void {
    const outAbs = this.frame * this.Hs;
    this.ensureOut(outAbs + this.N);
    const base = this.outReadOffset + (outAbs - this.outStart);
    this.outWrittenEnd = Math.max(this.outWrittenEnd, base + this.N);

    for (let c = 0; c < this.channels; c++) {
      const dst = this.out[c]!;
      for (let k = 0; k < this.N; k++) {
        dst[base + k] = (dst[base + k] ?? 0) + this.sampleAt(c, pos + k) * (this.window[k] ?? 0);
      }
    }
    for (let k = 0; k < this.N; k++) {
      this.winSum[base + k] = (this.winSum[base + k] ?? 0) + (this.window[k] ?? 0);
    }
    this.placedAny = true;
  }

  private findBestDelta(refStart: number, target: number): number {
    const bufEnd = this.bufStart + this.bufAvail;
    if (refStart + this.N > bufEnd) return 0;

    let refEnergy = 0;
    for (let k = 0; k < this.N; k++) {
      const r = this.monoAt(refStart + k);
      refEnergy += r * r;
    }
    if (refEnergy === 0) return 0;

    let bestDelta = 0;
    let bestScore = -Infinity;
    const loDelta = Math.max(-this.W, this.bufStart - target);
    const hiDelta = Math.min(this.W, bufEnd - this.N - target);

    for (let delta = loDelta; delta <= hiDelta; delta++) {
      const candStart = target + delta;
      let dot = 0;
      let energy = 0;
      for (let k = 0; k < this.N; k++) {
        const cVal = this.monoAt(candStart + k);
        dot += cVal * this.monoAt(refStart + k);
        energy += cVal * cVal;
      }
      const score = energy > 0 ? dot / Math.sqrt(energy) : 0;
      if (score > bestScore) {
        bestScore = score;
        bestDelta = delta;
      }
    }
    return bestDelta;
  }

  private ensureOut(absEnd: number): void {
    const needed = this.outReadOffset + (absEnd - this.outStart);
    const firstLen = this.out[0]?.length ?? 0;
    if (needed <= firstLen) return;

    const nextLen = Math.max(needed, firstLen * 2, this.N * 4);
    for (let c = 0; c < this.channels; c++) {
      const grown = new Float32Array(nextLen);
      if (this.outWrittenEnd > 0) grown.set(this.out[c]!.subarray(0, this.outWrittenEnd), 0);
      this.out[c] = grown;
    }
    const grownWin = new Float32Array(nextLen);
    if (this.outWrittenEnd > 0) grownWin.set(this.winSum.subarray(0, this.outWrittenEnd), 0);
    this.winSum = grownWin;
  }

  private collect(absEnd: number, emitted: Float32Array[][]): void {
    const count = absEnd - this.outStart;
    if (count <= 0) return;

    const r0 = this.outReadOffset;
    for (let c = 0; c < this.channels; c++) {
      const src = this.out[c]!;
      const chunk = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const w = this.winSum[r0 + i] ?? 0;
        const val = src[r0 + i] ?? 0;
        chunk[i] = w > 1e-6 ? val / w : val;
      }
      emitted[c]!.push(chunk);
    }
    this.outReadOffset += count;
    this.outStart = absEnd;

    // Compact consumed prefix only once >= 65536 samples accumulate so collection stays amortized O(N).
    if (this.outReadOffset >= 65536) {
      const activeEnd = Math.max(this.outReadOffset, this.outWrittenEnd);
      const rem = activeEnd - this.outReadOffset;
      for (let c = 0; c < this.channels; c++) {
        const arr = this.out[c]!;
        if (rem > 0) arr.copyWithin(0, this.outReadOffset, activeEnd);
        arr.fill(0, rem, activeEnd);
      }
      if (rem > 0) this.winSum.copyWithin(0, this.outReadOffset, activeEnd);
      this.winSum.fill(0, rem, activeEnd);
      this.outReadOffset = 0;
      this.outWrittenEnd = rem;
    }
  }

  private collectAll(emitted: Float32Array[][]): void {
    if (!this.placedAny) return;
    const end = (this.frame - 1) * this.Hs + this.N;
    this.collect(end, emitted);
  }

  private discardBelow(absIndex: number): void {
    const drop = Math.min(absIndex - this.bufStart, this.bufAvail);
    if (drop <= 0) return;
    this.bufReadOffset += drop;
    this.bufStart += drop;

    if (this.bufReadOffset >= 65536) {
      const rem = this.bufAvail;
      for (let c = 0; c < this.channels; c++) {
        if (rem > 0) this.buf[c]!.copyWithin(0, this.bufReadOffset, this.bufLen);
      }
      if (rem > 0) this.mono.copyWithin(0, this.bufReadOffset, this.bufLen);
      this.bufLen = rem;
      this.bufReadOffset = 0;
    }
  }
}

function joinFloat32Chunks(chunks: Float32Array[]): Float32Array {
  if (chunks.length === 0) return new Float32Array(0);
  if (chunks.length === 1) return chunks[0]!;
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Float32Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/**
 * Convenience one-shot helper for stretching planar audio channels cleanly without
 * chipmunk pitch shifting.
 */
export function stretchPlanarAudio(
  channels: Float32Array[],
  sampleRate: number,
  tempo: number,
  options?: WsolaOptions
): Float32Array[] {
  if (channels.length === 0) return [];
  const totalSamples = channels[0]?.length ?? 0;
  if (totalSamples === 0 || Math.abs(tempo - 1) < PASSTHROUGH_EPSILON) {
    return channels.map((ch) => new Float32Array(ch));
  }
  const stretcher = new WsolaTimeStretcher(
    sampleRate,
    channels.length,
    tempo,
    totalSamples,
    options
  );
  const head = stretcher.process(channels);
  const tail = stretcher.flush();
  return head.map((h, idx) => joinFloat32Chunks([h, tail[idx] ?? new Float32Array(0)]));
}
