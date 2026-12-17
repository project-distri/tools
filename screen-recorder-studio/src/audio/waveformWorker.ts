/**
 * @module audio/waveformWorker
 *
 * Off-thread Web Worker & pure DSP peak reducer performing bucketed multi-channel peak
 * extraction with `99.5th`-percentile robust normalization so transient clicks/pops never squash
 * normal spoken dialogue waveforms.
 */

export interface WaveformWorkerRequest {
  requestId: number;
  channels: Float32Array[];
  samples: number;
}

/** Response payload emitted by `waveformWorker` containing normalized peak samples or an error string. */
export interface WaveformWorkerResponse {
  requestId: number;
  peaks?: Float32Array;
  error?: string;
}

/**
 * Downsamples multi-channel PCM audio into `samples` peak buckets and normalizes via
 * `99.5th`-percentile clamping (`<= 1.0`) with clean zero-fallbacks for silent streams.
 */
export function computeNormalizedPeaks(
  channels: readonly Float32Array[],
  samples: number
): Float32Array {
  if (channels.length === 0 || samples <= 0) {
    return new Float32Array(0);
  }
  const firstChannel = channels[0]!;
  const total = firstChannel.length;
  if (total === 0) {
    return new Float32Array(samples);
  }

  const result = new Float32Array(samples);
  const blockSize = total / samples;

  for (let i = 0; i < samples; i++) {
    const start = Math.floor(i * blockSize);
    const end = Math.min(total, Math.floor((i + 1) * blockSize));
    const actualEnd = Math.max(start + 1, end);

    let max = 0;
    for (let j = start; j < actualEnd && j < total; j++) {
      for (let c = 0; c < channels.length; c++) {
        const val = Math.abs(channels[c]![j]!);
        if (val > max) max = val;
      }
    }
    result[i] = max;
  }

  // Robust 99.5th-percentile normalization prevents isolated plosive/click transients from crushing
  // normal vocal dynamics down to hairline pixels.
  const sorted = Float32Array.from(result).sort();
  const pIndex = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.995));
  let robustMax = sorted[pIndex] ?? 0;

  if (robustMax === 0) {
    for (let i = 0; i < result.length; i++) {
      if (result[i]! > robustMax) robustMax = result[i]!;
    }
  }

  if (robustMax > 0) {
    for (let i = 0; i < result.length; i++) {
      result[i] = Math.min(1, result[i]! / robustMax);
    }
  }
  return result;
}

const workerGlobal = globalThis as unknown as {
  WorkerGlobalScope?: { prototype: object };
};

const isWorkerScope =
  typeof self !== "undefined" &&
  typeof document === "undefined" &&
  typeof workerGlobal.WorkerGlobalScope === "function" &&
  self instanceof (workerGlobal.WorkerGlobalScope as unknown as new () => unknown);

if (isWorkerScope) {
  self.onmessage = (event: MessageEvent<WaveformWorkerRequest>) => {
    const { requestId, channels, samples } = event.data;
    const post = (msg: WaveformWorkerResponse, transfer?: Transferable[]) => {
      const target = self as unknown as {
        postMessage(m: WaveformWorkerResponse, t?: Transferable[]): void;
      };
      if (transfer) target.postMessage(msg, transfer);
      else target.postMessage(msg);
    };

    try {
      const peaks = computeNormalizedPeaks(channels, samples);
      post({ requestId, peaks }, [peaks.buffer]);
    } catch (err) {
      post({
        requestId,
        error: err instanceof Error ? err.message : "Waveform worker error",
      });
    }
  };
}
