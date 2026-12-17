/**
 * @module capture/instantCompositor
 *
 * Smooth 60 FPS Instant Mode compositing pipeline combining captured display video, rounded bezel
 * styling, optional gradient frame padding, and corner webcam PiP (`circle` / `squircle` / `rect`).
 *
 * Anti-stutter architecture:
 * - Screen-clocked `MediaStreamTrackProcessor` + `OffscreenCanvas` + `MediaStreamTrackGenerator`
 *   drives output frames at the display capture's full native FPS (`60 fps`), while an async
 *   webcam pump supplies the latest camera frame cleanly without ever throttling screen motion down
 *   to 15-30 fps webcam cadence.
 * - Pre-baked static gradient + drop-shadow layer cache (`StaticBackdropCache`) eliminates
 *   expensive per-frame 1080p/4K CPU Gaussian `shadowBlur` passes (< 1.5 ms/frame).
 * - Web-Worker-clocked `<canvas>` fallback paces frames cleanly with `requestFrame()` when
 *   supported, immune to background-tab timer throttling.
 */

export type CompositorCameraShape = "circle" | "squircle" | "rect";

/** Live bezel, padding, and corner-webcam configuration for `InstantCompositor`. */
export interface InstantCompositorConfig {
  cameraShape: CompositorCameraShape;
  cameraMirrored: boolean;
  /** Normalized `[0..0.12]` outer padding around the screen card. `0` draws full-bleed. */
  paddingRatio: number;
  cornerRadiusPx: number;
  backdropStart: string;
  backdropEnd: string;
}

export const DEFAULT_INSTANT_COMPOSITOR_CONFIG: InstantCompositorConfig = {
  cameraShape: "circle",
  cameraMirrored: true,
  paddingRatio: 0.045,
  cornerRadiusPx: 18,
  backdropStart: "#312e81",
  backdropEnd: "#09090b",
};

/** Control handle returned by `createInstantCompositor` for hot config updates & teardown. */
export interface InstantCompositorHandle {
  readonly outputStream: MediaStream;
  readonly mode: "track-processor" | "worker-canvas";
  updateConfig: (patch: Partial<InstantCompositorConfig>) => void;
  setCameraStream: (stream: MediaStream | null) => void;
  dispose: () => void;
}

/** Reusable pre-rendered gradient & drop-shadow surface keyed by layout parameters. */
export interface StaticBackdropCache {
  key: string;
  surface: OffscreenCanvas | HTMLCanvasElement;
}

type ProcessorCtor = new (init: { track: MediaStreamTrack }) => {
  readable: ReadableStream<VideoFrame>;
};

type GeneratorCtor = new (init: { kind: "video" }) => MediaStreamTrack & {
  writable: WritableStream<VideoFrame>;
};

/** Returns true when `MediaStreamTrackProcessor` & `VideoFrame` allow zero-timer screen-clocked compositing. */
export function supportsTrackProcessorCompositor(): boolean {
  const g = globalThis as unknown as {
    MediaStreamTrackProcessor?: unknown;
    MediaStreamTrackGenerator?: unknown;
    OffscreenCanvas?: unknown;
    VideoFrame?: unknown;
  };
  return (
    typeof g.MediaStreamTrackProcessor === "function" &&
    typeof g.MediaStreamTrackGenerator === "function" &&
    typeof g.OffscreenCanvas === "function" &&
    typeof g.VideoFrame === "function"
  );
}

/** Computes rounded rectangle corner radius for the corner webcam tile. */
export function resolveCameraBubbleRadius(
  shape: CompositorCameraShape,
  sizePx: number
): number {
  if (shape === "circle") return sizePx / 2;
  if (shape === "squircle") return Math.round(sizePx * 0.28);
  return 10;
}

function createBackdropSurface(
  width: number,
  height: number
): OffscreenCanvas | HTMLCanvasElement | null {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    return c;
  }
  return null;
}

