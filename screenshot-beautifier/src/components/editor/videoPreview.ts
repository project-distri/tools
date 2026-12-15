/**
 * @file Imperative HTML5 Video Frame-Capture Controller (`videoPreview.ts`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Manages an off-DOM `<video>` element and backing offscreen `<canvas>` to supply
 *   real-time decoded video frames for screen recordings (`MP4`, `MOV`, `WebM`) on the
 *   Canvas 2D Stage without polling or mutating scene state.
 *
 * Architectural Pipeline Position:
 *   Instantiated and owned by `StageShell` via ref. Produces `PreviewVideoFrame` descriptors
 *   consumed by `withVideoFrame` (`engine/assets/types`) and rendered through `renderScene`
 *   during `requestAnimationFrame` loops and timeline scrubbing.
 *
 * Browser Compatibility & Memory Invariants:
 *   - QuickTime `.mov` blobs (`video/quicktime`) are re-wrapped with `type: "video/mp4"`
 *     because Chromium-based decoders frequently reject `video/quicktime` object URLs
 *     despite supporting identical H.264/HEVC streams inside `video/mp4`.
 *   - Preview canvas dimensions cap at `MAX_PREVIEW_SIDE = 1920` to keep `drawImage` +
 *     3D perspective projection fast at 60fps.
 *   - `play()` gracefully retries with `muted = true` if browser autoplay policies reject
 *     unmuted playback, ensuring visual preview never stalls silently.
 *   - `detach()` pauses playback, strips `src`, calls `load()`, and revokes the object URL
 *     to guarantee prompt release of decoded video buffers.
 *   - Monotonic `seq` advances only when a new video timestamp is rasterized, preserving
 *     `RenderCache` key stability while paused.
 *
 * Primary Exports:
 *   - `PreviewVideoFrame`: `AssetImage` extended with a monotonic cache `key`.
 *   - `VideoPreviewController`: Lifecycle and frame-capture controller class.
 */
import type { AssetImage } from "../../engine/assets/types";

/** Maximum preview canvas width/height in pixels for smooth real-time Stage compositing. */
const MAX_PREVIEW_SIDE = 1920;

/** Decoded video frame surface paired with a monotonic cache key for `RenderCache`. */
export interface PreviewVideoFrame extends AssetImage {
  /** Cache-busting key (`v0`, `v1`, ...) incremented each time a new video timestamp is drawn. */
  key: string;
}

/**
 * Manages a hidden HTML5 `<video>` element and offscreen raster canvas for Stage playback
 * and scrubbing of imported screen recordings.
 */
export class VideoPreviewController {
  private el: HTMLVideoElement | null = null;
  private url: string | null = null;
  private assetId: string | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private drawnAt = -1;
  private seq = 0;
  private dirty = true;
  private wantPlaying = false;
  private failedState = false;

  /**
   * @param onFrame - Callback fired when `loadeddata`, `seeked`, or decoder `error` occurs
   *   so the host React view can trigger a fresh Stage render.
   */
  constructor(private readonly onFrame: () => void) {}

  /** ID of the currently attached video asset, or `null` when detached. */
  get currentAssetId(): string | null {
    return this.assetId;
  }

  /** Current playback head position in seconds (`0` when detached). */
  get time(): number {
    return this.el?.currentTime ?? 0;
  }

  /** Whether the underlying `<video>` element is currently paused or detached. */
  get paused(): boolean {
    return this.el?.paused ?? true;
  }

  /** Whether the underlying `<video>` element has reached end-of-stream. */
  get ended(): boolean {
    return Boolean(this.el?.ended);
  }

