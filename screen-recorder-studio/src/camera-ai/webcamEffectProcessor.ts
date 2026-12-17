/**
 * @module camera-ai/webcamEffectProcessor
 *
 * Zero-idle-cost manager dispatching webcam frames (`<= 30 Hz` at `256x144`) to
 * `segmentationWorker.ts` only when `webcamCutoutMode !== "off"`, and rendering Bokeh Blur,
 * Transparent Cutout (with `[-0.25, +0.25]` edge unmixing), or Custom Backdrop composites onto
 * an offscreen canvas ready for `overlayRenderer`.
 */
import type { CanvasAppearance } from "../schema/project";
import { parseCssStopsForShader } from "../compositor/presets";
import {
  SEG_MAX_CADENCE_MS,
  SEG_WORKING_HEIGHT,
  SEG_WORKING_WIDTH,
  SEGMENTATION_MODEL_URL,
  type SegWorkerResponse,
} from "./segmentationWorker";

/** Cache and runtime activation state for the local webcam cutout pipeline. */
export interface WebcamEffectStatus {
  modelCachedOffline: boolean;
  cachedBytes: number;
  active: boolean;
}

/**
 * Orchestrates off-main-thread portrait segmentation, temporal mask refinement,
 * and virtual backdrop/blur compositing for live or recorded webcam streams.
 */
export class WebcamCutoutProcessor {
  private worker: Worker | null = null;
  private workCanvas: HTMLCanvasElement | null = null;
  private outputCanvas: HTMLCanvasElement | null = null;
  private maskCanvas: HTMLCanvasElement | null = null;
  private bgCanvas: HTMLCanvasElement | null = null;

  private lastDispatchAt = 0;
  private nextFrameId = 1;
  private busy = false;
  private latestAlpha: Uint8Array | null = null;
  private alphaWidth = SEG_WORKING_WIDTH;
  private alphaHeight = SEG_WORKING_HEIGHT;

  private onStatusChange?: (status: WebcamEffectStatus) => void;
  private status: WebcamEffectStatus = {
    modelCachedOffline: false,
    cachedBytes: 0,
    active: false,
  };

  constructor(onStatusChange?: (status: WebcamEffectStatus) => void) {
    this.onStatusChange = onStatusChange;
  }

  getStatus(): WebcamEffectStatus {
    return this.status;
  }

  private ensureWorker(): void {
    if (this.worker || typeof Worker === "undefined") return;
    try {
      const w = new Worker(new URL("./segmentationWorker.ts", import.meta.url), {
        type: "module",
      });
      w.onmessage = (event: MessageEvent<SegWorkerResponse>) => {
        const msg = event.data;
        if (msg.type === "ready") {
          this.status = {
            modelCachedOffline: msg.cachedOffline,
            cachedBytes: msg.cachedBytes,
            active: true,
          };
          this.onStatusChange?.(this.status);
        } else if (msg.type === "matte") {
          this.busy = false;
          this.latestAlpha = msg.alphaBytes;
          this.alphaWidth = msg.width;
          this.alphaHeight = msg.height;
        } else if (msg.type === "error") {
          this.busy = false;
        }
      };
      w.onerror = () => {
        this.busy = false;
      };
      w.onmessageerror = () => {
        this.busy = false;
      };
      const modelUrl =
        typeof document !== "undefined" && document.baseURI
          ? new URL("models/selfie_segmentation.onnx", document.baseURI).toString()
          : SEGMENTATION_MODEL_URL;
      w.postMessage({ type: "init", modelUrl });
      this.worker = w;
    } catch {
      this.busy = false;
    }
  }

  private teardownWorker(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.busy = false;
    this.latestAlpha = null;
    if (this.status.active) {
      this.status = { ...this.status, active: false };
      this.onStatusChange?.(this.status);
    }
  }

