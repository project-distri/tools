/**
 * @module audio/waveformExtractor
 *
 * Caches decoded audio peak contours per project media asset by decoding `Blob` bytes cleanly
 * through `AudioContext.decodeAudioData` and computing `99.5th`-percentile normalized peaks on
 * `waveformWorker.ts`.
 */
import {
  computeNormalizedPeaks,
  type WaveformWorkerResponse,
} from "./waveformWorker";

export const DEFAULT_WAVEFORM_PEAKS = 1200;
export const MAX_WAVEFORM_PEAKS = 200_000;

/** Normalized peak envelope array `[0..1]` alongside the decoded clip duration in milliseconds. */
export interface AudioPeaksData {
  peaks: Float32Array;
  durationMs: number;
}

class WaveformExtractorManager {
  private cache = new Map<string, AudioPeaksData>();
  private inflight = new Map<string, Promise<AudioPeaksData>>();
  private worker: Worker | null = null;
  private reqId = 1;
  private pending = new Map<
    number,
    { resolve: (p: Float32Array) => void; reject: (err: Error) => void }
  >();

  private runWorkerPeaks(channels: Float32Array[], samples: number): Promise<Float32Array> {
    if (typeof Worker === "undefined") {
      return Promise.resolve(computeNormalizedPeaks(channels, samples));
    }
    try {
      if (!this.worker) {
        const w = new Worker(new URL("./waveformWorker.ts", import.meta.url), {
          type: "module",
        });
        const failPending = (reason: string) => {
          const err = new Error(reason);
          for (const [, pending] of this.pending) {
            pending.reject(err);
          }
          this.pending.clear();
          w.terminate();
          if (this.worker === w) this.worker = null;
        };
        w.onmessage = (event: MessageEvent<WaveformWorkerResponse>) => {
          const { requestId, peaks, error } = event.data;
          const entry = this.pending.get(requestId);
          if (!entry) return;
          this.pending.delete(requestId);
          if (error || !peaks) entry.reject(new Error(error || "Waveform worker error"));
          else entry.resolve(peaks);
        };
        w.onerror = (ev) => failPending(ev.message || "Waveform worker failed");
        w.onmessageerror = () => failPending("Waveform worker message deserialization failed");
        this.worker = w;
      }

      return new Promise((resolve, reject) => {
        const requestId = this.reqId++;
        this.pending.set(requestId, { resolve, reject });
        this.worker!.postMessage(
          { requestId, channels, samples },
          channels.map((c) => c.buffer)
        );
      });
    } catch {
      return Promise.resolve(computeNormalizedPeaks(channels, samples));
    }
  }

  async extractFromBlob(
    cacheKey: string,
    blob: Blob,
    minPeaks = DEFAULT_WAVEFORM_PEAKS
  ): Promise<AudioPeaksData | null> {
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const existing = this.inflight.get(cacheKey);
    if (existing) return existing;

    const job = (async (): Promise<AudioPeaksData | null> => {
      if (typeof AudioContext === "undefined") return null;
      const ctx = new AudioContext();
      try {
        const buffer = await blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(buffer);
        const peakCount = Math.min(
          MAX_WAVEFORM_PEAKS,
          Math.max(minPeaks, Math.floor(decoded.duration * 500))
        );
        const channels: Float32Array[] = [];
        for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
          channels.push(decoded.getChannelData(ch).slice());
        }
        const peaks = await this.runWorkerPeaks(channels, peakCount);
        const out: AudioPeaksData = {
          peaks,
          durationMs: decoded.duration * 1000,
        };
        this.cache.set(cacheKey, out);
        return out;
      } catch {
        // Video-only clips with no audio track resolve quietly to null
        return null;
      } finally {
        await ctx.close().catch(() => undefined);
      }
    })();

    const wrapped = job.then((res) => {
      this.inflight.delete(cacheKey);
      return (
        res ?? {
          peaks: new Float32Array(0),
          durationMs: 0,
        }
      );
    });

    this.inflight.set(cacheKey, wrapped);
    const out = await wrapped;
    return out.peaks.length > 0 ? out : null;
  }

  getCached(cacheKey: string): AudioPeaksData | null {
    return this.cache.get(cacheKey) ?? null;
  }
}

export const waveformExtractor = new WaveformExtractorManager();
