/**
 * @module compositor/webgpu/WebGpuCompositor
 *
 * Primary WebGPU WGSL GPU compositor backend implementing:
 * - Two compiled render pipelines (`plain` bypass vs `full` shrink-ring + directional blur + RCAS)
 *   selected per frame via {@link usesLayerFilters} to keep idle/unscaled frames fast
 * - Heckbert 3x3 inverse homography matrix upload (`176`-byte uniform buffer) for
 *   perspective-locked 3D orbit tilt, drop shadow, and L^4 squircle card clipping
 * - Synchronized Canvas 2D overlay pass (`overlayCanvas`) rendering privacy masks, device window
 *   chrome, crisp `1024 px` vector cursors, and auto-shrinking webcam corner bubbles
 */
import { resolveCroppedCardGeometry } from "../cropMath";
import type { FootageQuad } from "../maskHomography";
import { computeProjectedFootageQuad, footagePoint, homographyFromQuad } from "../maskHomography";
import {
  hexToRgba01,
  parseCssStopsForShader,
  usesLayerFilters,
} from "../presets";
import type { FrameCompositeInput, StudioCompositorBackend } from "../types";
import { drawStageOverlaysCanvas2D } from "../webgl/overlayRenderer";
import compositeWgsl from "./shaders/compositeFrame.wgsl?raw";
import maskWgsl from "./shaders/mask.wgsl?raw";

/**
 * Minimal structural syntax check so headless unit tests can verify WGSL shader integrity
 * (balanced braces, declared `@vertex`/`@fragment`/`@compute` entrypoints, and `@group(0)`
 * bindings) without requiring a live WebGPU device.
 *
 * @param source - Raw WGSL shader source code.
 * @returns Validation status, discovered entrypoint names, and any structural errors.
 */
export function validateWgslShaderStructure(source: string): {
  valid: boolean;
  entryPoints: string[];
  errors: string[];
} {
  const errors: string[] = [];
  let braceDepth = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth -= 1;
    if (braceDepth < 0) {
      errors.push("Unmatched closing brace '}'");
      break;
    }
  }
  if (braceDepth !== 0) {
    errors.push(`Unbalanced braces (depth=${braceDepth})`);
  }

  const entryPoints: string[] = [];
  const fnRegex = /@(?:vertex|fragment|compute)[\s\S]*?fn\s+([A-Za-z0-9_]+)/g;
  let match: RegExpExecArray | null;
  while ((match = fnRegex.exec(source)) !== null) {
    entryPoints.push(match[1]!);
  }
  if (entryPoints.length === 0) {
    errors.push("No @vertex/@fragment/@compute entrypoints found");
  }
  if (!source.includes("@group(0)")) {
    errors.push("Expected @group(0) uniform/texture bindings");
  }
  return { valid: errors.length === 0, entryPoints, errors };
}

/** Raw WGSL source for the primary stage compositor pass (`vs_main`, `fs_main_plain`, `fs_main_full`). */
export const COMPOSITE_SHADER_SOURCE = compositeWgsl;
/** Raw WGSL source for GPU privacy mask & spotlight evaluation (`fs_mask`). */
export const MASK_SHADER_SOURCE = maskWgsl;

/**
 * Probes whether WebGPU rendering is both exposed on `navigator.gpu` and backed by an active
 * graphics adapter (returns `false` in headless/VM environments lacking GPU adapter support).
 */
