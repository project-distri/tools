/**
 * @module compositor/webgpu/WebGpuCompositor
 *
 * Dual-tier WebGPU WGSL GPU compositor backend implementing:
 * - Two compiled render pipelines (`plain` bypass vs `full` shrink-ring + directional blur + RCAS)
 *   selected per frame using `usesLayerFilters(...)`
 * - Heckbert 3x3 inverse homography matrix upload for perspective-locked 3D orbit tilt & zoom
 * - Privacy mask quad compositing overlay + crisp vector `1024 px` cursor overlay pass
 */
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

/** Minimal structural syntax check so headless unit tests can verify WGSL shader integrity. */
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

export const COMPOSITE_SHADER_SOURCE = compositeWgsl;
export const MASK_SHADER_SOURCE = maskWgsl;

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

const GPU_SHADER_STAGE_FRAGMENT = 0x2;
const GPU_BUFFER_USAGE_COPY_DST = 0x0008;
const GPU_BUFFER_USAGE_UNIFORM = 0x0040;
const GPU_TEXTURE_USAGE_COPY_DST = 0x02;
const GPU_TEXTURE_USAGE_TEXTURE_BINDING = 0x04;
const GPU_TEXTURE_USAGE_RENDER_ATTACHMENT = 0x10;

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
}

export class WebGpuCompositor implements StudioCompositorBackend {
  readonly kind = "webgpu" as const;
  private handles: GpuHandles | null = null;
  private overlayCanvas: HTMLCanvasElement;
  private width = 1280;
  private height = 720;

  private constructor(
    private readonly gpuCanvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    handles: GpuHandles
  ) {
    this.overlayCanvas = overlayCanvas;
    this.handles = handles;
    this.resize(gpuCanvas.width || 1280, gpuCanvas.height || 720);
  }

  static async create(
    gpuCanvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement
  ): Promise<WebGpuCompositor | null> {
    if (typeof navigator === "undefined" || !("gpu" in navigator)) return null;
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
      if (!adapter) return null;
      const device = await adapter.requestDevice();
      const context = gpuCanvas.getContext("webgpu") as unknown as GPUCanvasContext | null;
      if (!context) return null;

      const format = navigator.gpu.getPreferredCanvasFormat();
      context.configure({ device, format, alphaMode: "premultiplied" });

      const compModule = device.createShaderModule({ code: compositeWgsl });
      const maskModule = device.createShaderModule({ code: maskWgsl });

      const bindGroupLayout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPU_SHADER_STAGE_FRAGMENT, buffer: { type: "uniform" } },
          { binding: 1, visibility: GPU_SHADER_STAGE_FRAGMENT, texture: { sampleType: "float" } },
          { binding: 2, visibility: GPU_SHADER_STAGE_FRAGMENT, sampler: { type: "filtering" } },
        ],
      });
      const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });

      const makePipe = (module: GPUShaderModule, fsEntry: string) =>
        device.createRenderPipeline({
          layout: pipelineLayout,
          vertex: { module, entryPoint: "vs_main" },
          fragment: { module, entryPoint: fsEntry, targets: [{ format }] },
          primitive: { topology: "triangle-list" },
        });

      const plainPipeline = makePipe(compModule, "fs_main_plain");
      const fullPipeline = makePipe(compModule, "fs_main_full");
      const maskPipeline = makePipe(maskModule, "fs_mask");

      const uniformBuffer = device.createBuffer({
        size: 176,
        usage: GPU_BUFFER_USAGE_UNIFORM | GPU_BUFFER_USAGE_COPY_DST,
      });

      const sampler = device.createSampler({
        magFilter: "linear",
        minFilter: "linear",
      });

      const sourceTexture = device.createTexture({
        size: [2, 2, 1],
        format: "rgba8unorm",
        usage:
          GPU_TEXTURE_USAGE_TEXTURE_BINDING |
          GPU_TEXTURE_USAGE_COPY_DST |
          GPU_TEXTURE_USAGE_RENDER_ATTACHMENT,
      });

      return new WebGpuCompositor(gpuCanvas, overlayCanvas, {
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
      });
    } catch {
      return null;
    }
  }

  resize(width: number, height: number): void {
    this.width = Math.max(2, Math.floor(width));
    this.height = Math.max(2, Math.floor(height));
    this.gpuCanvas.width = this.width;
    this.gpuCanvas.height = this.height;
    this.overlayCanvas.width = this.width;
    this.overlayCanvas.height = this.height;
  }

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
  }

  renderFrame(input: FrameCompositeInput): void {
    const h = this.handles;
    if (!h) return;

    const srcW = Math.max(2, Math.floor(input.screenWidth || 1920));
    const srcH = Math.max(2, Math.floor(input.screenHeight || 1080));

    if (input.screenSource) {
      this.ensureSourceTexture(srcW, srcH);
      try {
        h.device.queue.copyExternalImageToTexture(
          { source: input.screenSource as GPUCopyExternalImageSource },
          { texture: h.sourceTexture },
          { width: srcW, height: srcH }
        );
      } catch {
        // Ignore frame not ready yet during seek
      }
    }

    const pad = input.appearance.padding;
    const availW = 1 - pad * 2;
    const availH = 1 - pad * 2;
    const srcAspect = srcW / srcH;
    const dstAspect = this.width / this.height;
    let cardW = availW;
    let cardH = availH;
    if (srcAspect > dstAspect) {
      cardH = cardW * (dstAspect / srcAspect);
    } else {
      cardW = cardH * (srcAspect / dstAspect);
    }
    const cardX = (1 - cardW) * 0.5;
    const cardY = (1 - cardH) * 0.5;

    const quad: FootageQuad = computeProjectedFootageQuad({
      cardRect: { x: cardX, y: cardY, width: cardW, height: cardH },
      tiltXDeg: input.appearance.tilt3dDeg.x,
      tiltYDeg: input.appearance.tilt3dDeg.y,
    });

    // Build homography (unit card -> stage UV) then invert analytically for WGSL sampling
    const m = homographyFromQuad(quad);
    const inv = invertMat3RowMajor(m);

    // Compute visible source crop inside [0, 1] from SegmentBounds
    const spanX = Math.max(1e-4, input.zoomBounds.bottomRight.x - input.zoomBounds.topLeft.x);
    const spanY = Math.max(1e-4, input.zoomBounds.bottomRight.y - input.zoomBounds.topLeft.y);
    const u0 = -input.zoomBounds.topLeft.x / spanX;
    const v0 = -input.zoomBounds.topLeft.y / spanY;
    const u1 = (1 - input.zoomBounds.topLeft.x) / spanX;
    const v1 = (1 - input.zoomBounds.topLeft.y) / spanY;

    const cropPxW = srcW * Math.max(1e-4, u1 - u0);
    const cropPxH = srcH * Math.max(1e-4, v1 - v0);
    const targetPxW = cardW * this.width;
    const targetPxH = cardH * this.height;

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
      input.appearance.backgroundType === "transparent"
        ? 2
        : input.appearance.backgroundType === "solid"
          ? 0
          : 1;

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
    // invH row0..row2
    f32[32] = inv[0]!;
    f32[33] = inv[1]!;
    f32[34] = inv[2]!;
    f32[35] = 0;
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
    const bindGroup = h.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: h.uniformBuffer } },
        { binding: 1, resource: h.sourceTexture.createView() },
        { binding: 2, resource: h.sampler },
      ],
    });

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

  dispose(): void {
    if (!this.handles) return;
    this.handles.sourceTexture.destroy();
    this.handles.uniformBuffer.destroy();
    this.handles.device.destroy();
    this.handles = null;
  }
}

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
