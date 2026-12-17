/**
 * @module capture/stillCapture
 *
 * High-resolution single-frame PNG capture from an acquired display `MediaStream` (via native
 * `ImageCapture.grabFrame()` when available with `<video>` canvas fallback), PNG download trigger,
 * Clipboard copy helper, and 1-click Screenshot Beautifier handoff.
 */

export interface StillGrabResult {
  blob: Blob;
  width: number;
  height: number;
  filename: string;
}

interface ImageCaptureLike {
  grabFrame(): Promise<ImageBitmap>;
}

/** Captures a full-resolution PNG frame from the display video track (`ImageCapture` or `<video>` fallback). */
export async function captureStillPngFromStream(
  stream: MediaStream,
  filenamePrefix = "distridash-screenshot"
): Promise<StillGrabResult> {
  const track = stream.getVideoTracks()[0];
  if (!track) {
    throw new Error("No video track available to capture a screenshot.");
  }

  let width = 1920;
  let height = 1080;
  let canvas: HTMLCanvasElement;

  const ImageCaptureCtor = (globalThis as unknown as {
    ImageCapture?: new (track: MediaStreamTrack) => ImageCaptureLike;
  }).ImageCapture;

  if (typeof ImageCaptureCtor === "function") {
    try {
      const imageCapture = new ImageCaptureCtor(track);
      const bitmap = await imageCapture.grabFrame();
      width = bitmap.width || width;
      height = bitmap.height || height;
      canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        bitmap.close();
        throw new Error("Canvas 2D context unavailable.");
      }
      ctx.drawImage(bitmap, 0, 0, width, height);
      bitmap.close();
      const blob = await canvasToPngBlob(canvas);
      return {
        blob,
        width,
        height,
        filename: buildScreenshotFilename(filenamePrefix),
      };
    } catch {
      // Fall back to hidden <video> rasterization below
    }
  }

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([track]);

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("Timed out reading video frame")), 4000);
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("Failed decoding video track for screenshot"));
      };
      void video.play().catch(() => undefined);
    });

    // Give Chromium one frame paint to avoid blank first frame on some GPUs, bounded by a timeout
    // so stopped/stalled tracks cannot hang still capture indefinitely.
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(fallbackTimer);
        resolve();
      };
      const fallbackTimer = window.setTimeout(done, 250);
      const rvfc = (video as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => void;
      }).requestVideoFrameCallback;
      if (typeof rvfc === "function") {
        rvfc.call(video, done);
      } else {
        window.setTimeout(done, 60);
      }
    });

    width = video.videoWidth || track.getSettings?.().width || 1920;
    height = video.videoHeight || track.getSettings?.().height || 1080;
    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    ctx.drawImage(video, 0, 0, width, height);

    const blob = await canvasToPngBlob(canvas);
    return {
      blob,
      width,
      height,
      filename: buildScreenshotFilename(filenamePrefix),
    };
  } finally {
    video.onloadeddata = null;
    video.onerror = null;
    video.pause();
    video.srcObject = null;
    video.removeAttribute("src");
  }
}

function buildScreenshotFilename(prefix: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `${prefix}-${stamp}.png`;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Failed encoding screenshot PNG."));
    }, "image/png");
  });
}

/** Triggers an immediate browser file download for a generated `Blob` and cleans up its object URL. */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Copies a PNG screenshot `Blob` to the system clipboard when `ClipboardItem` is supported. */
export async function copyPngBlobToClipboard(blob: Blob): Promise<boolean> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === "undefined"
  ) {
    return false;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    return false;
  }
}

/** Resolves the sibling Screenshot Beautifier route for both `/tools/` subpath and standalone builds. */
export function resolveScreenshotBeautifierUrl(): string {
  if (typeof window === "undefined") return "/tools/screenshot-beautifier/";
  if (window.location.pathname.includes("/tools/screen-recorder-studio")) {
    return "/tools/screenshot-beautifier/";
  }
  return "../screenshot-beautifier/";
}