export async function supportsWebGpuRendering(): Promise<boolean> {
  if (typeof navigator === "undefined" || !("gpu" in navigator)) return false;
  try {
    const gpu = (navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu;
    const adapter = await gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

// Numeric WebGPU bitflag constants declared locally so module evaluation works cleanly in
// SSR or Node test environments where global `GPUShaderStage` / `GPUBufferUsage` namespaces
// may not be defined.
const GPU_SHADER_STAGE_FRAGMENT = 0x2;
const GPU_BUFFER_USAGE_COPY_DST = 0x0008;
const GPU_BUFFER_USAGE_UNIFORM = 0x0040;
const GPU_TEXTURE_USAGE_COPY_DST = 0x02;
const GPU_TEXTURE_USAGE_TEXTURE_BINDING = 0x04;
const GPU_TEXTURE_USAGE_RENDER_ATTACHMENT = 0x10;

/** Owned WebGPU device, pipelines, `176`-byte uniform buffer, and reusable source texture handles. */
interface GpuHandles {
  device: GPUDevice;
  context: GPUCanvasContext;
  format: GPUTextureFormat;
  plainPipeline: GPURenderPipeline;
  fullPipeline: GPURenderPipeline;
  maskPipeline: GPURenderPipeline;
  uniformBuffer: GPUBuffer;
  sampler: GPUSampler;
  sourceTexture: GPUTexture;
  sourceWidth: number;
  sourceHeight: number;
  plainBindGroup: GPUBindGroup | null;
  fullBindGroup: GPUBindGroup | null;
  lastScreenToken: number | string | undefined;
  hasUploadedFrame: boolean;
}

/**
 * Hardware-accelerated WebGPU implementation of {@link StudioCompositorBackend}.
 * Renders the gradient/solid backdrop, drop shadow, squircle-clipped 3D-tilted screen card,
 * and optional anti-shimmer/blur/sharpen shaders on `gpuCanvas`, then composites masks,
 * window chrome, cursor, and webcam overlays onto the paired `overlayCanvas`.
 */
export class WebGpuCompositor implements StudioCompositorBackend {
  readonly kind = "webgpu" as const;
  private handles: GpuHandles | null = null;
  private overlayCanvas: HTMLCanvasElement;
  private disposed = false;
  private width = 1280;
  private height = 720;

  private constructor(
    private readonly gpuCanvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    handles: GpuHandles,
    private readonly onContextLost?: () => void
  ) {
    this.overlayCanvas = overlayCanvas;
    this.handles = handles;
    this.resize(gpuCanvas.width || 1280, gpuCanvas.height || 720);
    void handles.device.lost.then((info) => {
      if (this.disposed || info.reason === "destroyed") return;
      this.handles = null;
      this.onContextLost?.();
    });
  }

  /**
   * Requests a high-performance WebGPU adapter/device and compiles both the `plain` and `full`
   * compositor pipelines plus the `mask` shader pipeline.
   */
  static async create(
    gpuCanvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    onContextLost?: () => void
  ): Promise<WebGpuCompositor | null> {
    if (typeof navigator === "undefined" || !("gpu" in navigator)) return null;
    let device: GPUDevice | null = null;
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
      if (!adapter) return null;
      device = await adapter.requestDevice();
      const context = gpuCanvas.getContext("webgpu") as unknown as GPUCanvasContext | null;
      if (!context) {
        device.destroy();
        return null;
      }

      const format = navigator.gpu.getPreferredCanvasFormat();
      context.configure({ device, format, alphaMode: "premultiplied" });

      const compModule = device.createShaderModule({ code: compositeWgsl });
      const maskModule = device.createShaderModule({ code: maskWgsl });

      // Both plain and full shaders share the exact same @group(0) uniform/texture/sampler layout
      // so pipeline switching per frame requires zero bind-group-layout reallocation.
      const bindGroupLayout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPU_SHADER_STAGE_FRAGMENT, buffer: { type: "uniform" } },
          { binding: 1, visibility: GPU_SHADER_STAGE_FRAGMENT, texture: { sampleType: "float" } },
          { binding: 2, visibility: GPU_SHADER_STAGE_FRAGMENT, sampler: { type: "filtering" } },
        ],
      });
      const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });

      const makePipe = (module: GPUShaderModule, fsEntry: string) =>
        device!.createRenderPipeline({
          layout: pipelineLayout,
          vertex: { module, entryPoint: "vs_main" },
          fragment: { module, entryPoint: fsEntry, targets: [{ format }] },
          primitive: { topology: "triangle-list" },
        });

      const plainPipeline = makePipe(compModule, "fs_main_plain");
      const fullPipeline = makePipe(compModule, "fs_main_full");
      const maskPipeline = makePipe(maskModule, "fs_mask");

      // 44 float32 slots = 176 bytes aligned to 16-byte WGSL uniform struct boundaries.
      const uniformBuffer = device.createBuffer({
        size: 176,
        usage: GPU_BUFFER_USAGE_UNIFORM | GPU_BUFFER_USAGE_COPY_DST,
      });

      const sampler = device.createSampler({
        magFilter: "linear",
        minFilter: "linear",
      });

      // Seed a minimal 2x2 dummy texture until the first real video/image source arrives.
      const sourceTexture = device.createTexture({
        size: [2, 2, 1],
        format: "rgba8unorm",
        usage:
          GPU_TEXTURE_USAGE_TEXTURE_BINDING |
          GPU_TEXTURE_USAGE_COPY_DST |
          GPU_TEXTURE_USAGE_RENDER_ATTACHMENT,
      });

      return new WebGpuCompositor(
        gpuCanvas,
        overlayCanvas,
        {
          device,
          context,
          format,
          plainPipeline,
          fullPipeline,
          maskPipeline,
          uniformBuffer,
          sampler,
          sourceTexture,
          sourceWidth: 2,
          sourceHeight: 2,
          plainBindGroup: null,
          fullBindGroup: null,
          lastScreenToken: undefined,
          hasUploadedFrame: false,
        },
        onContextLost
      );
    } catch {
      try {
        device?.destroy();
      } catch {
        // Ignore cleanup failure
      }
      return null;
    }
  }

  /**
   * Resizes both the WebGPU swapchain canvas and the paired 2D overlay canvas, clamping each
   * axis to at least `2 px` and rejecting non-finite dimensions.
   */
  resize(width: number, height: number): void {
    const safeW = Number.isFinite(width) ? width : this.width;
    const safeH = Number.isFinite(height) ? height : this.height;
    this.width = Math.max(2, Math.floor(safeW));
    this.height = Math.max(2, Math.floor(safeH));
    this.gpuCanvas.width = this.width;
    this.gpuCanvas.height = this.height;
    this.overlayCanvas.width = this.width;
    this.overlayCanvas.height = this.height;
  }

  /** Reallocates `sourceTexture` and invalidates cached bind groups only when dimensions change. */
  private ensureSourceTexture(w: number, h: number): void {
    if (!this.handles) return;
    if (this.handles.sourceWidth === w && this.handles.sourceHeight === h) return;
    this.handles.sourceTexture.destroy();
    this.handles.sourceTexture = this.handles.device.createTexture({
      size: [w, h, 1],
      format: "rgba8unorm",
      usage:
        GPU_TEXTURE_USAGE_TEXTURE_BINDING |
        GPU_TEXTURE_USAGE_COPY_DST |
        GPU_TEXTURE_USAGE_RENDER_ATTACHMENT,
    });
    this.handles.sourceWidth = w;
    this.handles.sourceHeight = h;
    this.handles.plainBindGroup = null;
    this.handles.fullBindGroup = null;
    this.handles.lastScreenToken = undefined;
  }

  /**
   * Composites a single scene frame onto `gpuCanvas` via WebGPU and synchronizes privacy
   * masks, device chrome, cursor, and webcam overlays onto `overlayCanvas`.
   */
  renderFrame(input: FrameCompositeInput): void {
    const h = this.handles;
    if (!h) return;

    let srcW = Math.max(2, Math.floor(input.screenWidth || 1920));
    let srcH = Math.max(2, Math.floor(input.screenHeight || 1080));

    if (input.screenSource) {
      const s = input.screenSource as {
        readyState?: number;
        videoWidth?: number;
        videoHeight?: number;
        naturalWidth?: number;
        naturalHeight?: number;
        codedWidth?: number;
        codedHeight?: number;
        width?: number;
        height?: number;
      };
      const intrinsicW = s.videoWidth || s.naturalWidth || s.codedWidth || (typeof s.width === "number" ? s.width : 0) || 0;
      const intrinsicH = s.videoHeight || s.naturalHeight || s.codedHeight || (typeof s.height === "number" ? s.height : 0) || 0;
      const ready = typeof s.readyState !== "number" || s.readyState >= 2;
      if (ready && intrinsicW >= 2 && intrinsicH >= 2) {
        srcW = intrinsicW;
        srcH = intrinsicH;
        this.ensureSourceTexture(srcW, srcH);
        const tokenChanged =
          input.screenFrameToken === undefined || input.screenFrameToken !== h.lastScreenToken;
        if (tokenChanged) {
          try {
            h.device.queue.copyExternalImageToTexture(
              { source: input.screenSource as GPUCopyExternalImageSource },
              { texture: h.sourceTexture },
              { width: srcW, height: srcH }
            );
            h.lastScreenToken = input.screenFrameToken;
            h.hasUploadedFrame = true;
          } catch {
            // Video elements can temporarily throw during seek or before first decoded frame.
          }
        }
      }
    } else {
      h.lastScreenToken = undefined;
      h.hasUploadedFrame = false;
    }

    // Fit cropped footage rectangle inside stage padding and combine crop + camera zoom bounds.
    const {
      cardRect: { x: cardX, y: cardY, width: cardW, height: cardH },
      uvCrop: { u0, v0, u1, v1 },
    } = resolveCroppedCardGeometry({
      srcWidth: srcW,
      srcHeight: srcH,
      dstWidth: this.width,
      dstHeight: this.height,
      padding: input.appearance.padding,
      zoomBounds: input.zoomBounds,
      cropRect: input.appearance.cropRect,
    });

    const quad: FootageQuad = computeProjectedFootageQuad({
      cardRect: { x: cardX, y: cardY, width: cardW, height: cardH },
      tiltXDeg: input.appearance.tilt3dDeg.x,
      tiltYDeg: input.appearance.tilt3dDeg.y,
    });

    // Build Heckbert unit-square -> stage-UV homography and invert it so the fragment shader
    // can map any output stage pixel directly back into local card [0, 1] coordinates.
    const m = homographyFromQuad(quad);
    const inv = invertMat3RowMajor(m);

    const cropPxW = srcW * Math.max(1e-4, u1 - u0);
    const cropPxH = srcH * Math.max(1e-4, v1 - v0);
    const targetPxW = cardW * this.width;
    const targetPxH = cardH * this.height;

    // Gate between the lightweight plain pipeline and the multi-tap full shader per frame.
    const useFull = usesLayerFilters({
      frameWidth: srcW,
      frameHeight: srcH,
      cropX: u0 * srcW,
      cropY: v0 * srcH,
      cropWidth: cropPxW,
      cropHeight: cropPxH,
      targetWidth: targetPxW,
      targetHeight: targetPxH,
      motionBlurAmount: input.appearance.motionBlurAmount,
      motionVectorMag: Math.hypot(input.panVector?.x ?? 0, input.panVector?.y ?? 0),
      zoomVelocity: Math.abs(input.zoomVelocity ?? 0),
      preserveSourceAlpha: input.appearance.backgroundType === "transparent",
      enhanceUpscaleMix: input.highResSettle ? 1 : 0,
      enhanceDetailEnabled: input.highResSettle,
    });

    const [hex0, hex1] = parseCssStopsForShader(input.appearance.backgroundValue);
    const c0 = hexToRgba01(hex0);
    const c1 = hexToRgba01(hex1);
    const bgMode =
      input.appearance.backgroundType === "transparent" ||
      input.appearance.backgroundType === "image"
        ? 2
        : input.appearance.backgroundType === "solid"
          ? 0
          : 1;

    // Pack 176-byte StageUniforms buffer; trailing 0s in invH rows satisfy WGSL vec4<f32> alignment.
    const f32 = new Float32Array(44);
    f32[0] = this.width;
    f32[1] = this.height;
    f32[2] = srcW;
    f32[3] = srcH;
    f32[4] = cardX + cardW * 0.5;
    f32[5] = cardY + cardH * 0.5;
    f32[6] = cardW * this.width * 0.5;
    f32[7] = cardH * this.height * 0.5;
    f32[8] = u0;
    f32[9] = v0;
    f32[10] = u1;
    f32[11] = v1;
    f32[12] = input.appearance.cornerRadius;
    f32[13] = input.appearance.squirclePower;
    f32[14] = input.appearance.shadowIntensity;
    f32[15] = input.appearance.liquidGlassRim ? 1 : 0;
    f32[16] = input.appearance.motionBlurAmount;
    f32[17] = input.panVector?.x ?? 0;
    f32[18] = input.panVector?.y ?? 0;
    f32[19] = input.zoomVelocity ?? 0;
    f32[20] = input.zoomCenter.x;
    f32[21] = input.zoomCenter.y;
    f32[22] = input.highResSettle ? 0.65 : 0;
    f32[23] = 0; // mirrorX
    f32[24] = c0[0];
    f32[25] = c0[1];
    f32[26] = c0[2];
    f32[27] = bgMode;
    f32[28] = c1[0];
    f32[29] = c1[1];
    f32[30] = c1[2];
    f32[31] = useFull ? 1 : 0;
    // invH row0..row2 (`invH0.w` carries hasUploadedFrame flag so idle empty screens show slate card bg)
    f32[32] = inv[0]!;
    f32[33] = inv[1]!;
    f32[34] = inv[2]!;
    f32[35] = h.hasUploadedFrame ? 1 : 0;
    f32[36] = inv[3]!;
    f32[37] = inv[4]!;
    f32[38] = inv[5]!;
    f32[39] = 0;
    f32[40] = inv[6]!;
    f32[41] = inv[7]!;
    f32[42] = inv[8]!;
    f32[43] = 0;

    h.device.queue.writeBuffer(h.uniformBuffer, 0, f32);

    const pipeline = useFull ? h.fullPipeline : h.plainPipeline;
    let bindGroup = useFull ? h.fullBindGroup : h.plainBindGroup;
    if (!bindGroup) {
      bindGroup = h.device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: h.uniformBuffer } },
          { binding: 1, resource: h.sourceTexture.createView() },
          { binding: 2, resource: h.sampler },
        ],
      });
      if (useFull) h.fullBindGroup = bindGroup;
      else h.plainBindGroup = bindGroup;
    }

    const view = h.context.getCurrentTexture().createView();
    const encoder = h.device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(3);
    pass.end();
    h.device.queue.submit([encoder.finish()]);

    // Render synchronized masks, device chrome, cursor, & webcam auto-shrink overlay pass
    const overlayCtx = this.overlayCanvas.getContext("2d");
    if (overlayCtx) {
      overlayCtx.clearRect(0, 0, this.width, this.height);
      drawStageOverlaysCanvas2D({
        ctx: overlayCtx,
        width: this.width,
        height: this.height,
        cardQuad: quad,
        screenRect: { x: cardX * this.width, y: cardY * this.height, width: cardW * this.width, height: cardH * this.height },
        zoomCrop: { u0, v0, u1, v1 },
        screenSource: input.screenSource,
        appearance: input.appearance,
        masks: input.masks,
        timeMs: input.timeMs,
        cursor: input.cursor,
        webcam: input.webcam ?? null,
        mapFootagePoint: (uCoord, vCoord) => footagePoint(quad, uCoord, vCoord),
      });
    }
  }

  /** Releases owned GPU textures, buffers, and device context. */
  dispose(): void {
    this.disposed = true;
    if (!this.handles) return;
    this.handles.sourceTexture.destroy();
    this.handles.uniformBuffer.destroy();
    this.handles.device.destroy();
    this.handles = null;
  }
}

/** Analytical 3x3 cofactor/adjugate inverse with an identity fallback for degenerate quads. */
function invertMat3RowMajor(m: readonly number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const r00 = e * i - f * h;
  const r01 = c * h - b * i;
  const r02 = b * f - c * e;
  const r10 = f * g - d * i;
  const r11 = a * i - c * g;
  const r12 = c * d - a * f;
  const r20 = d * h - e * g;
  const r21 = b * g - a * h;
  const r22 = a * e - b * d;
  const det = a * r00 + b * r10 + c * r20;
  if (Math.abs(det) < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const invDet = 1 / det;
  return [
    r00 * invDet,
    r01 * invDet,
    r02 * invDet,
    r10 * invDet,
    r11 * invDet,
    r12 * invDet,
    r20 * invDet,
    r21 * invDet,
    r22 * invDet,
  ];
}
