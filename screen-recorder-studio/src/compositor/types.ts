/**
 * @module compositor/types
 *
 * Shared compositor interface and per-frame scene descriptor used interchangeably across
 * the WebGPU WGSL compositor backend, the WebGL2 / Canvas2D fallback compositor, and Step 9's
 * offline frame export pipeline.
 */
import type { SegmentBounds } from "../physics/cameraMath";
import type { SmoothedCursorFrame } from "../physics/cursorPipeline";
import type { CanvasAppearance, MaskRegion } from "../schema/project";

/** Active rendering backend reported by preview and export compositors. */
export type CompositorBackendKind = "webgpu" | "webgl2" | "canvas2d";

/** Per-frame webcam overlay source texture metadata and zoom activity factor. */
export interface CompositorWebcamInput {
  source: CanvasImageSource | null;
  width: number;
  height: number;
  zoomActivity: number; // [0..1] drives smooth auto-shrink when zoomed in
  mirrored: boolean;
}

/** Unified frame composite state consumed identically by WebGPU, WebGL2/Canvas2D, and export workers. */
export interface FrameCompositeInput {
  timeMs: number;
  outputWidth: number;
  outputHeight: number;
  screenSource: CanvasImageSource | null;
  /** Optional cache token identifying the active decoded video frame; unchanged tokens skip re-upload. */
  screenFrameToken?: number | string;
  screenWidth: number;
  screenHeight: number;
  zoomBounds: SegmentBounds;
  zoomAmount: number;
  zoomCenter: { x: number; y: number };
  zoomVelocity?: number;
  panVector?: { x: number; y: number };
  appearance: CanvasAppearance;
  masks: readonly MaskRegion[];
  cursor: SmoothedCursorFrame | null;
  webcam?: CompositorWebcamInput | null;
  /** True on paused edits and 150 ms settle passes (enables Retina Lanczos/RCAS sharpening). */
  highResSettle: boolean;
}

/** Common backend contract implemented by `WebGpuCompositor` and `WebglFallbackCompositor`. */
export interface StudioCompositorBackend {
  readonly kind: CompositorBackendKind;
  resize(width: number, height: number): void;
  renderFrame(input: FrameCompositeInput): void;
  dispose(): void;
}
