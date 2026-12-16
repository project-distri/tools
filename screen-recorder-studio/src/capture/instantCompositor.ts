/**
 * @module capture/instantCompositor
 *
 * Zero-stall Instant Mode compositing pipeline combining captured display video, rounded bezel
 * styling, optional gradient frame padding, and corner webcam PiP (`circle` / `squircle` / `rect`)
 * via Chromium `MediaStreamTrackProcessor` + `OffscreenCanvas` + `MediaStreamTrackGenerator` when
 * available, with a Web-Worker-clocked `<canvas>.captureStream` fallback for background-tab
 * immunity and non-Chromium engines.
 */

export type CompositorCameraShape = "circle" | "squircle" | "rect";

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

export interface InstantCompositorHandle {
  readonly outputStream: MediaStream;
  readonly mode: "track-processor" | "worker-canvas";
  updateConfig: (patch: Partial<InstantCompositorConfig>) => void;
  setCameraStream: (stream: MediaStream | null) => void;
  dispose: () => void;
}

type ProcessorCtor = new (init: { track: MediaStreamTrack }) => {
  readable: ReadableStream<VideoFrame>;
};

type GeneratorCtor = new (init: { kind: "video" }) => MediaStreamTrack & {
  writable: WritableStream<VideoFrame>;
};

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

/**
 * Draws a composited frame onto any 2D canvas context (`OffscreenCanvasRenderingContext2D` or
 * standard `CanvasRenderingContext2D`) with optional gradient framing, rounded screen bezel, and
 * centered-crop corner webcam overlay.
 */
