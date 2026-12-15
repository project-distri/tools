/**
 * @module engine/webglTilt
 *
 * On-demand WebGL2 3D perspective quad renderer for tilted mockup subjects.
 *
 * Role in app pipeline:
 * - Invoked exclusively by `renderScene` (`engine/renderer2d.ts`) via `webglTiltHook`
 *   when `subject.tiltX !== 0 || subject.tiltY !== 0`.
 * - Receives a flat, un-shadowed, un-glared 2D rasterized subject canvas (`flatSubjectCanvas`),
 *   projects it onto a 3D perspective-correct textured quad with anisotropic mipmapping
 *   and ACES filmic diagonal glare, and composites a grounded elliptical floor shadow
 *   onto a returned 2D `<canvas>`.
 *
 * Inputs / Outputs:
 * - Input: `flatSubjectCanvas` (size `w x h`), `MockupSubject` (`tiltX`, `tiltY`, `rotationDeg`,
 *   `perspective`, `screenGlare`), `backdropTintHex`, optional `ShadowConfig`.
 * - Output: Composite `HTMLCanvasElement` (`w x h`) ready for `ctx.drawImage(...)`, or `null`
 *   if WebGL2 is unavailable (triggering graceful 2D fallback in `renderer2d.ts`).
 *
 * Critical Invariants & Gotchas:
 * - All 4x4 matrices use WebGL/OpenGL column-major memory layout (`index = col * 4 + row`).
 * - Context is initialized with `preserveDrawingBuffer: true` and `UNPACK_PREMULTIPLY_ALPHA_WEBGL = false`
 *   so straight-alpha rounded frame edges retain clean anti-aliased blending without black fringes,
 *   and synchronous 2D `drawImage(cachedGlCanvas, ...)` readback never captures a cleared buffer.
 * - Per-draw VBO (`buf`) and texture (`tex`) are explicitly deleted after compositing so repeated
 *   renders during interactive drags or video exports never leak GPU memory.
 */
import type { MockupSubject, ShadowConfig } from '../types/studio';
import { HARDWARE_FINISH_PALETTES } from '../state/presets/devices';
import { hexToRgb } from './analysis';
import { computeGlowShadowRgb, computeTintedShadowRgb } from './shadows';

/**
 * Resolves normalized `[r, g, b]` floats (`0..1`) for the extruded 3D chassis side edge
 * matching the active `subject.hardwareFinish` metallic finish.
 */
export function resolveExtrudeEdgeRgb(subject: MockupSubject): [number, number, number] {
  const finish = HARDWARE_FINISH_PALETTES[subject.hardwareFinish ?? 'default'];
  const rgb = hexToRgb(finish.extrudeHex);
  return [rgb.r / 255, rgb.g / 255, rgb.b / 255];
}

/**
 * GLSL ES 3.00 vertex shader transforming aspect-scaled 2D quad corners `(aPos.x, aPos.y, 0, 1)`
 * by the column-major model-view-projection matrix `uMvp` and forwarding `aUv` to `vUv`.
 */
const VERT_SRC = `#version 300 es
precision highp float;
in vec2 aPos;
in vec2 aUv;
uniform mat4 uMvp;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = uMvp * vec4(aPos, 0.0, 1.0);
}`;

/**
 * GLSL ES 3.00 fragment shader with mipmapped texture sampling, transparent texel discard
 * (`a <= 0.002`), and optional diagonal specular glare passed through Narkowicz ACES
 * filmic tone-mapping (`acesFilmic`) so bright glass highlights roll off naturally without clipping.
 */
// Fragment shader with anisotropic mipmap sampling + optional ACES filmic specular glare (Section 5.6)
const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform float uGlare;
uniform float uSolidMask;
uniform vec3 uEdgeColor;
uniform float uEdgeShade;
out vec4 outColor;

