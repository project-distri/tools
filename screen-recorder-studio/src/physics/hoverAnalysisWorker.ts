/**
 * @module physics/hoverAnalysisWorker
 *
 * Dedicated Web Worker executing `HoverDetector` over downscaled 8-bit grayscale frames sent
 * as Transferable buffers so hover-burst scanning stays 100% off the Studio UI thread.
 */
import { HoverDetector } from "./hoverAnalysis";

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

export type HoverWorkerResponse = {
  type: "result";
  changesMs: number[];
};

let detector: HoverDetector | null = null;

self.onmessage = (event: MessageEvent<HoverWorkerRequest>) => {
  const msg = event.data;
  if (msg.type === "init") {
    detector = new HoverDetector(msg.width, msg.height);
    return;
  }
  if (msg.type === "frame") {
    detector?.pushFrame(msg.timeMs, msg.luma, msg.pointer, msg.busy);
    return;
  }
  if (msg.type === "finish") {
    const changesMs = detector ? detector.finish() : [];
    detector = null;
    self.postMessage({ type: "result", changesMs } satisfies HoverWorkerResponse);
  }
};
