/**
 * @fileoverview Framework-Free Canvas 2D Environment Abstraction
 *
 * Isolates all Canvas 2D surface allocation (`OffscreenCanvas`, `HTMLCanvasElement`,
 * or test/Node canvas polyfills), context retrieval, `ImageData` construction, and
 * image dimension probing so the DistriDash Screenshot Beautifier render pipeline
 * executes identically across DOM interactive stage, Web Workers, and Node test runners.
 *
 * Primary exports:
 * - {@link Ctx2D}, {@link CanvasLike}, {@link ImageLike}: Environment-agnostic Canvas 2D types.
 * - {@link RenderEnvironment}: Factory contract injected across `render.ts`, `background.ts`, `card.ts`, `content.ts`, and `shadow.ts`.
 * - {@link get2d}, {@link defaultEnvironment}, {@link makeImageData}, {@link imageSize}.
 */

/** Unified 2D rendering context across DOM canvases and OffscreenCanvas workers. */
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Unified canvas surface type supported by the render pipeline. */
export type CanvasLike = HTMLCanvasElement | OffscreenCanvas;

/** Unified drawable raster/vector source accepted by `ctx.drawImage`. */
export type ImageLike = CanvasImageSource;

/**
 * Platform abstraction for offscreen canvas and `ImageData` creation.
 * Custom test harnesses or headless environments can supply their own implementation
 * via `RenderOptions.env`.
 */
export interface RenderEnvironment {
  /**
   * Allocates a new canvas surface sized to at least `1x1` physical pixels.
   *
   * @param width - Requested surface width in pixels.
   * @param height - Requested surface height in pixels.
   * @returns Canvas instance exposing `.getContext("2d")`.
   */
  createCanvas(width: number, height: number): CanvasLike;
  /**
   * Optional custom `ImageData` constructor for environments where global `ImageData` is absent.
   *
   * @param data - RGBA byte buffer (`4 * width * height` length).
   * @param width - Buffer width in pixels.
   * @param height - Buffer height in pixels.
   */
  createImageData?(data: Uint8ClampedArray, width: number, height: number): ImageData;
}

/**
 * Extracts a 2D rendering context from `canvas`, forwarding optional attributes such as
 * `{ willReadFrequently: true }` for CPU pixel readback passes.
 *
 * @param canvas - Target DOM or Offscreen canvas surface.
 * @param opts - Standard 2D context creation settings.
 * @returns Non-null 2D rendering context.
 * @throws {Error} When the environment cannot allocate a 2D context.
 */
export function get2d(canvas: CanvasLike, opts?: CanvasRenderingContext2DSettings): Ctx2D {
  const ctx = canvas.getContext("2d", opts) as Ctx2D | null;
  if (!ctx) throw new Error("2D canvas context unavailable");
  return ctx;
}

/**
 * Creates a {@link RenderEnvironment} preferring `OffscreenCanvas` (works in both
 * browsers and Web Workers) and falling back to `document.createElement("canvas")`.
 *
 * @returns Default runtime `RenderEnvironment`.
 * @throws {Error} At `createCanvas` call time when neither `OffscreenCanvas` nor `document` exists.
 */
export function defaultEnvironment(): RenderEnvironment {
  return {
    createCanvas(width, height) {
      // Clamp surface size to >= 1px because 0-sized canvases fail getImageData / drawImage.
      const w = Math.max(1, Math.ceil(width));
      const h = Math.max(1, Math.ceil(height));
      if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
      if (typeof document !== "undefined") {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        return c;
      }
      throw new Error("No canvas implementation available; pass a RenderEnvironment");
    },
  };
}

/**
 * Wraps an existing RGBA byte buffer in an `ImageData` instance using `env.createImageData`
 * when provided, or the standard browser `new ImageData(...)` constructor otherwise.
 *
 * @param env - Active render environment.
 * @param data - Clamped RGBA pixel buffer.
 * @param width - Image width in pixels.
 * @param height - Image height in pixels.
 * @returns `ImageData` instance ready for `ctx.putImageData`.
 */
export function makeImageData(
  env: RenderEnvironment,
  data: Uint8ClampedArray,
  width: number,
  height: number,
): ImageData {
  if (env.createImageData) return env.createImageData(data, width, height);
  return new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height);
}

/**
 * Probes the intrinsic pixel dimensions of any `CanvasImageSource` (`HTMLImageElement`,
 * `HTMLVideoElement`, `SVGImageElement`, `ImageBitmap`, `HTMLCanvasElement`, or `OffscreenCanvas`).
 *
 * Precedence: `naturalWidth/Height` -> `videoWidth/Height` -> `width/height` (or `SVGAnimatedLength.baseVal`).
 *
 * @param img - Drawable image, video, SVG, or canvas source.
 * @returns Natural `{ width, height }` in pixels.
 */
export function imageSize(img: ImageLike): { width: number; height: number } {
  const anyImg = img as unknown as {
    naturalWidth?: number;
    naturalHeight?: number;
    videoWidth?: number;
    videoHeight?: number;
    width: number | { baseVal: { value: number } };
    height: number | { baseVal: { value: number } };
  };
  if (anyImg.naturalWidth) return { width: anyImg.naturalWidth, height: anyImg.naturalHeight! };
  if (anyImg.videoWidth) return { width: anyImg.videoWidth, height: anyImg.videoHeight! };
  const w = typeof anyImg.width === "number" ? anyImg.width : anyImg.width.baseVal.value;
  const h = typeof anyImg.height === "number" ? anyImg.height : anyImg.height.baseVal.value;
  return { width: w, height: h };
}
