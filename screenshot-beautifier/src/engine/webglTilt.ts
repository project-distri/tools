import type { MockupSubject } from '../types/studio';
import { computeTintedShadowRgb } from './shadows';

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

// Fragment shader with anisotropic mipmap sampling + optional ACES filmic specular glare (Section 5.6)
const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform float uGlare;
out vec4 outColor;

vec3 acesFilmic(vec3 x) {
  float a = 2.51;
  float b = 0.03;
  float c = 2.43;
  float d = 0.59;
  float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec4 texel = texture(uTex, vUv);
  if (texel.a <= 0.002) {
    discard;
  }
  vec3 col = texel.rgb;
  if (uGlare > 0.001) {
    float diag = clamp(1.0 - abs((vUv.x * 0.72 + vUv.y * 0.52) - 0.52) * 3.4, 0.0, 1.0);
    float sheen = pow(diag, 2.2) * uGlare * 0.55;
    col = mix(col, acesFilmic(col + vec3(sheen)), 0.85);
  }
  outColor = vec4(col, texel.a);
}`;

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

function transMat4(tx: number, ty: number, tz: number): Float32Array {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    tx, ty, tz, 1,
  ]);
}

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
  backdropTintHex: string
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;

  const w = flatSubjectCanvas.width;
  const h = flatSubjectCanvas.height;
  if (!cachedGlCanvas) {
    cachedGlCanvas = document.createElement('canvas');
  }
  if (cachedGlCanvas.width !== w || cachedGlCanvas.height !== h) {
    cachedGlCanvas.width = w;
    cachedGlCanvas.height = h;
  }

  const gl = cachedGlCanvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: false,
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

  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  const aspect = w / Math.max(1, h);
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
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(uvLoc);
  gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 16, 8);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, flatSubjectCanvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const anisoExt = gl.getExtension('EXT_texture_filter_anisotropic');
  if (anisoExt) {
    const maxAniso = gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
    gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maxAniso || 4));
  }

  const fovRad = (32 * Math.PI) / 180;
  const distToFillHeight = 1 / Math.tan(fovRad / 2);
  const perspScale = Math.max(0.65, Math.min(1.35, 1400 / Math.max(600, subject.perspective)));
  const zOffset = -distToFillHeight * (0.94 + perspScale * 0.14);

  const proj = createMat4Perspective(fovRad, aspect, 0.1, 100);
  const model = mulMat4(
    transMat4(0, 0, zOffset),
    mulMat4(
      rotZMat4((subject.rotationDeg * Math.PI) / 180),
      mulMat4(rotYMat4((subject.tiltY * Math.PI) / 180), rotXMat4((subject.tiltX * Math.PI) / 180))
    )
  );
  const mvp = mulMat4(proj, model);

  gl.useProgram(cachedProgram);
  gl.uniformMatrix4fv(gl.getUniformLocation(cachedProgram, 'uMvp'), false, mvp);
  gl.uniform1f(gl.getUniformLocation(cachedProgram, 'uGlare'), subject.screenGlare);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  // Composite onto a 2D canvas carrying a grounded ambient cast shadow beneath the 3D quad
  const composite = document.createElement('canvas');
  composite.width = w;
  composite.height = h;
  const cCtx = composite.getContext('2d');
  if (!cCtx) {
    gl.deleteBuffer(buf);
    gl.deleteTexture(tex);
    return null;
  }

  const shadowRgb = computeTintedShadowRgb(backdropTintHex);
  const shadowGrad = cCtx.createRadialGradient(w * 0.5, h * 0.88, 0, w * 0.5, h * 0.88, w * 0.36);
  shadowGrad.addColorStop(0, `rgba(${shadowRgb.r}, ${shadowRgb.g}, ${shadowRgb.b}, 0.42)`);
  shadowGrad.addColorStop(0.55, `rgba(${shadowRgb.r}, ${shadowRgb.g}, ${shadowRgb.b}, 0.14)`);
  shadowGrad.addColorStop(1, 'transparent');
  cCtx.save();
  cCtx.translate(w * 0.5, h * 0.88);
  cCtx.scale(1.15, 0.22);
  cCtx.translate(-w * 0.5, -h * 0.88);
  cCtx.fillStyle = shadowGrad;
  cCtx.fillRect(0, 0, w, h);
  cCtx.restore();

  cCtx.drawImage(cachedGlCanvas, 0, 0);

  gl.deleteBuffer(buf);
  gl.deleteTexture(tex);
  return composite;
}