  /**
   * Attaches a video `Blob` to a fresh off-DOM `<video>` element and allocates the scaled
   * preview `<canvas>`. No-ops if `assetId` is already attached.
   *
   * @param assetId - Unique studio asset identifier.
   * @param blob - Raw video file blob.
   * @param width - Intrinsic source video width in pixels.
   * @param height - Intrinsic source video height in pixels.
   */
  attach(assetId: string, blob: Blob, width: number, height: number): void {
    if (this.assetId === assetId && this.el) return;
    this.detach();
    const el = document.createElement("video");
    el.muted = true;
    el.playsInline = true;
    el.preload = "auto";
    el.crossOrigin = "anonymous";
    // Re-tag QuickTime blobs as video/mp4 so Chromium/WebKit object-URL decoders accept .mov files
    const typed = blob.type === "video/quicktime" ? new Blob([blob], { type: "video/mp4" }) : blob;
    this.url = URL.createObjectURL(typed);
    el.src = this.url;
    const redraw = () => {
      this.dirty = true;
      this.onFrame();
    };
    el.addEventListener("loadeddata", redraw);
    el.addEventListener("seeked", redraw);
    el.addEventListener("error", () => {
      if (this.el !== el) return;
      this.failedState = true;
      this.onFrame();
    });

    this.el = el;
    this.assetId = assetId;
    const k = Math.min(1, MAX_PREVIEW_SIDE / Math.max(1, width, height));
    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.max(1, Math.round(width * k));
    this.canvas.height = Math.max(1, Math.round(height * k));
    this.drawnAt = -1;
    this.dirty = true;
    this.failedState = false;
  }

  /**
   * Tears down the active `<video>` element, releases hardware decoder buffers, and
   * revokes the allocated `blob:` URL.
   */
  detach(): void {
    if (this.el) {
      this.el.pause();
      this.el.removeAttribute("src");
      this.el.load();
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.el = null;
    this.url = null;
    this.assetId = null;
    this.canvas = null;
    this.wantPlaying = false;
  }

  /**
   * Returns the latest decoded frame on the preview canvas, rasterizing a new frame only
   * when `dirty` or `el.currentTime` has changed since the last draw.
   *
   * @returns `PreviewVideoFrame` ready for `renderScene`, or `null` before first frame or on decode failure.
   */
  frame(): PreviewVideoFrame | null {
    const el = this.el;
    const c = this.canvas;
    if (!el || !c || this.failedState) return null;
    const last = { image: c, width: c.width, height: c.height, key: `v${this.seq}` };
    // Avoid drawing blank frames before HAVE_CURRENT_DATA (readyState === 2); reuse last drawn frame if available
    if (el.readyState < 2) return this.drawnAt >= 0 ? last : null;
    if (this.dirty || el.currentTime !== this.drawnAt) {
      const g = c.getContext("2d");
      if (!g) return null;
      g.drawImage(el, 0, 0, c.width, c.height);
      this.drawnAt = el.currentTime;
      this.dirty = false;
      this.seq++;
    }
    return { image: c, width: c.width, height: c.height, key: `v${this.seq}` };
  }

  /**
   * Starts playback at `atSec` with the requested mute state, automatically falling back
   * to muted playback if browser autoplay rules block unmuted audio.
   */
  play(atSec: number, muted: boolean): void {
    const el = this.el;
    if (!el) return;
    this.wantPlaying = true;
    if (Math.abs(el.currentTime - atSec) > 0.05) el.currentTime = atSec;
    el.muted = muted;
    void el.play().catch(() => {
      if (!this.wantPlaying || !this.el) return;
      el.muted = true;
      void el.play().catch(() => undefined);
    });
  }

  /** Updates the mute state on the underlying `<video>` element. */
  setMuted(muted: boolean): void {
    if (this.el) this.el.muted = muted;
  }

  /** Pauses playback and clears any pending unmuted autoplay intent. */
  pause(): void {
    this.wantPlaying = false;
    this.el?.pause();
  }

  /** Pauses playback and seeks to `atSec` (source media time in seconds). */
  seek(atSec: number): void {
    const el = this.el;
    if (!el) return;
    this.pause();
    if (Math.abs(el.currentTime - atSec) > 1e-3) el.currentTime = atSec;
  }
}
