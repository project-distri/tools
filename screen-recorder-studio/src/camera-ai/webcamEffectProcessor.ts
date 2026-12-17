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
import { unmixForegroundEdgeColor } from "./guidedMatteCpu";
import {
  SEG_MAX_CADENCE_MS,
  SEG_WORKING_HEIGHT,
  SEG_WORKING_WIDTH,
  SEGMENTATION_MODEL_URL,
  type SegWorkerResponse,
} from "./segmentationWorker";

export interface WebcamEffectStatus {
  modelCachedOffline: boolean;
  cachedBytes: number;
  active: boolean;
}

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
    if (this.worker && !this.busy && nowMs - this.lastDispatchAt >= SEG_MAX_CADENCE_MS) {
      const wCtx = this.workCanvas.getContext("2d", { willReadFrequently: true });
      if (wCtx) {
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
      }
    }

    if (!this.latestAlpha) {
      return null;
    }

    // Composite final matte on bounded square/working output canvas
    const outW = Math.min(480, Math.max(160, srcWidth));
    const outH = Math.min(480, Math.max(160, srcHeight));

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

    // Build edge-unmixed cutout ImageData at working alpha grid
    if (!this.bgCanvas) this.bgCanvas = document.createElement("canvas");
    this.bgCanvas.width = this.alphaWidth;
    this.bgCanvas.height = this.alphaHeight;
    const fgCtx = this.bgCanvas.getContext("2d", { willReadFrequently: true });
    if (!fgCtx) return null;

    fgCtx.drawImage(source, 0, 0, this.alphaWidth, this.alphaHeight);
    const fgImg = fgCtx.getImageData(0, 0, this.alphaWidth, this.alphaHeight);
    const px = fgImg.data;
    const len = this.alphaWidth * this.alphaHeight;
    for (let i = 0; i < len; i++) {
      const a = this.latestAlpha[i]! / 255;
      const off = i * 4;
      if (a > 0.02 && a < 0.96) {
        const unmixed = unmixForegroundEdgeColor(
          [px[off]! / 255, px[off + 1]! / 255, px[off + 2]! / 255],
          [0.5, 0.5, 0.5],
          a
        );
        px[off] = Math.round(unmixed[0] * 255);
        px[off + 1] = Math.round(unmixed[1] * 255);
        px[off + 2] = Math.round(unmixed[2] * 255);
      }
      px[off + 3] = this.latestAlpha[i]!;
    }
    mCtx.putImageData(fgImg, 0, 0);

    outCtx.clearRect(0, 0, outW, outH);

    if (appearance.webcamCutoutMode === "bokeh") {
      const blurPx = Math.max(4, Math.round(appearance.webcamBokehStrength * 18));
      outCtx.save();
      outCtx.filter = `blur(${blurPx}px)`;
      outCtx.drawImage(source, 0, 0, outW, outH);
      outCtx.restore();
    } else if (appearance.webcamCutoutMode === "backdrop") {
      const [s0, s1] = parseCssStopsForShader(appearance.webcamBackdropColor);
      const grad = outCtx.createLinearGradient(0, 0, outW, outH);
      grad.addColorStop(0, s0);
      grad.addColorStop(1, s1);
      outCtx.fillStyle = grad;
      outCtx.fillRect(0, 0, outW, outH);
    }

    // Layer crisp bilinear/upscaled cutout subject cleanly on top
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = "high";
    outCtx.drawImage(this.maskCanvas, 0, 0, outW, outH);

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