  /**
   * Returns `null` immediately with zero GPU/CPU cost when `webcamCutoutMode === "off"`.
   * When active, schedules `256x144` inference at `<= 30 Hz` and composites bokeh/cutout/backdrop.
   */
  processFrame(
    source: CanvasImageSource | null,
    srcWidth: number,
    srcHeight: number,
    appearance: CanvasAppearance,
    nowMs = typeof performance !== "undefined" ? performance.now() : Date.now()
  ): HTMLCanvasElement | null {
    if (appearance.webcamCutoutMode === "off" || !source || srcWidth <= 0 || srcHeight <= 0) {
      this.teardownWorker();
      return null;
    }

    if (typeof document === "undefined") return null;
    this.ensureWorker();

    if (!this.workCanvas) {
      this.workCanvas = document.createElement("canvas");
      this.workCanvas.width = SEG_WORKING_WIDTH;
      this.workCanvas.height = SEG_WORKING_HEIGHT;
    }

    // Dispatch at <= 30 Hz without overlapping queued frames
    const srcState = source as { readyState?: number; complete?: boolean };
    const sourceReady =
      (typeof srcState.readyState !== "number" || srcState.readyState >= 2) &&
      (typeof srcState.complete !== "boolean" || srcState.complete);

    if (sourceReady && this.worker && !this.busy && nowMs - this.lastDispatchAt >= SEG_MAX_CADENCE_MS) {
      const wCtx = this.workCanvas.getContext("2d", { willReadFrequently: true });
      if (wCtx) {
        try {
          wCtx.drawImage(source, 0, 0, SEG_WORKING_WIDTH, SEG_WORKING_HEIGHT);
          const img = wCtx.getImageData(0, 0, SEG_WORKING_WIDTH, SEG_WORKING_HEIGHT);
          this.busy = true;
          this.lastDispatchAt = nowMs;
          this.worker.postMessage(
            {
              type: "process",
              frameId: this.nextFrameId++,
              width: SEG_WORKING_WIDTH,
              height: SEG_WORKING_HEIGHT,
              rgba: img.data,
              edgeSoftness: appearance.webcamEdgeSoftness,
            },
            [img.data.buffer]
          );
        } catch {
          this.busy = false;
        }
      }
    }

    if (!this.latestAlpha) {
      return null;
    }

    // Preserve webcam source aspect ratio (never squash 16:9 to 1:1 480x480)
    const aspectScale = Math.min(1, 480 / Math.max(1, srcWidth, srcHeight));
    const outW = Math.max(2, Math.round(srcWidth * aspectScale));
    const outH = Math.max(2, Math.round(srcHeight * aspectScale));

    if (!this.outputCanvas) this.outputCanvas = document.createElement("canvas");
    if (this.outputCanvas.width !== outW || this.outputCanvas.height !== outH) {
      this.outputCanvas.width = outW;
      this.outputCanvas.height = outH;
    }
    const outCtx = this.outputCanvas.getContext("2d");
    if (!outCtx) return null;

    if (!this.maskCanvas) this.maskCanvas = document.createElement("canvas");
    if (this.maskCanvas.width !== this.alphaWidth || this.maskCanvas.height !== this.alphaHeight) {
      this.maskCanvas.width = this.alphaWidth;
      this.maskCanvas.height = this.alphaHeight;
    }
    const mCtx = this.maskCanvas.getContext("2d");
    if (!mCtx) return null;

    // Upload only alpha matte onto maskCanvas at working grid (avoid 144p downsampling of presenter RGB).
    const maskImg = mCtx.createImageData(this.alphaWidth, this.alphaHeight);
    const mPx = maskImg.data;
    const len = this.alphaWidth * this.alphaHeight;
    for (let i = 0; i < len; i++) {
      const off = i * 4;
      mPx[off] = 255;
      mPx[off + 1] = 255;
      mPx[off + 2] = 255;
      mPx[off + 3] = this.latestAlpha[i]!;
    }
    mCtx.putImageData(maskImg, 0, 0);

    // Composite full-resolution outW x outH foreground RGB masked by bilinear-upscaled AI alpha
    if (!this.bgCanvas) this.bgCanvas = document.createElement("canvas");
    if (this.bgCanvas.width !== outW || this.bgCanvas.height !== outH) {
      this.bgCanvas.width = outW;
      this.bgCanvas.height = outH;
    }
    const fgCtx = this.bgCanvas.getContext("2d");
    if (!fgCtx || !sourceReady) return null;

    fgCtx.save();
    fgCtx.globalCompositeOperation = "source-over";
    fgCtx.clearRect(0, 0, outW, outH);
    try {
      fgCtx.drawImage(source, 0, 0, outW, outH);
    } catch {
      fgCtx.restore();
      return null;
    }
    fgCtx.globalCompositeOperation = "destination-in";
    fgCtx.imageSmoothingEnabled = true;
    fgCtx.imageSmoothingQuality = "high";
    fgCtx.drawImage(this.maskCanvas, 0, 0, outW, outH);
    fgCtx.restore();

    outCtx.clearRect(0, 0, outW, outH);

    if (appearance.webcamCutoutMode === "bokeh") {
      const blurPx = Math.max(4, Math.round(appearance.webcamBokehStrength * 18));
      outCtx.save();
      try {
        if (typeof outCtx.filter === "string") {
          outCtx.filter = `blur(${blurPx}px)`;
          outCtx.drawImage(source, 0, 0, outW, outH);
        } else {
          // Software bokeh fallback via smoothed downsample/upscale
          const lowW = Math.max(8, Math.round(outW / 12));
          const lowH = Math.max(8, Math.round(outH / 12));
          const bw = this.workCanvas.getContext("2d");
          if (bw) {
            bw.clearRect(0, 0, SEG_WORKING_WIDTH, SEG_WORKING_HEIGHT);
            bw.drawImage(source, 0, 0, lowW, lowH);
            outCtx.imageSmoothingEnabled = true;
            outCtx.drawImage(this.workCanvas, 0, 0, lowW, lowH, 0, 0, outW, outH);
          }
        }
      } catch {
        // Ignore unready frame draw
      }
      outCtx.restore();
    } else if (appearance.webcamCutoutMode === "backdrop") {
      const [s0, s1] = parseCssStopsForShader(appearance.webcamBackdropColor);
      const grad = outCtx.createLinearGradient(0, 0, outW, outH);
      grad.addColorStop(0, s0);
      grad.addColorStop(1, s1);
      outCtx.fillStyle = grad;
      outCtx.fillRect(0, 0, outW, outH);
    }

    // Layer crisp full-resolution foreground cutout cleanly over backdrop/bokeh
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = "high";
    outCtx.drawImage(this.bgCanvas, 0, 0, outW, outH);

    return this.outputCanvas;
  }

  dispose(): void {
    this.teardownWorker();
    this.workCanvas = null;
    this.outputCanvas = null;
    this.maskCanvas = null;
    this.bgCanvas = null;
  }
}
