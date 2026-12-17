/**
 * @module physics/hoverAnalysisWorker
 *
 * Dedicated Web Worker executing `HoverDetector` over downscaled 8-bit grayscale frames sent
 * as Transferable buffers so hover-burst scanning stays 100% off the Studio UI thread.
 */
import { HoverDetector } from "./hoverAnalysis";

/** Request messages posted to the UI hover heatmap Web Worker. */
export type HoverWorkerRequest =
  | { type: "init"; width: number; height: number }
  | {
      type: "frame";
      timeMs: number;
      luma: Uint8Array;
      pointer: [number, number] | null;
      busy: boolean;
    }
  | { type: "finish" };

/** Progress, completion, or error messages emitted by the hover analysis worker. */
export type HoverWorkerResponse = {
  type: "result";
  changesMs: number[];
};

let detector: HoverDetector | null = null;

self.onmessage = (event: MessageEvent<HoverWorkerRequest>) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  try {
    if (msg.type === "init") {
      const w = Number.isFinite(msg.width) ? Math.max(1, Math.floor(msg.width)) : 1;
      const h = Number.isFinite(msg.height) ? Math.max(1, Math.floor(msg.height)) : 1;
      detector = new HoverDetector(w, h);
      return;
    }
    if (msg.type === "frame") {
      if (Number.isFinite(msg.timeMs)) {
        detector?.pushFrame(msg.timeMs, msg.luma, msg.pointer, msg.busy);
      }
      return;
    }
    if (msg.type === "finish") {
      const changesMs = detector ? detector.finish() : [];
      detector = null;
      self.postMessage({ type: "result", changesMs } satisfies HoverWorkerResponse);
    }
  } catch {
    detector = null;
    if (msg.type === "finish") {
      self.postMessage({ type: "result", changesMs: [] } satisfies HoverWorkerResponse);
    }
  }
};
