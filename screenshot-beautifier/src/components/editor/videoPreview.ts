/**
 * Hidden HTML5 `<video>` Element Controller for Smooth Real-Time Recording Playback
 * Ported closely from ShotCandy (MIT License, Copyright 2026 Bilal Tahir).
 */
import type { AssetImage } from "../../engine/assets/types";

const MAX_PREVIEW_SIDE = 1920;

export interface PreviewVideoFrame extends AssetImage {
  key: string;
}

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

  constructor(private readonly onFrame: () => void) {}

  get currentAssetId(): string | null {
    return this.assetId;
  }

  get time(): number {
    return this.el?.currentTime ?? 0;
  }

  get paused(): boolean {
    return this.el?.paused ?? true;
  }

  get ended(): boolean {
    return Boolean(this.el?.ended);
  }

  attach(assetId: string, blob: Blob, width: number, height: number): void {
    if (this.assetId === assetId && this.el) return;
    this.detach();
    const el = document.createElement("video");
    el.muted = true;
    el.playsInline = true;
    el.preload = "auto";
    el.crossOrigin = "anonymous";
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

  frame(): PreviewVideoFrame | null {
    const el = this.el;
    const c = this.canvas;
    if (!el || !c || this.failedState) return null;
    const last = { image: c, width: c.width, height: c.height, key: `v${this.seq}` };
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

  setMuted(muted: boolean): void {
    if (this.el) this.el.muted = muted;
  }

  pause(): void {
    this.wantPlaying = false;
    this.el?.pause();
  }

  seek(atSec: number): void {
    const el = this.el;
    if (!el) return;
    this.pause();
    if (Math.abs(el.currentTime - atSec) > 1e-3) el.currentTime = atSec;
  }
}