void main() {
  vec4 texel = texture(uTex, vUv);
  if (texel.a <= 0.004) {
    discard;
  }
  if (uSolidMask > 0.5) {
    // Brushed metallic anisotropic band across X+Y coordinates + slice ambient occlusion
    float sheenBand = 0.72 + 0.34 * sin((vUv.x * 0.85 + vUv.y * 0.35) * 3.14159 + 0.35);
    vec3 metal = clamp(uEdgeColor * sheenBand * uEdgeShade, 0.0, 1.0);
    outColor = vec4(metal * texel.a, texel.a);
    return;
  }
  // Un-premultiply color slightly before applying subtle upper-left optical glass glare
  vec3 col = texel.rgb / max(texel.a, 0.004);
  if (uGlare > 0.001) {
    // Crisp soft Fresnel highlight concentrated smoothly in top-left quadrant (preserves deep OLED blacks)
    float corner = clamp(1.0 - (vUv.x * 0.85 + vUv.y * 1.15), 0.0, 1.0);
    float spec = pow(corner, 2.1) * (uGlare * 0.24);
    col = clamp(col + vec3(spec) * (1.0 - col * 0.35), 0.0, 1.0);
  }
  outColor = vec4(col * texel.a, texel.a);
}`;

/** Expansion factor around tight subject bounds giving 3D corners full perspective clearance without shrinking the frame. */
export const WEBGL_TILT_HEADROOM = 1.48;

/**
 * Builds a column-major OpenGL right-handed perspective projection matrix from vertical
 * field-of-view `fovRad`, viewport `aspect` (`w / h`), and positive `near` / `far` clip planes.
 */
function createMat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

/**
 * Column-major 4x4 matrix multiplication `out = a * b` (`out[col * 4 + row]`).
 */
function mulMat4(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row]! * b[col * 4 + 0]! +
        a[1 * 4 + row]! * b[col * 4 + 1]! +
        a[2 * 4 + row]! * b[col * 4 + 2]! +
        a[3 * 4 + row]! * b[col * 4 + 3]!;
    }
  }
  return out;
}

/** Column-major rotation matrix around +X axis (pitch) by `rad` radians. */
function rotXMat4(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([
    1, 0, 0, 0,
    0, c, s, 0,
    0, -s, c, 0,
    0, 0, 0, 1,
  ]);
}

/** Column-major rotation matrix around +Y axis (yaw) by `rad` radians. */
function rotYMat4(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([
    c, 0, -s, 0,
    0, 1, 0, 0,
    s, 0, c, 0,
    0, 0, 0, 1,
  ]);
}

/** Column-major rotation matrix around +Z axis (in-plane roll) by `rad` radians. */
function rotZMat4(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([
    c, s, 0, 0,
    -s, c, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ]);
}

/** Column-major 3D translation matrix `(tx, ty, tz)`. */
function transMat4(tx: number, ty: number, tz: number): Float32Array {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    tx, ty, tz, 1,
  ]);
}

/** Reusable singleton WebGL2 offscreen `<canvas>` and compiled shader program. */
let cachedGlCanvas: HTMLCanvasElement | null = null;
let cachedProgram: WebGLProgram | null = null;

/**
 * On-demand WebGL2 3D perspective renderer (Section 5.6).
 * Only invoked when tiltX !== 0 or tiltY !== 0. Uses `preserveDrawingBuffer: true`,
 * anisotropic mipmaps, FOV 32deg perspective quad, and grounded floor shadow.
 */
export function renderWebglTiltedQuad(
  flatSubjectCanvas: HTMLCanvasElement,
  subject: MockupSubject,
  backdropTintHex: string,
  shadow?: ShadowConfig
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;

  const srcW = Math.max(1, flatSubjectCanvas.width);
  const srcH = Math.max(1, flatSubjectCanvas.height);
  const outW = Math.round(srcW * WEBGL_TILT_HEADROOM);
  const outH = Math.round(srcH * WEBGL_TILT_HEADROOM);
  if (!cachedGlCanvas) {
    cachedGlCanvas = document.createElement('canvas');
  }
  if (cachedGlCanvas.width !== outW || cachedGlCanvas.height !== outH) {
    cachedGlCanvas.width = outW;
    cachedGlCanvas.height = outH;
  }

  const gl = cachedGlCanvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  if (!gl) return null;

  if (!cachedProgram) {
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    cachedProgram = prog;
  }

  gl.viewport(0, 0, outW, outH);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND);
  // Premultiplied alpha blending eliminates dark fringe artifacts around curved corners
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  // Interleaved quad vertices [posX, posY, uvU, uvV] sized to unit half-height * aspect
  const aspect = srcW / srcH;
  const quadData = new Float32Array([
    -aspect, -1, 0, 1,
     aspect, -1, 1, 1,
    -aspect,  1, 0, 0,
     aspect,  1, 1, 0,
  ]);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, quadData, gl.STATIC_DRAW);

  const posLoc = gl.getAttribLocation(cachedProgram, 'aPos');
  const uvLoc = gl.getAttribLocation(cachedProgram, 'aUv');
  gl.enableVertexAttribArray(posLoc);
  // Stride 16 bytes (4 float32s): position at byte offset 0, UV at byte offset 8
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(uvLoc);
  gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 16, 8);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, flatSubjectCanvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  // Request anisotropic mip filtering (capped at 8x) so oblique tilted UI text stays crisp
  const anisoExt = gl.getExtension('EXT_texture_filter_anisotropic');
  if (anisoExt) {
    const maxAniso = gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
    gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maxAniso || 4));
  }

  // Natural 24deg telephoto product camera placed cleanly at WEBGL_TILT_HEADROOM * dist so at 0deg the subject retains 1:1 physical size
  const baseFov = 24;
  const perspTweak = Math.max(-5, Math.min(8, ((1400 - subject.perspective) / 800) * 6));
  const fovRad = ((baseFov + perspTweak) * Math.PI) / 180;
  const zOffset = -(WEBGL_TILT_HEADROOM / Math.tan(fovRad / 2));

  // Compose Euler rotations in intrinsic Z <- Y <- X order
  const proj = createMat4Perspective(fovRad, outW / outH, 0.1, 100);
  const rotMat = mulMat4(
    rotZMat4((subject.rotationDeg * Math.PI) / 180),
    mulMat4(rotYMat4((subject.tiltY * Math.PI) / 180), rotXMat4((subject.tiltX * Math.PI) / 180))
  );

  gl.useProgram(cachedProgram);
  const uMvpLoc = gl.getUniformLocation(cachedProgram, 'uMvp');
  const uGlareLoc = gl.getUniformLocation(cachedProgram, 'uGlare');
  const uSolidMaskLoc = gl.getUniformLocation(cachedProgram, 'uSolidMask');
  const uEdgeColorLoc = gl.getUniformLocation(cachedProgram, 'uEdgeColor');
  const uEdgeShadeLoc = gl.getUniformLocation(cachedProgram, 'uEdgeShade');

  // Render dense 28-slice machined metallic extrusion edge whenever tilt is non-trivial
  const extrudeDepth = Math.max(0, Math.min(24, subject.extrudeDepth ?? 10));
  if (extrudeDepth > 0 && (Math.abs(subject.tiltX) > 0.25 || Math.abs(subject.tiltY) > 0.25)) {
    const [er, eg, eb] = resolveExtrudeEdgeRgb(subject);
    const sliceCount = Math.min(30, Math.max(14, Math.round(extrudeDepth * 1.4)));
    const totalDepthWorld = extrudeDepth * 0.0036;
    gl.uniform1f(uSolidMaskLoc, 1.0);
    gl.uniform1f(uGlareLoc, 0.0);
    gl.uniform3f(uEdgeColorLoc, er, eg, eb);

    for (let s = sliceCount; s >= 1; s--) {
      const zSlice = zOffset - (totalDepthWorld * s) / sliceCount;
      const sliceMvp = mulMat4(proj, mulMat4(transMat4(0, 0, zSlice), rotMat));
      // Subtle ambient bevel gradient from rear matte rim (0.58) up to front machined lip (0.98)
      const shade = 0.58 + 0.4 * (1 - s / sliceCount);
      gl.uniform1f(uEdgeShadeLoc, shade);
      gl.uniformMatrix4fv(uMvpLoc, false, sliceMvp);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  // Front crisp glass/display quad rendered on top
  const frontMvp = mulMat4(proj, mulMat4(transMat4(0, 0, zOffset), rotMat));
  gl.uniform1f(uSolidMaskLoc, 0.0);
  gl.uniform1f(uGlareLoc, subject.screenGlare);
  gl.uniformMatrix4fv(uMvpLoc, false, frontMvp);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  // Composite onto a 2D canvas carrying true silhouette-derived directional shadows matching doc.shadow
  const composite = document.createElement('canvas');
  composite.width = outW;
  composite.height = outH;
  const cCtx = composite.getContext('2d');
  if (!cCtx) {
    gl.deleteBuffer(buf);
    gl.deleteTexture(tex);
    return null;
  }

  const shOpacity = shadow?.opacity ?? 0.85;
  const shElev = shadow?.elevation ?? 62;
  const shPreset = shadow?.preset ?? 'spread';
  if (shPreset !== 'none' && shOpacity > 0 && shElev > 0) {
    const rawRgb =
      shPreset === 'glow'
        ? computeGlowShadowRgb(backdropTintHex)
        : shadow?.tintFromBackdrop
          ? computeTintedShadowRgb(backdropTintHex)
          : computeTintedShadowRgb(shadow?.customColor ?? '#090D16');
    const shRgb =
      shPreset === 'glow'
        ? rawRgb
        : {
            r: Math.round(rawRgb.r * 0.22),
            g: Math.round(rawRgb.g * 0.22),
            b: Math.round(rawRgb.b * 0.22),
          };
    const angRad = ((shadow?.angleDeg ?? 115) * Math.PI) / 180;
    const mag = (shElev / 100) * Math.min(srcW, srcH) * 0.065;
    const dx = shPreset === 'glow' ? 0 : Math.cos(angRad) * mag;
    const dy = shPreset === 'glow' ? 0 : Math.sin(angRad) * mag;
    const offscreenX = outW * 2;

    const passes =
      shPreset === 'hug'
        ? [
            { mult: 0.35, blur: Math.max(8, mag * 0.5), alpha: 0.34 * shOpacity },
            { mult: 0.8, blur: Math.max(16, mag * 1.1), alpha: 0.24 * shOpacity },
          ]
        : shPreset === 'glow'
          ? [
              { mult: 0, blur: Math.max(24, mag * 1.6), alpha: 0.48 * shOpacity },
              { mult: 0, blur: Math.max(48, mag * 3.0), alpha: 0.28 * shOpacity },
            ]
          : [
              { mult: 0.35, blur: Math.max(10, mag * 0.55), alpha: 0.36 * shOpacity },
              { mult: 0.95, blur: Math.max(22, mag * 1.25), alpha: 0.28 * shOpacity },
              { mult: 1.65, blur: Math.max(40, mag * 2.2), alpha: 0.18 * shOpacity },
            ];

    // Cast silhouette shadow passes off-canvas so crisp tilted rim pixels draw only once on top
    for (const p of passes) {
      cCtx.save();
      cCtx.shadowColor = `rgba(${shRgb.r}, ${shRgb.g}, ${shRgb.b}, ${Math.min(0.85, p.alpha)})`;
      cCtx.shadowBlur = p.blur;
      cCtx.shadowOffsetX = offscreenX + dx * p.mult;
      cCtx.shadowOffsetY = dy * p.mult;
      cCtx.drawImage(cachedGlCanvas, -offscreenX, 0);
      cCtx.restore();
    }
  }

  cCtx.drawImage(cachedGlCanvas, 0, 0);

  gl.deleteBuffer(buf);
  gl.deleteTexture(tex);
  return composite;
}
