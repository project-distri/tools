/**
 * @module compositor/webgl/WebglFallbackCompositor
 *
 * Automatic GPU and software fallback compositor implementing {@link StudioCompositorBackend}:
 * - Primary fallback (`kind = "webgl2"`): WebGL2 (`GLSL 300 es`) fragment shader rendering
 *   gradient/transparent backdrops, soft drop shadows, L^p squircle SDF clipping, 3D Heckbert
 *   projective homography warp, half-texel crop clamping, and liquid-glass rim lighting
 * - Secondary fallback (`kind = "canvas2d"`): 2D Canvas rounded-rectangle path when WebGL2
 *   context creation or shader compilation is unavailable
 * - Shared synchronized 2D overlay pass (`overlayCanvas`) via {@link drawStageOverlaysCanvas2D}
 */
import { resolveCroppedCardGeometry } from "../cropMath";
import type { FootageQuad } from "../maskHomography";
import { computeProjectedFootageQuad, footagePoint, homographyFromQuad } from "../maskHomography";
import { hexToRgba01, parseCssStopsForShader } from "../presets";
import type { FrameCompositeInput, StudioCompositorBackend } from "../types";
import { drawStageOverlaysCanvas2D } from "./overlayRenderer";

// Fullscreen oversized triangle (-1,-1 -> 3,-1 -> -1,3) avoids vertex buffers and seam splits;
// vUv flips Y so stage UVs stay top-down [0, 1] matching WebGPU and Canvas 2D coordinates.
const VS_GL3 = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  vec2 p = pos[gl_VertexID];
  gl_Position = vec4(p, 0.0, 1.0);
  vUv = vec2(p.x * 0.5 + 0.5, 1.0 - (p.y * 0.5 + 0.5));
}
`;

// Mirrors WebGPU's squircle SDF, inverse 3x3 homography projection, shadow, and rim highlight.
const FS_GL3 = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uTex;
uniform vec2 uOutputSize;
uniform vec2 uFrameSize;
uniform vec2 uCardHalfSize;
uniform vec4 uCropBounds;
uniform vec4 uCardStyle; // (radiusPx, squirclePower, shadow, liquidGlass)
uniform vec3 uBg0;
uniform vec3 uBg1;
uniform float uBgTransparent;
uniform vec3 uInvH0;
uniform vec3 uInvH1;
uniform vec3 uInvH2;
uniform float uHasFrame;

float sdfSquircle(vec2 pPx, vec2 halfPx, float r, float power) {
  float cr = min(r, min(halfPx.x, halfPx.y));
  vec2 q = abs(pPx) - halfPx + vec2(cr);
  vec2 outV = max(q, vec2(0.0));
  float outN = length(outV);
  if (power > 2.2) {
    outN = pow(pow(abs(outV.x), power) + pow(abs(outV.y), power), 1.0 / power);
  }
  return outN + min(max(q.x, q.y), 0.0) - cr;
}

void main() {
  float t = clamp(vUv.x * 0.65 + vUv.y * 0.35, 0.0, 1.0);
  vec4 bg = uBgTransparent > 0.5 ? vec4(0.0) : vec4(mix(uBg0, uBg1, t), 1.0);

  float hw = uInvH2.x * vUv.x + uInvH2.y * vUv.y + uInvH2.z;
  vec2 cardUv = vec2(
    (uInvH0.x * vUv.x + uInvH0.y * vUv.y + uInvH0.z) / hw,
    (uInvH1.x * vUv.x + uInvH1.y * vUv.y + uInvH1.z) / hw
  );

  vec2 cardPx = uCardHalfSize * 2.0;
  vec2 pPx = (cardUv - vec2(0.5)) * cardPx;

  if (uCardStyle.z > 0.01) {
    float shD = sdfSquircle(pPx - vec2(0.0, 18.0), uCardHalfSize, uCardStyle.x, uCardStyle.y);
    float shA = (1.0 - smoothstep(0.0, 48.0, max(shD, 0.0))) * uCardStyle.z * 0.58;
    bg = vec4(mix(bg.rgb, vec3(0.0), shA), max(bg.a, shA));
  }

  float dist = sdfSquircle(pPx, uCardHalfSize, uCardStyle.x, uCardStyle.y);
  float cov = clamp(1.0 - smoothstep(-1.0, 1.0, dist), 0.0, 1.0);
  if (cov <= 0.001) {
    outColor = bg;
    return;
  }

  vec3 col = vec3(0.08, 0.09, 0.13);
  if (uHasFrame > 0.5) {
    vec2 cropSize = max(uCropBounds.zw - uCropBounds.xy, vec2(0.0001));
    vec2 texel = 1.0 / max(uFrameSize, vec2(1.0));
    vec2 suv = clamp(cardUv * cropSize + uCropBounds.xy, uCropBounds.xy + texel * 0.5, uCropBounds.zw - texel * 0.5);
    col = texture(uTex, suv).rgb;
  }

  if (uCardStyle.w > 0.5) {
    float rim = (1.0 - smoothstep(0.0, 2.5, abs(dist))) * (0.45 + 0.55 * clamp(1.0 - cardUv.y, 0.0, 1.0));
    col = mix(col, vec3(1.0), rim * 0.42);
  }

  outColor = vec4(mix(bg.rgb, col, cov), mix(bg.a, 1.0, cov));
}
`;