export function drawCompositedFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  screenSource: CanvasImageSource | null,
  screenSize: { width: number; height: number },
  cameraSource: CanvasImageSource | null,
  cameraSize: { width: number; height: number },
  config: InstantCompositorConfig
): void {
  const padX = Math.round(width * config.paddingRatio);
  const padY = Math.round(height * config.paddingRatio);

  if (padX > 0 || padY > 0) {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, config.backdropStart);
    grad.addColorStop(1, config.backdropEnd);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.clearRect(0, 0, width, height);
  }

  if (screenSource && screenSize.width > 0 && screenSize.height > 0) {
    const cardW = Math.max(16, width - padX * 2);
    const cardH = Math.max(16, height - padY * 2);
    const scale = Math.min(cardW / screenSize.width, cardH / screenSize.height);
    const drawW = Math.round(screenSize.width * scale);
    const drawH = Math.round(screenSize.height * scale);
    const drawX = Math.round((width - drawW) / 2);
    const drawY = Math.round((height - drawH) / 2);
    const radius = padX > 0 ? Math.min(config.cornerRadiusPx, drawW / 6, drawH / 6) : 0;

    ctx.save();
    if (padX > 0) {
      ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
      ctx.shadowBlur = 36;
      ctx.shadowOffsetY = 14;
      ctx.fillStyle = "#09090b";
      ctx.beginPath();
      ctx.roundRect(drawX, drawY, drawW, drawH, radius);
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }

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
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.beginPath();
    ctx.roundRect(camX, camY, camSize, camSize, camRadius);
    ctx.fillStyle = "#09090b";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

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
  const intervalMs = Math.max(16, Math.round(1000 / Math.max(1, fps)));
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
 * live `MediaStream` suitable for immediate `MediaRecorder` encoding in Instant Mode.
 */
export function createInstantCompositor(options: {
  screenStream: MediaStream;
  cameraStream: MediaStream | null;
  audioStream?: MediaStream | null;
  fps?: number;
  initialConfig?: Partial<InstantCompositorConfig>;
}): InstantCompositorHandle {
  const targetFps = options.fps ?? 30;
  let config: InstantCompositorConfig = {
    ...DEFAULT_INSTANT_COMPOSITOR_CONFIG,
    ...options.initialConfig,
  };
  let activeCameraStream = options.cameraStream;
  let disposed = false;

  const screenTrack = options.screenStream.getVideoTracks()[0];
  const screenSettings = screenTrack?.getSettings?.();
  const initialW = screenSettings?.width && screenSettings.width > 0 ? screenSettings.width : 1920;
  const initialH =
    screenSettings?.height && screenSettings.height > 0 ? screenSettings.height : 1080;

  // Prefer camera-clocked VideoFrame TransformStream when Chromium APIs + live camera exist.
  const camTrack = activeCameraStream?.getVideoTracks()[0];
  if (screenTrack && camTrack && supportsTrackProcessorCompositor()) {
    const g = globalThis as unknown as {
      MediaStreamTrackProcessor: ProcessorCtor;
      MediaStreamTrackGenerator: GeneratorCtor;
    };

    const screenProcessor = new g.MediaStreamTrackProcessor({ track: screenTrack });
    const cameraProcessor = new g.MediaStreamTrackProcessor({ track: camTrack });
    const generator = new g.MediaStreamTrackGenerator({ kind: "video" });

    const canvas = new OffscreenCanvas(initialW, initialH);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const screenReader = screenProcessor.readable.getReader();
      let latestScreenFrame: VideoFrame | undefined;
      let readingScreen = false;

      const transformer = new TransformStream<VideoFrame, VideoFrame>({
        async transform(cameraFrame, controller) {
          if (disposed || generator.readyState === "ended") {
            cameraFrame.close();
            latestScreenFrame?.close();
            latestScreenFrame = undefined;
            controller.terminate();
            return;
          }

          if (latestScreenFrame) {
            if (!readingScreen) {
              readingScreen = true;
              void screenReader
                .read()
                .then(({ value }) => {
                  readingScreen = false;
                  latestScreenFrame?.close();
                  if (disposed || generator.readyState === "ended") {
                    value?.close();
                    latestScreenFrame = undefined;
                  } else if (value) {
                    latestScreenFrame = value;
                  }
                })
                .catch(() => {
                  readingScreen = false;
                });
            }
          } else {
            const first = await screenReader.read().catch(() => ({ value: undefined }));
            latestScreenFrame = first.value;
          }

          const frameW = latestScreenFrame?.displayWidth || canvas.width || initialW;
          const frameH = latestScreenFrame?.displayHeight || canvas.height || initialH;
          if (canvas.width !== frameW || canvas.height !== frameH) {
            canvas.width = frameW;
            canvas.height = frameH;
          }

          drawCompositedFrame(
            ctx,
            canvas.width,
            canvas.height,
            latestScreenFrame ?? null,
            {
              width: latestScreenFrame?.displayWidth ?? 0,
              height: latestScreenFrame?.displayHeight ?? 0,
            },
            activeCameraStream ? cameraFrame : null,
            {
              width: cameraFrame.displayWidth,
              height: cameraFrame.displayHeight,
            },
            config
          );

          const outFrame = new VideoFrame(canvas, {
            timestamp: cameraFrame.timestamp,
          });
          cameraFrame.close();
          controller.enqueue(outFrame);
        },
      });

      void cameraProcessor.readable
        .pipeThrough(transformer)
        .pipeTo(generator.writable)
        .catch(() => {
          latestScreenFrame?.close();
          latestScreenFrame = undefined;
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
        },
        dispose() {
          disposed = true;
          latestScreenFrame?.close();
          latestScreenFrame = undefined;
          try {
            generator.stop();
          } catch {
            // Ignore already ended track
          }
          void screenReader.cancel().catch(() => undefined);
        },
      };
    }
  }

  // Fallback & Camera-Off Mode: Web Worker ticked hidden HTMLCanvasElement + captureStream()
  // so frame cadence stays smooth even while the user demos another tab or native desktop app.
  const canvas = document.createElement("canvas");
  canvas.width = initialW;
  canvas.height = initialH;
  const ctx = canvas.getContext("2d");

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
      config
    );
  };

  paintFrame();
  const stopTicker = createWorkerTicker(targetFps, paintFrame);

  const capturedStream = canvas.captureStream(targetFps);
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
      screenVideo.srcObject = null;
      cameraVideo.srcObject = null;
    },
  };
}