function ensureCachedBackdrop(
  cache: StaticBackdropCache | undefined,
  width: number,
  height: number,
  drawW: number,
  drawH: number,
  drawX: number,
  drawY: number,
  radius: number,
  padX: number,
  padY: number,
  config: InstantCompositorConfig
): CanvasImageSource | null {
  if (!cache) return null;
  const nextKey = [
    width,
    height,
    drawW,
    drawH,
    padX,
    padY,
    radius,
    config.backdropStart,
    config.backdropEnd,
  ].join(":");

  if (cache.key !== nextKey) {
    if (cache.surface.width !== width) cache.surface.width = width;
    if (cache.surface.height !== height) cache.surface.height = height;
    const sCtx = cache.surface.getContext("2d") as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (sCtx) {
      sCtx.clearRect(0, 0, width, height);
      if (padX > 0 || padY > 0) {
        const grad = sCtx.createLinearGradient(0, 0, width, height);
        grad.addColorStop(0, config.backdropStart);
        grad.addColorStop(1, config.backdropEnd);
        sCtx.fillStyle = grad;
        sCtx.fillRect(0, 0, width, height);

        if (drawW > 0 && drawH > 0) {
          sCtx.save();
          sCtx.shadowColor = "rgba(0, 0, 0, 0.45)";
          sCtx.shadowBlur = 36;
          sCtx.shadowOffsetY = 14;
          sCtx.fillStyle = "#09090b";
          sCtx.beginPath();
          sCtx.roundRect(drawX, drawY, drawW, drawH, radius);
          sCtx.fill();
          sCtx.restore();
        }
      }
    }
    cache.key = nextKey;
  }
  return cache.surface;
}

/**
 * Draws a composited frame onto any 2D canvas context (`OffscreenCanvasRenderingContext2D` or
 * standard `CanvasRenderingContext2D`) with optional gradient framing, rounded screen bezel, and
 * centered-crop corner webcam overlay. Uses cached static backdrop + shadow layers when provided.
 */