/** Compiles a single GLSL stage and deletes it immediately on failure to avoid leaking GL handles. */
function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

/** Cached GLSL uniform locations for zero-lookup per-frame uniform updates. */
interface WebglUniformLocations {
  uTex: WebGLUniformLocation | null;
  uOutputSize: WebGLUniformLocation | null;
  uFrameSize: WebGLUniformLocation | null;
  uCardHalfSize: WebGLUniformLocation | null;
  uCropBounds: WebGLUniformLocation | null;
  uCardStyle: WebGLUniformLocation | null;
  uBg0: WebGLUniformLocation | null;
  uBg1: WebGLUniformLocation | null;
  uBgTransparent: WebGLUniformLocation | null;
  uInvH0: WebGLUniformLocation | null;
  uInvH1: WebGLUniformLocation | null;
  uInvH2: WebGLUniformLocation | null;
  uHasFrame: WebGLUniformLocation | null;
}

/**
 * WebGL2 / Canvas 2D fallback implementation of {@link StudioCompositorBackend}.
 * Probes WebGL2 shader compilation at construction time and sets `kind` to `"webgl2"` or
 * `"canvas2d"` accordingly, while always delegating overlays to `overlayCanvas`.
 */
export class WebglFallbackCompositor implements StudioCompositorBackend {
  readonly kind: "webgl2" | "canvas2d";
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private texture: WebGLTexture | null = null;
  private locs: WebglUniformLocations | null = null;
  private hasUploadedFrame = false;
  private lastScreenToken: number | string | undefined;
  private contextLost = false;
  private width = 1280;
  private height = 720;
  private readonly onContextLostListener: (e: Event) => void;
  private readonly onContextRestoredListener: () => void;

  /**
   * @param baseCanvas - Canvas backing the WebGL2 or Canvas 2D primary footage pass.
   * @param overlayCanvas - Paired 2D canvas stacked above `baseCanvas` for overlays.
   */
  constructor(
    private readonly baseCanvas: HTMLCanvasElement,
    private readonly overlayCanvas: HTMLCanvasElement,
    private readonly onContextRestoredCallback?: () => void
  ) {
    this.onContextLostListener = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      this.hasUploadedFrame = false;
      this.lastScreenToken = undefined;
    };
    this.onContextRestoredListener = () => {
      this.contextLost = false;
      this.hasUploadedFrame = false;
      this.lastScreenToken = undefined;
      this.initWebGlContext();
      this.onContextRestoredCallback?.();
    };
    baseCanvas.addEventListener("webglcontextlost", this.onContextLostListener);
    baseCanvas.addEventListener("webglcontextrestored", this.onContextRestoredListener);

    this.initWebGlContext();
    this.kind = this.gl ? "webgl2" : "canvas2d";
    this.resize(baseCanvas.width || 1280, baseCanvas.height || 720);
  }

  private initWebGlContext(): void {
    const gl = this.baseCanvas.getContext("webgl2", {
      premultipliedAlpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) return;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VS_GL3);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FS_GL3);
    const prog = gl.createProgram();
    if (vs && fs && prog) {
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      const linked = Boolean(gl.getProgramParameter(prog, gl.LINK_STATUS));
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (linked) {
        this.gl = gl;
        this.program = prog;
        this.vao = gl.createVertexArray();
        this.texture = gl.createTexture();
        this.locs = {
          uTex: gl.getUniformLocation(prog, "uTex"),
          uOutputSize: gl.getUniformLocation(prog, "uOutputSize"),
          uFrameSize: gl.getUniformLocation(prog, "uFrameSize"),
          uCardHalfSize: gl.getUniformLocation(prog, "uCardHalfSize"),
          uCropBounds: gl.getUniformLocation(prog, "uCropBounds"),
          uCardStyle: gl.getUniformLocation(prog, "uCardStyle"),
          uBg0: gl.getUniformLocation(prog, "uBg0"),
          uBg1: gl.getUniformLocation(prog, "uBg1"),
          uBgTransparent: gl.getUniformLocation(prog, "uBgTransparent"),
          uInvH0: gl.getUniformLocation(prog, "uInvH0"),
          uInvH1: gl.getUniformLocation(prog, "uInvH1"),
          uInvH2: gl.getUniformLocation(prog, "uInvH2"),
          uHasFrame: gl.getUniformLocation(prog, "uHasFrame"),
        };
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        // Clamp edges so linear filtering near crop boundaries never wraps opposite frame pixels.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return;
      }
      gl.deleteProgram(prog);
    } else {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      if (prog) gl.deleteProgram(prog);
    }
  }

  /**
   * Resizes both `baseCanvas` and `overlayCanvas`, clamping dimensions to `>= 2 px` while
   * ignoring non-finite sizes so WebGL viewports and Canvas 2D backing stores remain valid.
   */
  resize(width: number, height: number): void {
    const safeW = Number.isFinite(width) ? width : this.width;
    const safeH = Number.isFinite(height) ? height : this.height;
    this.width = Math.max(2, Math.floor(safeW));
    this.height = Math.max(2, Math.floor(safeH));
    this.baseCanvas.width = this.width;
    this.baseCanvas.height = this.height;
    this.overlayCanvas.width = this.width;
    this.overlayCanvas.height = this.height;
  }

  /**
   * Renders a frame using WebGL2 when available (including full 3D projective homography),
   * or falls back to an axis-aligned rounded-rect Canvas 2D pass, then updates `overlayCanvas`.
   */
  renderFrame(input: FrameCompositeInput): void {
    const srcW = Math.max(2, Math.floor(input.screenWidth || 1920));
    const srcH = Math.max(2, Math.floor(input.screenHeight || 1080));

    // Aspect-fit cropped source footage inside stage padding and combine crop + zoom bounds.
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

    const [hex0, hex1] = parseCssStopsForShader(input.appearance.backgroundValue);
    const c0 = hexToRgba01(hex0);
    const c1 = hexToRgba01(hex1);

    let overlayQuad: FootageQuad = quad;
    if (this.gl && this.program && this.texture && this.locs && !this.contextLost) {
      const gl = this.gl;
      const locs = this.locs;
      gl.viewport(0, 0, this.width, this.height);
      gl.useProgram(this.program);
      gl.bindVertexArray(this.vao);

      let hasFrame = 0;
      if (input.screenSource) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        const tokenChanged =
          input.screenFrameToken === undefined ||
          input.screenFrameToken !== this.lastScreenToken ||
          !this.hasUploadedFrame;
        if (tokenChanged) {
          try {
            gl.texImage2D(
              gl.TEXTURE_2D,
              0,
              gl.RGBA,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              input.screenSource as TexImageSource
            );
            this.hasUploadedFrame = true;
            this.lastScreenToken = input.screenFrameToken;
            hasFrame = 1;
          } catch {
            // Guard against unready/seeking HTMLVideoElement frames throwing during upload.
            hasFrame = this.hasUploadedFrame ? 1 : 0;
          }
        } else {
          hasFrame = 1;
        }
      } else {
        this.hasUploadedFrame = false;
        this.lastScreenToken = undefined;
      }

      // Invert the unit-square -> stage-UV homography so FS_GL3 maps stage pixels -> card UVs.
      const inv = invertMat3(homographyFromQuad(quad));
      gl.uniform1i(locs.uTex, 0);
      gl.uniform2f(locs.uOutputSize, this.width, this.height);
      gl.uniform2f(locs.uFrameSize, srcW, srcH);
      gl.uniform2f(locs.uCardHalfSize, cardW * this.width * 0.5, cardH * this.height * 0.5);
      gl.uniform4f(locs.uCropBounds, u0, v0, u1, v1);
      gl.uniform4f(
        locs.uCardStyle,
        input.appearance.cornerRadius,
        input.appearance.squirclePower,
        input.appearance.shadowIntensity,
        input.appearance.liquidGlassRim ? 1 : 0
      );
      gl.uniform3f(locs.uBg0, c0[0], c0[1], c0[2]);
      gl.uniform3f(locs.uBg1, c1[0], c1[1], c1[2]);
      gl.uniform1f(
        locs.uBgTransparent,
        input.appearance.backgroundType === "transparent" ||
          input.appearance.backgroundType === "image"
          ? 1
          : 0
      );
      gl.uniform3f(locs.uInvH0, inv[0]!, inv[1]!, inv[2]!);
      gl.uniform3f(locs.uInvH1, inv[3]!, inv[4]!, inv[5]!);
      gl.uniform3f(locs.uInvH2, inv[6]!, inv[7]!, inv[8]!);
      gl.uniform1f(locs.uHasFrame, hasFrame);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      // Pure Canvas 2D software path when WebGL2 is unavailable/lost (axis-aligned card without 3D tilt).
      overlayQuad = computeProjectedFootageQuad({
        cardRect: { x: cardX, y: cardY, width: cardW, height: cardH },
        tiltXDeg: 0,
        tiltYDeg: 0,
      });
      const ctx = this.baseCanvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, this.width, this.height);
        if (
          input.appearance.backgroundType !== "transparent" &&
          input.appearance.backgroundType !== "image"
        ) {
          const grad = ctx.createLinearGradient(0, 0, this.width, this.height);
          grad.addColorStop(0, hex0);
          grad.addColorStop(1, hex1);
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, this.width, this.height);
        }

        const rx = cardX * this.width;
        const ry = cardY * this.height;
        const rw = cardW * this.width;
        const rh = cardH * this.height;

        ctx.save();
        if (input.appearance.shadowIntensity > 0) {
          ctx.shadowColor = `rgba(0, 0, 0, ${(0.55 * input.appearance.shadowIntensity).toFixed(2)})`;
          ctx.shadowBlur = 42;
          ctx.shadowOffsetY = 16;
          ctx.beginPath();
          ctx.roundRect(rx, ry, rw, rh, input.appearance.cornerRadius);
          ctx.fillStyle = "#09090b";
          ctx.fill();
          ctx.shadowColor = "transparent";
        }
        ctx.beginPath();
        ctx.roundRect(rx, ry, rw, rh, input.appearance.cornerRadius);
        ctx.clip();
        const vidReady =
          input.screenSource &&
          (typeof (input.screenSource as { readyState?: number }).readyState !== "number" ||
            (input.screenSource as { readyState?: number }).readyState! >= 2);
        let drewScreen = false;
        if (input.screenSource && vidReady) {
          try {
            ctx.drawImage(
              input.screenSource,
              u0 * srcW,
              v0 * srcH,
              (u1 - u0) * srcW,
              (v1 - v0) * srcH,
              rx,
              ry,
              rw,
              rh
            );
            drewScreen = true;
          } catch {
            drewScreen = false;
          }
        }
        if (!drewScreen) {
          ctx.fillStyle = "#0b0d14";
          ctx.fillRect(rx, ry, rw, rh);
        }
        ctx.restore();
      }
    }

    const overlayCtx = this.overlayCanvas.getContext("2d");
    if (overlayCtx) {
      overlayCtx.clearRect(0, 0, this.width, this.height);
      drawStageOverlaysCanvas2D({
        ctx: overlayCtx,
        width: this.width,
        height: this.height,
        cardQuad: overlayQuad,
        screenRect: {
          x: cardX * this.width,
          y: cardY * this.height,
          width: cardW * this.width,
          height: cardH * this.height,
        },
        zoomCrop: { u0, v0, u1, v1 },
        screenSource: input.screenSource,
        appearance: input.appearance,
        masks: input.masks,
        timeMs: input.timeMs,
        cursor: input.cursor,
        webcam: input.webcam ?? null,
        mapFootagePoint: (u, v) => footagePoint(overlayQuad, u, v),
      });
    }
  }

  /** Releases owned WebGL2 texture, program, VAO, and context-loss listeners. */
  dispose(): void {
    this.baseCanvas.removeEventListener("webglcontextlost", this.onContextLostListener);
    this.baseCanvas.removeEventListener("webglcontextrestored", this.onContextRestoredListener);
    if (!this.gl) return;
    if (this.texture) this.gl.deleteTexture(this.texture);
    if (this.program) this.gl.deleteProgram(this.program);
    if (this.vao) this.gl.deleteVertexArray(this.vao);
    this.gl = null;
    this.program = null;
    this.texture = null;
    this.vao = null;
    this.locs = null;
  }
}

/** Analytical 3x3 adjugate inverse returning identity if the homography determinant is near zero. */
function invertMat3(m: readonly number[]): number[] {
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
  const k = 1 / det;
  return [
    r00 * k,
    r01 * k,
    r02 * k,
    r10 * k,
    r11 * k,
    r12 * k,
    r20 * k,
    r21 * k,
    r22 * k,
  ];
}