export function drawCompositedFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  screenSource: CanvasImageSource | null,
  screenSize: { width: number; height: number },
  cameraSource: CanvasImageSource | null,
  cameraSize: { width: number; height: number },
  config: InstantCompositorConfig,
  backdropCache?: StaticBackdropCache
): void {
  const padX = Math.round(width * config.paddingRatio);
  const padY = Math.round(height * config.paddingRatio);

  let drawW = 0;
  let drawH = 0;
  let drawX = 0;
  let drawY = 0;
  let radius = 0;

  if (screenSource && screenSize.width > 0 && screenSize.height > 0) {
    const cardW = Math.max(16, width - padX * 2);
    const cardH = Math.max(16, height - padY * 2);
    const scale = Math.min(cardW / screenSize.width, cardH / screenSize.height);
    drawW = Math.round(screenSize.width * scale);
    drawH = Math.round(screenSize.height * scale);
    drawX = Math.round((width - drawW) / 2);
    drawY = Math.round((height - drawH) / 2);
    radius = padX > 0 ? Math.min(config.cornerRadiusPx, drawW / 6, drawH / 6) : 0;
  }

  const cachedBg = ensureCachedBackdrop(
    backdropCache,
    width,
    height,
    drawW,
    drawH,
    drawX,
    drawY,
    radius,
    padX,
    padY,
    config
  );

  if (cachedBg && (padX > 0 || padY > 0)) {
    ctx.drawImage(cachedBg, 0, 0);
  } else if (padX > 0 || padY > 0) {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, config.backdropStart);
    grad.addColorStop(1, config.backdropEnd);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    if (drawW > 0 && drawH > 0) {
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
      ctx.shadowBlur = 36;
      ctx.shadowOffsetY = 14;
      ctx.fillStyle = "#09090b";
      ctx.beginPath();
      ctx.roundRect(drawX, drawY, drawW, drawH, radius);
      ctx.fill();
      ctx.restore();
    }
  } else {
    // Clear opaque `{ alpha: false }` surface to solid black when padding is zero so shrunk
    // or aspect-mismatched frames never leave ghost trails from prior frames.
    ctx.clearRect(0, 0, width, height);
  }

  if (screenSource && drawW > 0 && drawH > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(drawX, drawY, drawW, drawH, radius);
    ctx.clip();
    ctx.drawImage(screenSource, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  if (cameraSource && cameraSize.width > 0 && cameraSize.height > 0) {
    const camSize = Math.max(120, Math.min(260, Math.round(Math.min(width, height) * 0.23)));
    const margin = Math.max(24, Math.round(width * 0.025));
    const camX = width - camSize - margin;
    const camY = height - camSize - margin;
    const camRadius = resolveCameraBubbleRadius(config.cameraShape, camSize);

    const cropSide = Math.min(cameraSize.width, cameraSize.height);
    const cropX = Math.max(0, (cameraSize.width - cropSide) / 2);
    const cropY = Math.max(0, (cameraSize.height - cropSide) / 2);

    ctx.save();
    // Lightweight soft rim offset avoids per-frame CPU blur stalls while keeping crisp depth
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.beginPath();
    ctx.roundRect(camX, camY + 4, camSize, camSize, camRadius);
    ctx.fill();

    ctx.beginPath();
    ctx.roundRect(camX, camY, camSize, camSize, camRadius);
    ctx.clip();

    if (config.cameraMirrored) {
      ctx.translate(camX + camSize, camY);
      ctx.scale(-1, 1);
      ctx.drawImage(cameraSource, cropX, cropY, cropSide, cropSide, 0, 0, camSize, camSize);
    } else {
      ctx.drawImage(cameraSource, cropX, cropY, cropSide, cropSide, camX, camY, camSize, camSize);
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = Math.max(2, Math.round(camSize * 0.018));
    ctx.beginPath();
    ctx.roundRect(camX, camY, camSize, camSize, camRadius);
    ctx.stroke();
    ctx.restore();
  }
}

function createWorkerTicker(fps: number, onTick: () => void): () => void {
  const intervalMs = Math.max(8, Math.floor(1000 / Math.max(1, fps)));
  if (typeof Worker !== "undefined" && typeof Blob !== "undefined" && typeof URL !== "undefined") {
    try {
      const code = `const ms=${intervalMs};const id=setInterval(()=>self.postMessage(1),ms);self.onmessage=()=>clearInterval(id);`;
      const blobUrl = URL.createObjectURL(new Blob([code], { type: "application/javascript" }));
      const worker = new Worker(blobUrl);
      worker.onmessage = () => onTick();
      return () => {
        worker.postMessage("stop");
        worker.terminate();
        URL.revokeObjectURL(blobUrl);
      };
    } catch {
      // Fall back to window interval if Worker CSP/environment restricts Blob workers
    }
  }
  const timer = globalThis.setInterval(onTick, intervalMs);
  return () => globalThis.clearInterval(timer);
}

/**
 * Composes display video + optional camera PiP + optional mixed audio tracks into a single
 * live `MediaStream` suitable for smooth 60 FPS `MediaRecorder` encoding in Instant Mode.
 */
export function createInstantCompositor(options: {
  screenStream: MediaStream;
  cameraStream: MediaStream | null;
  audioStream?: MediaStream | null;
  fps?: number;
  initialConfig?: Partial<InstantCompositorConfig>;
}): InstantCompositorHandle {
  const screenTrack = options.screenStream.getVideoTracks()[0];
  const screenSettings = screenTrack?.getSettings?.();
  const inferredFps =
    screenSettings?.frameRate && screenSettings.frameRate > 0 ? screenSettings.frameRate : 60;
  const targetFps = Math.min(60, Math.max(24, Math.round(options.fps ?? inferredFps)));

  let config: InstantCompositorConfig = {
    ...DEFAULT_INSTANT_COMPOSITOR_CONFIG,
    ...options.initialConfig,
  };
  let activeCameraStream = options.cameraStream;
  let disposed = false;

  const initialW = screenSettings?.width && screenSettings.width > 0 ? screenSettings.width : 1920;
  const initialH =
    screenSettings?.height && screenSettings.height > 0 ? screenSettings.height : 1080;

  const backdropSurface = createBackdropSurface(initialW, initialH);
  const backdropCache: StaticBackdropCache | undefined = backdropSurface
    ? { key: "", surface: backdropSurface }
    : undefined;

  // Prefer screen-clocked VideoFrame TransformStream on Chromium so screen motion always runs at full capture FPS.
  if (screenTrack && supportsTrackProcessorCompositor()) {
    const g = globalThis as unknown as {
      MediaStreamTrackProcessor: ProcessorCtor;
      MediaStreamTrackGenerator: GeneratorCtor;
    };

    const screenProcessor = new g.MediaStreamTrackProcessor({ track: screenTrack });
    const generator = new g.MediaStreamTrackGenerator({ kind: "video" });

    const canvas = new OffscreenCanvas(initialW, initialH);
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      try {
        generator.stop();
      } catch {
        // Ignore already ended generator
      }
      void screenProcessor.readable.cancel().catch(() => undefined);
    } else {
      let latestCameraFrame: VideoFrame | null = null;
      let camReader: ReadableStreamDefaultReader<VideoFrame> | null = null;
      let camPumpToken = 0;

      const startCameraPump = (camStream: MediaStream | null) => {
        camPumpToken += 1;
        const myToken = camPumpToken;
        void camReader?.cancel().catch(() => undefined);
        camReader = null;
        latestCameraFrame?.close();
        latestCameraFrame = null;

        const camTrack = camStream?.getVideoTracks()[0];
        if (!camTrack) return;

        const camProc = new g.MediaStreamTrackProcessor({ track: camTrack });
        const reader = camProc.readable.getReader();
        camReader = reader;

        void (async () => {
          try {
            while (!disposed && myToken === camPumpToken) {
              const { done, value } = await reader.read();
              if (done || !value) break;
              if (disposed || myToken !== camPumpToken) {
                value.close();
                break;
              }
              const prev = latestCameraFrame;
              latestCameraFrame = value;
              prev?.close();
            }
          } catch {
            // Camera stopped or unavailable; screen track continues at full FPS.
          }
        })();
      };

      startCameraPump(activeCameraStream);

      const transformer = new TransformStream<VideoFrame, VideoFrame>({
        transform(screenFrame, controller) {
          if (disposed || generator.readyState === "ended") {
            screenFrame.close();
            latestCameraFrame?.close();
            latestCameraFrame = null;
            controller.terminate();
            return;
          }

          const frameW = screenFrame.displayWidth || canvas.width || initialW;
          const frameH = screenFrame.displayHeight || canvas.height || initialH;
          if (canvas.width !== frameW || canvas.height !== frameH) {
            canvas.width = frameW;
            canvas.height = frameH;
          }

          drawCompositedFrame(
            ctx,
            canvas.width,
            canvas.height,
            screenFrame,
            {
              width: screenFrame.displayWidth,
              height: screenFrame.displayHeight,
            },
            activeCameraStream && latestCameraFrame ? latestCameraFrame : null,
            {
              width: latestCameraFrame?.displayWidth ?? 0,
              height: latestCameraFrame?.displayHeight ?? 0,
            },
            config,
            backdropCache
          );

          let outFrame: VideoFrame | null = null;
          try {
            outFrame = new VideoFrame(canvas, {
              timestamp: screenFrame.timestamp,
              ...(screenFrame.duration !== null && screenFrame.duration !== undefined
                ? { duration: screenFrame.duration }
                : {}),
            });
            controller.enqueue(outFrame);
            outFrame = null;
          } finally {
            outFrame?.close();
            screenFrame.close();
          }
        },
        flush() {
          latestCameraFrame?.close();
          latestCameraFrame = null;
        },
      });

      void screenProcessor.readable
        .pipeThrough(transformer)
        .pipeTo(generator.writable)
        .catch(() => {
          latestCameraFrame?.close();
          latestCameraFrame = null;
        });

      const outputStream = new MediaStream([generator]);
      if (options.audioStream) {
        for (const audioTrack of options.audioStream.getAudioTracks()) {
          outputStream.addTrack(audioTrack);
        }
      }

      return {
        outputStream,
        mode: "track-processor",
        updateConfig(patch) {
          config = { ...config, ...patch };
        },
        setCameraStream(stream) {
          activeCameraStream = stream;
          startCameraPump(stream);
        },
        dispose() {
          disposed = true;
          camPumpToken += 1;
          void camReader?.cancel().catch(() => undefined);
          latestCameraFrame?.close();
          latestCameraFrame = null;
          try {
            generator.stop();
          } catch {
            // Ignore already ended track
          }
        },
      };
    }
  }

  // Fallback Mode: Web Worker ticked hidden HTMLCanvasElement + cached backdrop + captureStream()
  const canvas = document.createElement("canvas");
  canvas.width = initialW;
  canvas.height = initialH;
  const ctx = canvas.getContext("2d", { alpha: false });

  const screenVideo = document.createElement("video");
  screenVideo.muted = true;
  screenVideo.playsInline = true;
  screenVideo.srcObject = options.screenStream;
  void screenVideo.play().catch(() => undefined);

  const cameraVideo = document.createElement("video");
  cameraVideo.muted = true;
  cameraVideo.playsInline = true;
  if (activeCameraStream) {
    cameraVideo.srcObject = activeCameraStream;
    void cameraVideo.play().catch(() => undefined);
  }

  const capturedStream = canvas.captureStream(targetFps);
  const capturedTrack = capturedStream.getVideoTracks()[0] as
    | (MediaStreamTrack & { requestFrame?: () => void })
    | undefined;

  const paintFrame = () => {
    if (disposed || !ctx) return;
    const sw = screenVideo.videoWidth || canvas.width;
    const sh = screenVideo.videoHeight || canvas.height;
    if (sw > 0 && sh > 0 && (canvas.width !== sw || canvas.height !== sh)) {
      canvas.width = sw;
      canvas.height = sh;
    }

    const hasCamera =
      Boolean(activeCameraStream) &&
      cameraVideo.readyState >= 2 &&
      cameraVideo.videoWidth > 0 &&
      cameraVideo.videoHeight > 0;

    drawCompositedFrame(
      ctx,
      canvas.width,
      canvas.height,
      screenVideo.readyState >= 2 ? screenVideo : null,
      { width: sw, height: sh },
      hasCamera ? cameraVideo : null,
      { width: cameraVideo.videoWidth, height: cameraVideo.videoHeight },
      config,
      backdropCache
    );
    capturedTrack?.requestFrame?.();
  };

  paintFrame();
  const stopTicker = createWorkerTicker(targetFps, paintFrame);

  if (options.audioStream) {
    for (const track of options.audioStream.getAudioTracks()) {
      capturedStream.addTrack(track);
    }
  }

  return {
    outputStream: capturedStream,
    mode: "worker-canvas",
    updateConfig(patch) {
      config = { ...config, ...patch };
    },
    setCameraStream(stream) {
      activeCameraStream = stream;
      cameraVideo.srcObject = stream;
      if (stream) {
        void cameraVideo.play().catch(() => undefined);
      }
    },
    dispose() {
      disposed = true;
      stopTicker();
      screenVideo.pause();
      cameraVideo.pause();
      screenVideo.srcObject = null;
      cameraVideo.srcObject = null;
      try {
        capturedTrack?.stop();
      } catch {
        // Ignore already stopped track
      }
    },
  };
}
