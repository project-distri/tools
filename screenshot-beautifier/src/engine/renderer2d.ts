/**
 * @module renderer2d
 * Master Canvas 2D Composition & Layer Rendering Engine for Screenshot Beautifier.
 *
 * Render Pass Order (strict back-to-front painter's algorithm):
 * 1. `drawBackdrop`: Solid/Linear/Mesh gradient, noise grain, dots/grid, or custom wallpaper.
 * 2. Below-frame annotations (`layer.zPlacement === 'below'`): headlines/arrows tucked behind the mockup.
 * 3. Subject Mockup Pass:
 *    - Multi-screen grid/fan/bento/desktop+mobile (`renderMultiSubjectsFallback`) OR
 *    - WebGL2 perspective 3D tilted pass (`webglTiltHook` -> offscreen flat pass + quad warp) OR
 *    - Standard Canvas 2D `drawSingleFramedSubject` (6-layer ambient/key shadows, macOS/browser/device
 *      shell, Retina crop, destructive RGBA redaction pixelation/blur, spotlight dimmers, zoom loupes,
 *      and glass/notch foreground overlays).
 * 4. Above-frame annotations (`zPlacement !== 'below'`): arrows, badges, callout boxes, text, stickers.
 * 5. Opt-in watermark (`distridash.com/tools` — disabled by default).
 */
import { DEVICE_FRAME_SPECS, isHardwareDeviceFrame } from '../state/presets/devices';
import type {
  AnnotationLayer,
  MockupSubject,
  StudioDocumentState,
} from '../types/studio';
import { analyzeImageSource, hexToRgb, relativeLuminance } from './analysis';
import { drawBackdrop } from './backgrounds';
import { drawDeviceForegroundOverlay, drawWindowAndDeviceShell } from './frames';
import {
  computeBezierMidpoint,
  computeChordBezierControl,
  computeHeaderReservedBand,
  computeSubjectLayout,
  resolveEffectiveSubjectCrop,
  traceSquircleRect,
  type SubjectRenderBox,
} from './geometry';
import {
  applyIrreversibleRedactionToImageData,
  drawProgressiveEdgeBlur,
  drawSpotlightDimmer,
  drawZoomLoupeLayer,
} from './redaction';
import { drawSixLayerShadow } from './shadows';
import { WEBGL_TILT_HEADROOM } from './webglTilt';

/** Cached decoded image or video surface paired with source dimensions, PPI hint, and sampled header hex. */
export interface LoadedAssetEntry {
  source: CanvasImageSource;
  width: number;
  height: number;
  declaredPpi?: number;
  topBarColor?: string;
}

/** Optional GPU hook injected by UI/export callers to isolate WebGL2 perspective tilt from pure Canvas 2D tests. */
export type WebglTiltHook = (
  flatCanvas: HTMLCanvasElement,
  subject: MockupSubject,
  shadowColorHex: string,
  shadow?: StudioDocumentState['shadow']
) => HTMLCanvasElement | null;

/** Runtime flags and injected buffers passed per frame to `renderScene()`. */
export interface RenderSceneOptions {
  scale?: number;
  fastMode?: boolean;
  resampledSubjectImage?: CanvasImageSource | null;
  codeCanvas?: CanvasImageSource | null;
  postCanvas?: CanvasImageSource | null;
  customWallpaper?: CanvasImageSource | null;
  webglTiltHook?: WebglTiltHook;
  motionTransform?: {
    dx?: number;
    dy?: number;
    scaleMult?: number;
    tiltXDelta?: number;
    tiltYDelta?: number;
    /** Optional `[0, 1]` staggered annotation reveal progress in `motion` mode. */
    annotationProgress?: number;
  };
}

/**
 * Paints a single normalized `0..1` annotation overlay (`arrow`, `rect`, `ellipse`, `step-badge`,
 * `text`, or `image`) mapped relative to the primary subject's inner screenshot `refBox`.
 * Stroke widths and font sizes scale smoothly with `refScale` so annotations look consistent across 1x–3x.
 */
export function drawAnnotationLayer(
  ctx: CanvasRenderingContext2D,
  layer: AnnotationLayer,
  refBox: SubjectRenderBox,
  assets: Map<string, LoadedAssetEntry>
): void {
  if (!layer.visible) return;
  const { imageX, imageY, imageWidth, imageHeight } = refBox;
  const refScale = Math.max(0.55, Math.min(2.6, imageWidth / 1000));

  if (layer.type === 'arrow') {
    const x1 = imageX + layer.x1 * imageWidth;
    const y1 = imageY + layer.y1 * imageHeight;
    const x2 = imageX + layer.x2 * imageWidth;
    const y2 = imageY + layer.y2 * imageHeight;
    const { cx, cy } = computeChordBezierControl(x1, y1, x2, y2, layer.curveOffset);
    const w = Math.max(2, layer.strokeWidth * refScale);

    ctx.save();
    ctx.strokeStyle = layer.color;
    ctx.fillStyle = layer.color;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = w * 1.4;
    ctx.shadowOffsetY = 2;

    if (layer.dashed) {
      ctx.setLineDash([w * 2.4, w * 1.8]);
    }
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    const drawHead = (tipX: number, tipY: number, fromX: number, fromY: number) => {
      const ang = Math.atan2(tipY - fromY, tipX - fromX);
      const len = Math.max(12, w * 3.1);
      const spread = Math.PI / 6.2;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - len * Math.cos(ang - spread), tipY - len * Math.sin(ang - spread));
      ctx.lineTo(tipX - len * Math.cos(ang + spread), tipY - len * Math.sin(ang + spread));
      ctx.closePath();
      ctx.fill();
    };

    if (layer.headEnd) drawHead(x2, y2, cx, cy);
    if (layer.headStart) drawHead(x1, y1, cx, cy);
    ctx.restore();
    return;
  }

  if (layer.type === 'rect' || layer.type === 'ellipse') {
    const rx = imageX + layer.x * imageWidth;
    const ry = imageY + layer.y * imageHeight;
    const rw = layer.w * imageWidth;
    const rh = layer.h * imageHeight;

    ctx.save();
    ctx.globalAlpha = layer.opacity ?? 1;
    ctx.beginPath();
    if (layer.type === 'ellipse') {
      ctx.ellipse(rx + rw / 2, ry + rh / 2, Math.abs(rw / 2), Math.abs(rh / 2), 0, 0, Math.PI * 2);
    } else {
      traceSquircleRect(ctx, rx, ry, rw, rh, (layer.radius ?? 12) * refScale, 0.2);
    }
    if (layer.backgroundFill) {
      ctx.fillStyle = layer.backgroundFill;
      ctx.fill();
    }
    if ((layer.strokeWidth ?? 3) > 0) {
      ctx.strokeStyle = layer.strokeColor || layer.color;
      ctx.lineWidth = Math.max(1, (layer.strokeWidth ?? 3) * refScale);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (layer.type === 'step-badge') {
    const bx = imageX + layer.x * imageWidth;
    const by = imageY + layer.y * imageHeight;
    const radius = Math.max(14, (layer.w * imageWidth) / 2);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.beginPath();
    ctx.arc(bx + radius, by + radius, radius, 0, Math.PI * 2);
    ctx.fillStyle = layer.backgroundFill || '#4A9EFF';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = layer.strokeColor || '#FFFFFF';
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = layer.color || '#FFFFFF';
    ctx.font = `700 ${Math.round(radius * 1.05)}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(layer.stepNumber ?? 1), bx + radius, by + radius + 0.5);
    ctx.restore();
    return;
  }

  if (layer.type === 'text') {
    const tx = imageX + layer.x * imageWidth;
    const ty = imageY + layer.y * imageHeight;
    const fontSize = Math.max(12, Math.round((layer.fontSize ?? 24) * refScale));
    const fontWeight = layer.fontWeight ?? 700;
    const family = layer.fontFamily || 'Inter, -apple-system, sans-serif';
    const text = layer.text || 'Highlight';

    ctx.save();
    ctx.font = `${fontWeight} ${fontSize}px ${family}`;
    const lines = text.split('\n');
    const lineH = fontSize * 1.3;
    const maxLineW = lines.reduce((m, line) => Math.max(m, ctx.measureText(line).width), 0);
    const padX = layer.backgroundFill ? Math.round(fontSize * 0.55) : 0;
    const padY = layer.backgroundFill ? Math.round(fontSize * 0.35) : 0;

    if (layer.backgroundFill) {
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      ctx.beginPath();
      traceSquircleRect(
        ctx,
        tx - padX,
        ty - padY,
        maxLineW + padX * 2,
        lines.length * lineH + padY * 1.7,
        (layer.radius ?? 10) * refScale,
        0.2
      );
      ctx.fillStyle = layer.backgroundFill;
      ctx.fill();
    }

    ctx.shadowBlur = layer.backgroundFill ? 0 : 8;
    ctx.shadowColor = layer.backgroundFill ? 'transparent' : 'rgba(0,0,0,0.45)';
    ctx.fillStyle = layer.color || '#FFFFFF';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    lines.forEach((line, i) => {
      ctx.fillText(line, tx, ty + i * lineH);
    });
    ctx.restore();
    return;
  }

  if (layer.type === 'image' && layer.assetId) {
    const asset = assets.get(layer.assetId);
    if (!asset) return;
    const ix = imageX + layer.x * imageWidth;
    const iy = imageY + layer.y * imageHeight;
    const iw = layer.w * imageWidth;
    const ih = layer.h * imageHeight;
    ctx.save();
    ctx.globalAlpha = layer.opacity ?? 1;
    ctx.drawImage(asset.source, ix, iy, iw, ih);
    ctx.restore();
    return;
  }

  if ((layer.type === 'highlighter' || layer.type === 'pen') && layer.points.length > 0) {
    ctx.save();
    ctx.globalAlpha = layer.opacity ?? (layer.type === 'highlighter' ? 0.38 : 1);
    ctx.strokeStyle = layer.color;
    ctx.lineWidth = Math.max(2, layer.strokeWidth * refScale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const p0 = layer.points[0]!;
    const x0 = imageX + p0.x * imageWidth;
    const y0 = imageY + p0.y * imageHeight;
    ctx.moveTo(x0, y0);
    if (layer.points.length === 1) {
      ctx.lineTo(x0 + 0.01, y0 + 0.01);
    } else if (layer.points.length === 2) {
      const p1 = layer.points[1]!;
      ctx.lineTo(imageX + p1.x * imageWidth, imageY + p1.y * imageHeight);
    } else {
      for (let i = 1; i < layer.points.length - 1; i++) {
        const curr = layer.points[i]!;
        const next = layer.points[i + 1]!;
        const cx = imageX + curr.x * imageWidth;
        const cy = imageY + curr.y * imageHeight;
        const mx = imageX + ((curr.x + next.x) * 0.5) * imageWidth;
        const my = imageY + ((curr.y + next.y) * 0.5) * imageHeight;
        ctx.quadraticCurveTo(cx, cy, mx, my);
      }
      const last = layer.points[layer.points.length - 1]!;
      ctx.lineTo(imageX + last.x * imageWidth, imageY + last.y * imageHeight);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (layer.type === 'callout') {
    const bx = imageX + layer.x * imageWidth;
    const by = imageY + layer.y * imageHeight;
    const bw = Math.max(80, layer.w * imageWidth);
    const bh = Math.max(36, layer.h * imageHeight);
    const cx = bx + bw / 2;
    const cy = by + bh / 2;
    const tipX = imageX + layer.tipX * imageWidth;
    const tipY = imageY + layer.tipY * imageHeight;
    const fillHex = layer.backgroundFill || '#FFFFFF';
    const textHex = layer.color || '#09090B';

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;

    // Paint pointer triangle base near box center toward tail tip before drawing rounded pill body
    const ang = Math.atan2(tipY - cy, tipX - cx);
    const perpX = -Math.sin(ang) * Math.min(14, bw * 0.12);
    const perpY = Math.cos(ang) * Math.min(14, bh * 0.25);
    ctx.beginPath();
    ctx.moveTo(cx + perpX, cy + perpY);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(cx - perpX, cy - perpY);
    ctx.closePath();
    ctx.fillStyle = fillHex;
    ctx.fill();

    ctx.beginPath();
    traceSquircleRect(ctx, bx, by, bw, bh, (layer.radius ?? 14) * refScale, 0.25);
    ctx.fillStyle = fillHex;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Text label centered cleanly inside callout card
    const fontSize = Math.max(12, Math.round((layer.fontSize ?? 16) * refScale));
    ctx.font = `600 ${fontSize}px Inter, -apple-system, sans-serif`;
    ctx.fillStyle = textHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = (layer.text || 'Pro tip').split('\n');
    const lineH = fontSize * 1.25;
    const startY = by + bh / 2 - ((lines.length - 1) * lineH) / 2;
    lines.forEach((line, idx) => {
      ctx.fillText(line, bx + bw / 2, startY + idx * lineH, bw - 18);
    });
    ctx.restore();
  }
}

/**
 * Computes normalized bounding rectangle `[minX, minY, width, height]` of a freehand
 * highlighter or pen stroke polyline for SVG selection hulls and bounding hit-testing.
 */
export function computeStrokeBoundingBox(
  points: Array<{ x: number; y: number }>
): { x: number; y: number; w: number; h: number } {
  if (points.length === 0) return { x: 0.4, y: 0.4, w: 0.1, h: 0.1 };
  let minX = points[0]!.x;
  let maxX = minX;
  let minY = points[0]!.y;
  let maxY = minY;
  for (let i = 1; i < points.length; i++) {
    const pt = points[i]!;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  return {
    x: minX,
    y: minY,
    w: Math.max(0.025, maxX - minX),
    h: Math.max(0.025, maxY - minY),
  };
}

/**
 * Renders one framed mockup subject inside `box`:
 * shadow stack -> window/hardware chrome -> squircle screen clip -> screenshot/code/video bitmap ->
 * pixel-level irreversible redactions (when active) -> spotlight dimmer -> zoom loupes -> glare/notch overlay.
 */
export /** Linearly mixes `hexA` toward `hexB` by `t` in `[0, 1]` for subtle ghost stack layering. */
function mixHex(hexA: string, hexB: string, t: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const clamped = Math.max(0, Math.min(1, t));
  const ch = (x: number, y: number) => Math.round(x + (y - x) * clamped).toString(16).padStart(2, '0');
  return `#${ch(a.r, b.r)}${ch(a.g, b.g)}${ch(a.b, b.b)}`;
}

/**
 * Renders 1..3 fanned ghost cards behind the primary subject frame (`Sea Glass Stack`,
 * `Photo Pile`, `Aurora Stack`), matching ShotCandy's multi-card silhouette shadows and borders.
 */
function drawStackedGhostCards(
  ctx: CanvasRenderingContext2D,
  subject: MockupSubject,
  doc: StudioDocumentState,
  box: SubjectRenderBox,
  autoTopHex: string,
  fastMode: boolean
): void {
  const stack = subject.stack;
  if (!stack || stack.count <= 0) return;

  const count = Math.min(3, Math.max(0, Math.round(stack.count)));
  const fcx = box.frameX + box.frameWidth / 2;
  const fcy = box.frameY + box.frameHeight / 2;
  const baseHex = !stack.color || stack.color === 'auto' ? autoTopHex || '#F8FAFC' : stack.color;
  const ghostShadow = {
    ...doc.shadow,
    opacity: doc.shadow.opacity * 0.65,
  };

  for (let i = count; i >= 1; i--) {
    const scaleStep = Math.max(0.5, 1 - stack.shrink * i);
    const layerRotRad = (stack.rotateDeg * i * Math.PI) / 180;
    ctx.save();
    ctx.translate(fcx + stack.offsetX * i, fcy + stack.offsetY * i);
    if (layerRotRad !== 0) ctx.rotate(layerRotRad);
    ctx.scale(scaleStep, scaleStep);
    ctx.translate(-fcx, -fcy);

    drawSixLayerShadow(
      ctx,
      box.frameX,
      box.frameY,
      box.frameWidth,
      box.frameHeight,
      box.outerRadius,
      subject.squircleSmoothing,
      ghostShadow,
      doc.background.meshBaseColor,
      false,
      box.canvasWidth,
      box.canvasHeight,
      fastMode
    );

    ctx.beginPath();
    traceSquircleRect(
      ctx,
      box.frameX,
      box.frameY,
      box.frameWidth,
      box.frameHeight,
      box.outerRadius,
      subject.squircleSmoothing
    );
    ctx.fillStyle = mixHex(baseHex, '#000000', 0.04 * i);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Canonical resolver mapping `doc.mode` + injected offscreen surfaces (`codeCanvas` / `postCanvas`)
 * onto a normalized `MockupSubject` so Stage preview, `renderScene`, and `renderExportBlob` never
 * diverge on dimensions, crop reset, or clean Post Card framing.
 */
export function resolveModeSubjectSurface(
  doc: StudioDocumentState,
  baseSubject: MockupSubject,
  options: { codeCanvas?: CanvasImageSource | null; postCanvas?: CanvasImageSource | null }
): {
  subject: MockupSubject;
  overrideSource: CanvasImageSource | null;
  overrideWidth: number | null;
  overrideHeight: number | null;
} {
  const overrideEl =
    doc.mode === 'code' && options.codeCanvas
      ? (options.codeCanvas as HTMLCanvasElement)
      : doc.mode === 'post' && options.postCanvas
        ? (options.postCanvas as HTMLCanvasElement)
        : null;

  if (!overrideEl) {
    return {
      subject: baseSubject,
      overrideSource: null,
      overrideWidth: null,
      overrideHeight: null,
    };
  }

  const w = Math.max(16, overrideEl.width || baseSubject.naturalWidth);
  const h = Math.max(16, overrideEl.height || baseSubject.naturalHeight);
  const isPostMode = doc.mode === 'post';
  // Social & Testimonial cards look crispest on borderless/outline cards without desktop traffic-light bars
  const stripWindowBar =
    isPostMode &&
    baseSubject.frameStyle !== 'none' &&
    baseSubject.frameStyle !== 'outline' &&
    baseSubject.frameStyle !== 'design-canvas';

  return {
    subject: {
      ...baseSubject,
      naturalWidth: w,
      naturalHeight: h,
      crop: { x: 0, y: 0, w: 1, h: 1 },
      frameStyle: stripWindowBar ? 'none' : baseSubject.frameStyle,
      outerRadius: isPostMode ? Math.max(18, baseSubject.outerRadius) : baseSubject.outerRadius,
    },
    overrideSource: overrideEl,
    overrideWidth: w,
    overrideHeight: h,
  };
}

function drawSingleFramedSubject(
  ctx: CanvasRenderingContext2D,
  subject: MockupSubject,
  doc: StudioDocumentState,
  box: SubjectRenderBox,
  assets: Map<string, LoadedAssetEntry>,
  options: RenderSceneOptions = {}
): void {
  const { fastMode = false, resampledSubjectImage } = options;
  const resolved = resolveModeSubjectSurface(doc, subject, options);
  const asset = assets.get(subject.assetId);
  const srcImg = resolved.overrideSource ?? asset?.source;
  const srcW = resolved.overrideWidth ?? (asset?.width ?? subject.naturalWidth);
  const srcH = resolved.overrideHeight ?? (asset?.height ?? subject.naturalHeight);

  let autoTopHex = asset?.topBarColor ?? '#18191D';
  if (!asset?.topBarColor && srcImg && typeof document !== 'undefined') {
    autoTopHex = analyzeImageSource(srcImg, srcW, srcH).topBarColor;
  }

  const glassCutout =
    subject.borderTreatment === 'light-glass' ||
    subject.borderTreatment === 'dark-glass' ||
    subject.borderTreatment === 'liquid';

  const rotRad = (subject.rotationDeg * Math.PI) / 180;
  const fcx = box.frameX + box.frameWidth / 2;
  const fcy = box.frameY + box.frameHeight / 2;

  ctx.save();
  if (rotRad !== 0) {
    ctx.translate(fcx, fcy);
    ctx.rotate(rotRad);
    ctx.translate(-fcx, -fcy);
  }

  // Paint optional ShotCandy fanned ghost cards directly behind the active mockup shadow/frame
  if (subject.stack && subject.stack.count > 0 && doc.mode !== 'multi') {
    drawStackedGhostCards(ctx, subject, doc, box, autoTopHex, fastMode);
  }

  drawSixLayerShadow(
    ctx,
    box.frameX,
    box.frameY,
    box.frameWidth,
    box.frameHeight,
    box.outerRadius,
    subject.squircleSmoothing,
    doc.shadow,
    doc.background.meshBaseColor,
    glassCutout,
    box.canvasWidth,
    box.canvasHeight,
    fastMode
  );

  drawWindowAndDeviceShell(ctx, subject, box, autoTopHex);

  if (srcImg) {
    const { crop: safeCrop, fadeAmount } = resolveEffectiveSubjectCrop(subject);
    const shouldSmooth =
      subject.imageSampling === 'pixel'
        ? false
        : subject.imageSampling === 'smooth'
          ? true
          : !box.isPixelExactEligible;
    const visibleRedacts = doc.layers.filter(
      (l): l is Extract<AnnotationLayer, { type: 'redact' }> => l.type === 'redact' && l.visible
    );
    const spotlights = doc.layers.filter(
      (l): l is Extract<AnnotationLayer, { type: 'spotlight' }> => l.type === 'spotlight' && l.visible
    );

    ctx.save();
    ctx.beginPath();
    traceSquircleRect(
      ctx,
      box.screenX,
      box.screenY,
      box.screenWidth,
      box.screenHeight,
      box.innerRadius,
      subject.squircleSmoothing
    );
    ctx.clip();

    if (visibleRedacts.length > 0 && typeof document !== 'undefined') {
      const patchCanvas = document.createElement('canvas');
      const pw = Math.max(1, Math.round(box.imageWidth));
      const ph = Math.max(1, Math.round(box.imageHeight));
      patchCanvas.width = pw;
      patchCanvas.height = ph;
      const pCtx = patchCanvas.getContext('2d', { willReadFrequently: true });
      if (pCtx) {
        if (resampledSubjectImage) {
          pCtx.drawImage(resampledSubjectImage, 0, 0, pw, ph);
        } else {
          pCtx.imageSmoothingEnabled = shouldSmooth;
          pCtx.imageSmoothingQuality = shouldSmooth ? 'high' : 'low';
          pCtx.drawImage(
            srcImg,
            safeCrop.x * srcW,
            safeCrop.y * srcH,
            safeCrop.w * srcW,
            safeCrop.h * srcH,
            0,
            0,
            pw,
            ph
          );
        }
        const imgData = pCtx.getImageData(0, 0, pw, ph);
        applyIrreversibleRedactionToImageData(imgData, { x: 0, y: 0, w: 1, h: 1 }, visibleRedacts);
        pCtx.putImageData(imgData, 0, 0);
        ctx.drawImage(patchCanvas, box.imageX, box.imageY, box.imageWidth, box.imageHeight);
      }
    } else if (resampledSubjectImage) {
      ctx.drawImage(resampledSubjectImage, box.imageX, box.imageY, box.imageWidth, box.imageHeight);
    } else {
      ctx.imageSmoothingEnabled = shouldSmooth;
      ctx.imageSmoothingQuality = shouldSmooth ? 'high' : 'low';
      ctx.drawImage(
        srcImg,
        safeCrop.x * srcW,
        safeCrop.y * srcH,
        safeCrop.w * srcW,
        safeCrop.h * srcH,
        box.imageX,
        box.imageY,
        box.imageWidth,
        box.imageHeight
      );
    }

    // Soft bottom edge dissolve for ultra-tall captures capped to top hero viewport or manual bottomFade
    if (fadeAmount > 0.01) {
      const clampedFade = Math.max(0.05, Math.min(0.5, fadeAmount));
      const fadeY0 = box.screenY + box.screenHeight * (1 - clampedFade);
      const { r, g, b } = hexToRgb(autoTopHex || '#FFFFFF');
      const fadeGrad = ctx.createLinearGradient(0, fadeY0, 0, box.screenY + box.screenHeight);
      fadeGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
      fadeGrad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.72)`);
      fadeGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 1)`);
      ctx.fillStyle = fadeGrad;
      ctx.fillRect(box.screenX, fadeY0, box.screenWidth, box.screenY + box.screenHeight - fadeY0);
    }

    if (subject.progressiveBlur && subject.progressiveBlur !== 'none') {
      drawProgressiveEdgeBlur(
        ctx,
        srcImg,
        srcW,
        srcH,
        safeCrop,
        box,
        subject.progressiveBlur,
        subject.progressiveBlurRadius ?? 10
      );
    }

    drawSpotlightDimmer(ctx, box, spotlights);
    ctx.restore();

    const loupes = doc.layers.filter(
      (l): l is Extract<AnnotationLayer, { type: 'loupe' }> => l.type === 'loupe' && l.visible
    );
    drawZoomLoupeLayer(ctx, srcImg, srcW, srcH, safeCrop, box, loupes);
  }

  drawDeviceForegroundOverlay(ctx, subject, box);
  ctx.restore();
}

/**
 * Executes the complete 5-stage Canvas 2D scene composition at logical coordinates scaled by `options.scale`.
 * Returns resolved layout bounds (`box` and `multiBoxes`) so DOM overlays and click hit-testing stay synced.
 */
export function renderScene(
  ctx: CanvasRenderingContext2D,
  doc: StudioDocumentState,
  assets: Map<string, LoadedAssetEntry>,
  options: RenderSceneOptions = {}
): { box: SubjectRenderBox; multiBoxes: SubjectRenderBox[] } {
  const {
    scale = 1,
    fastMode = false,
    customWallpaper = null,
    webglTiltHook,
    motionTransform,
  } = options;

  const baseSubject = doc.subjects[0]!;
  const resolved = resolveModeSubjectSurface(doc, baseSubject, options);
  const normalizedBase = resolved.subject;
  const activeSubject: MockupSubject = motionTransform
    ? {
        ...normalizedBase,
        position: {
          x: normalizedBase.position.x + (motionTransform.dx ?? 0),
          y: normalizedBase.position.y + (motionTransform.dy ?? 0),
          scale: normalizedBase.position.scale * (motionTransform.scaleMult ?? 1),
        },
        tiltX: normalizedBase.tiltX + (motionTransform.tiltXDelta ?? 0),
        tiltY: normalizedBase.tiltY + (motionTransform.tiltYDelta ?? 0),
      }
    : normalizedBase;

  const box = computeSubjectLayout(activeSubject, doc, scale);
  const forceTransparent = doc.exportPrefs.transparentBackground && !doc.exportPrefs.noAlpha24Bit;

  ctx.save();
  ctx.scale(scale, scale);

  // 1. Paint master background layer
  drawBackdrop(ctx, box.canvasWidth, box.canvasHeight, doc.background, customWallpaper, forceTransparent);

  // 1.5 Optional integrated poster headline band (auto-contrasted against backdrop luminance)
  if (doc.header?.enabled) {
    drawHeaderOverlay(ctx, doc, box);
  }

  // 2. Render below-frame tucked layers (arrows/shapes/headlines sitting behind mockup)
  for (const layer of doc.layers) {
    if (layer.zPlacement === 'below') {
      drawAnnotationLayer(ctx, layer, box, assets);
    }
  }

  // 3. Multi-screen layout or single framed subject (plus optional on-demand WebGL2 3D tilt!)
  const multiBoxes: SubjectRenderBox[] = [box];
  if (doc.mode === 'multi' && doc.subjects.length > 1) {
    // Lazy-imported parametric multi-layout rects computed inside Canvas when multiple subjects loaded
    renderMultiSubjectsFallback(ctx, doc, box, assets, options, multiBoxes);
  } else if (
    (activeSubject.tiltX !== 0 || activeSubject.tiltY !== 0) &&
    webglTiltHook &&
    typeof document !== 'undefined'
  ) {
    // Render ONLY the tight frame bounds supersampled cleanly so WebGL2 uses 100% UV resolution
    // and keeps the 3D tilted device at its true proportional scale relative to non-tilted layouts.
    const padPx = 12;
    const tightW = box.frameWidth + padPx * 2;
    const tightH = box.frameHeight + padPx * 2;
    const ss = Math.min(2.2, Math.max(1.25, scale * 1.25));
    const flatCanvas = document.createElement('canvas');
    flatCanvas.width = Math.max(16, Math.round(tightW * ss));
    flatCanvas.height = Math.max(16, Math.round(tightH * ss));
    const fCtx = flatCanvas.getContext('2d');
    if (fCtx) {
      fCtx.scale(ss, ss);
      fCtx.translate(-(box.frameX - padPx), -(box.frameY - padPx));
      drawSingleFramedSubject(
        fCtx,
        { ...activeSubject, tiltX: 0, tiltY: 0, rotationDeg: 0, screenGlare: 0 },
        {
          ...doc,
          shadow: { ...doc.shadow, preset: 'none' },
          layers: [],
        },
        box,
        assets,
        options
      );
      const glOut = webglTiltHook(flatCanvas, activeSubject, doc.background.meshBaseColor, doc.shadow);
      if (glOut) {
        const destW = tightW * WEBGL_TILT_HEADROOM;
        const destH = tightH * WEBGL_TILT_HEADROOM;
        const destX = box.frameX + box.frameWidth / 2 - destW / 2;
        const destY = box.frameY + box.frameHeight / 2 - destH / 2;
        ctx.drawImage(glOut, destX, destY, destW, destH);
      } else {
        drawSingleFramedSubject(ctx, activeSubject, doc, box, assets, options);
      }
    }
  } else {
    drawSingleFramedSubject(ctx, activeSubject, doc, box, assets, options);
  }

  // 3.5 Optional Soft Floor Mirror Reflection beneath single flat mockup when space permits
  if (
    doc.background.floorReflection &&
    !forceTransparent &&
    doc.mode !== 'multi' &&
    activeSubject.tiltX === 0 &&
    activeSubject.tiltY === 0 &&
    typeof document !== 'undefined'
  ) {
    drawFloorReflection(ctx, activeSubject, doc, box, assets, options);
  }

  // 4. Render above-frame annotations cleanly (supporting staggered sequential Motion reveal)
  const aboveLayers = doc.layers.filter((l) => l.zPlacement !== 'below' && l.visible);
  const annProg = motionTransform?.annotationProgress;
  aboveLayers.forEach((layer, lIdx) => {
    if (typeof annProg === 'number') {
      const start = (lIdx / Math.max(1, aboveLayers.length)) * 0.65;
      const alpha = Math.max(0, Math.min(1, (annProg - start) / 0.35));
      if (alpha <= 0.01) return;
      ctx.save();
      ctx.globalAlpha *= alpha;
      drawAnnotationLayer(ctx, layer, box, assets);
      ctx.restore();
    } else {
      drawAnnotationLayer(ctx, layer, box, assets);
    }
  });

  // 5. Optional opt-in bottom-right corner signature (custom Brand Kit handle or default credit)
  if (doc.canvas.optInWatermark) {
    const signature = doc.canvas.brandSignature?.trim() || 'distridash.com/tools';
    ctx.save();
    ctx.font = '600 12px Inter, sans-serif';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(signature, box.canvasWidth - 16, box.canvasHeight - 12);
    ctx.restore();
  }

  ctx.restore();
  void fastMode;
  return { box, multiBoxes };
}

/**
 * Pure word-wrapping helper dividing `text` cleanly into lines that fit `maxWidth`
 * according to the supplied text measurement callback.
 */
export function wrapCanvasTextLines(
  measureWidth: (text: string) => number,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current || measureWidth(candidate) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        return lines;
      }
      current = word;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

/**
 * Selects high-contrast ink tokens (`headlineColor`, `subtitleColor`, `pillBg`, `pillText`)
 * based on explicit `colorMode` or WCAG relative luminance of `doc.background.meshBaseColor`.
 */
export function resolveHeaderInkColors(doc: StudioDocumentState): {
  isLightBackdrop: boolean;
  headlineColor: string;
  subtitleColor: string;
  pillBg: string;
  pillBorder: string;
  pillText: string;
} {
  let isLightBackdrop = false;
  if (doc.header?.colorMode === 'dark') {
    isLightBackdrop = true;
  } else if (doc.header?.colorMode === 'light') {
    isLightBackdrop = false;
  } else {
    const baseHex =
      doc.background.mode === 'linear'
        ? doc.background.linearStops[0]?.color ?? doc.background.meshBaseColor
        : doc.background.mode === 'solid' || doc.background.mode === 'pattern'
          ? doc.background.solidColor
          : doc.background.meshBaseColor;
    const rgb = hexToRgb(baseHex);
    const lum = relativeLuminance(rgb.r, rgb.g, rgb.b);
    isLightBackdrop = lum > 0.44;
  }

  return isLightBackdrop
    ? {
        isLightBackdrop: true,
        headlineColor: '#09090B',
        subtitleColor: '#3F3F46',
        pillBg: 'rgba(15, 23, 42, 0.08)',
        pillBorder: 'rgba(15, 23, 42, 0.14)',
        pillText: '#1E293B',
      }
    : {
        isLightBackdrop: false,
        headlineColor: '#FFFFFF',
        subtitleColor: 'rgba(228, 228, 231, 0.84)',
        pillBg: 'rgba(255, 255, 255, 0.12)',
        pillBorder: 'rgba(255, 255, 255, 0.22)',
        pillText: '#E4E4E7',
      };
}

/**
 * Draws integrated poster typography (`eyebrow`, `headline`, `subtitle`) inside the header
 * band reserved by `computeHeaderReservedBand()`, vertically centered inside `'split-left'`
 * or cleanly aligned along top/bottom poster bands.
 */
function drawHeaderOverlay(
  ctx: CanvasRenderingContext2D,
  doc: StudioDocumentState,
  box: SubjectRenderBox
): void {
  const header = doc.header;
  if (!header?.enabled) return;
  const band = computeHeaderReservedBand(
    header,
    box.canvasWidth,
    box.canvasHeight,
    doc.canvas.presetId === 'auto'
  );
  if (!band.textRect) return;

  const { x, y, width, height } = band.textRect;
  const fScale = Math.max(0.75, Math.min(1.45, header.fontScale || 1));
  const palette = resolveHeaderInkColors(doc);
  const align = header.layout === 'split-left' ? 'left' : header.align;
  const anchorX = align === 'center' ? x + width / 2 : x;

  const headFontSize = Math.round((header.layout === 'split-left' ? 38 : 34) * fScale);
  const subFontSize = Math.round(16 * fScale);
  const eyebrowText = header.eyebrow.trim();
  const headlineText = header.headline.trim();
  const subtitleText = header.subtitle.trim();

  ctx.save();
  ctx.font = `800 ${headFontSize}px Inter, system-ui, sans-serif`;
  const headLines = headlineText ? wrapCanvasTextLines((t) => ctx.measureText(t).width, headlineText, width, 3) : [];
  ctx.font = `500 ${subFontSize}px Inter, system-ui, sans-serif`;
  const subLines = subtitleText ? wrapCanvasTextLines((t) => ctx.measureText(t).width, subtitleText, width, 2) : [];

  const eyebrowH = eyebrowText ? Math.round(24 * fScale) : 0;
  const headBlockH = headLines.length * Math.round(headFontSize * 1.15);
  const subBlockH = subLines.length * Math.round(subFontSize * 1.35);
  const gap1 = eyebrowText && (headLines.length > 0 || subLines.length > 0) ? 10 : 0;
  const gap2 = headLines.length > 0 && subLines.length > 0 ? 8 : 0;
  const totalH = eyebrowH + gap1 + headBlockH + gap2 + subBlockH;

  let cursorY =
    header.layout === 'split-left'
      ? y + Math.max(0, (height - totalH) / 2)
      : y + Math.max(0, (height - totalH) / 2);

  if (eyebrowText) {
    ctx.font = `700 ${Math.round(11 * fScale)}px Inter, system-ui, sans-serif`;
    const pillPadX = Math.round(11 * fScale);
    const pillW = Math.min(width, ctx.measureText(eyebrowText.toUpperCase()).width + pillPadX * 2);
    const pillX = align === 'center' ? anchorX - pillW / 2 : anchorX;
    ctx.beginPath();
    traceSquircleRect(ctx, pillX, cursorY, pillW, eyebrowH, eyebrowH / 2, 0.3);
    ctx.fillStyle = palette.pillBg;
    ctx.fill();
    ctx.strokeStyle = palette.pillBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = palette.pillText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(eyebrowText.toUpperCase(), pillX + pillW / 2, cursorY + eyebrowH / 2 + 0.5);
    cursorY += eyebrowH + gap1;
  }

  if (headLines.length > 0) {
    ctx.font = `800 ${headFontSize}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = palette.headlineColor;
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    const lineStep = Math.round(headFontSize * 1.15);
    for (let i = 0; i < headLines.length; i++) {
      ctx.fillText(headLines[i]!, anchorX, cursorY + i * lineStep);
    }
    cursorY += headBlockH + gap2;
  }

  if (subLines.length > 0) {
    ctx.font = `500 ${subFontSize}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = palette.subtitleColor;
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    const subStep = Math.round(subFontSize * 1.35);
    for (let i = 0; i < subLines.length; i++) {
      ctx.fillText(subLines[i]!, anchorX, cursorY + i * subStep);
    }
  }

  ctx.restore();
}

/**
 * Renders a vertically inverted soft mirror reflection onto an isolated scratch canvas,
 * fades its opacity smoothly downward via `destination-in`, and paints it under the mockup bottom.
 */
function drawFloorReflection(
  ctx: CanvasRenderingContext2D,
  subject: MockupSubject,
  doc: StudioDocumentState,
  box: SubjectRenderBox,
  assets: Map<string, LoadedAssetEntry>,
  options: RenderSceneOptions
): void {
  const bottomRoom = box.canvasHeight - (box.frameY + box.frameHeight);
  if (bottomRoom < 12) return;
  const reflH = Math.min(Math.round(box.frameHeight * 0.36), Math.max(24, bottomRoom - 4));
  const w = Math.max(1, Math.round(box.canvasWidth));
  const h = Math.max(1, Math.round(reflH));

  const scratch = document.createElement('canvas');
  scratch.width = w;
  scratch.height = h;
  const sCtx = scratch.getContext('2d');
  if (!sCtx) return;

  sCtx.save();
  // Flip vertically around the bottom edge of the frame (`y = frameY + frameHeight`)
  sCtx.translate(0, box.frameY + box.frameHeight);
  sCtx.scale(1, -1);
  drawSingleFramedSubject(
    sCtx,
    subject,
    { ...doc, shadow: { ...doc.shadow, preset: 'none' } },
    box,
    assets,
    options
  );
  sCtx.restore();

  // Apply smooth vertical fade-to-zero gradient cleanly on isolated scratch buffer
  sCtx.globalCompositeOperation = 'destination-in';
  const fade = sCtx.createLinearGradient(0, 0, 0, h);
  fade.addColorStop(0, 'rgba(0, 0, 0, 0.28)');
  fade.addColorStop(0.65, 'rgba(0, 0, 0, 0.08)');
  fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sCtx.fillStyle = fade;
  sCtx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.drawImage(scratch, 0, box.frameY + box.frameHeight + 3);
  ctx.restore();
}

/** Slot geometry descriptor resolved by `computeMultiSlotSpecs` for multi-screen rendering & testing. */
export interface MultiSlotRectSpec {
  index: number;
  slotX: number;
  slotY: number;
  slotW: number;
  slotH: number;
  rotateDelta: number;
  /** Painter stacking order (`higher` draws later in front of siblings). */
  z: number;
}

/**
 * Pure parametric multi-screen slot geometry covering all 9 ShotCandy & Bento presets:
 * `side-by-side`, `overlap`, `hero`, `cascade`, `before-after`, `fan`, `bento`, `desktop-mobile`, `panorama`.
 */
export function computeMultiSlotSpecs(
  layoutId: StudioDocumentState['multiLayout'],
  count: number,
  availX: number,
  availY: number,
  availW: number,
  availH: number,
  params: StudioDocumentState['multiParams'] = {
    spacing: 0.38,
    overlap: 0.38,
    angleDeg: -26,
    spread: 0.55,
  }
): MultiSlotRectSpec[] {
  const safeCount = Math.max(1, count);
  const gap = Math.round(12 + (params.spacing ?? 0.38) * 32);
  const specs: MultiSlotRectSpec[] = [];

  for (let idx = 0; idx < safeCount; idx++) {
    let slotX = availX;
    let slotY = availY;
    let slotW = availW;
    let slotH = availH;
    let rotateDelta = 0;
    let z = idx;

    if (layoutId === 'before-after' && safeCount >= 2) {
      const halfW = (availW - gap) / 2;
      slotX = idx % 2 === 0 ? availX : availX + halfW + gap;
      slotW = halfW;
      slotH = availH;
      z = idx;
    } else if (layoutId === 'overlap' && safeCount >= 2) {
      // ShotCandy Overlap: front centerpiece (idx 0) at z=10, offset back card behind along angle
      const rad = ((params.angleDeg ?? -26) * Math.PI) / 180;
      const ov = Math.max(0.1, Math.min(0.85, params.overlap ?? 0.38));
      const baseW = availW * 0.68;
      const baseH = availH * 0.78;
      if (idx === 0) {
        slotW = baseW;
        slotH = baseH;
        slotX = availX + availW * 0.38 - baseW * 0.45;
        slotY = availY + availH * 0.52 - baseH * 0.5;
        z = 10;
      } else {
        const backScale = 0.88;
        slotW = baseW * backScale;
        slotH = baseH * backScale;
        const shift = (1 - ov) * Math.min(availW * 0.45, availH * 0.45) + 40;
        slotX = availX + availW * 0.56 - slotW * 0.5 + Math.cos(rad) * shift * idx;
        slotY = availY + availH * 0.46 - slotH * 0.5 + Math.sin(rad) * shift * idx;
        z = 5 - idx;
      }
    } else if (layoutId === 'hero') {
      // ShotCandy Hero: large central screen up front, left/right smaller companions flanking behind
      const heroW = availW * 0.62;
      const heroH = availH * 0.9;
      if (idx === 0) {
        slotW = heroW;
        slotH = heroH;
        slotX = availX + (availW - heroW) / 2;
        slotY = availY + (availH - heroH) / 2;
        z = 10;
      } else {
        const sideRatio = 0.56 + 0.16 * (params.spacing ?? 0.38);
        slotW = heroW * sideRatio;
        slotH = heroH * sideRatio;
        const dir = idx % 2 === 1 ? -1 : 1;
        const stepOut = availW * (0.28 + 0.12 * (params.spacing ?? 0.38));
        slotX = availX + availW / 2 - slotW / 2 + dir * stepOut;
        slotY = availY + (availH - slotH) / 2 + Math.floor((idx - 1) / 2) * 20;
        rotateDelta = dir * 4;
        z = 5 - idx;
      }
    } else if (layoutId === 'cascade') {
      // ShotCandy Cascade: diagonal staircase stepping away diagonally with front-most on top
      const rad = ((params.angleDeg ?? -26) * Math.PI) / 180;
      const stepFactor = Math.max(0.14, 1 - (params.overlap ?? 0.38) * 0.72);
      slotW = availW * 0.64;
      slotH = availH * 0.72;
      const stepDist = Math.min(availW, availH) * 0.22 * stepFactor;
      const totalSpanX = (safeCount - 1) * stepDist * Math.cos(rad);
      const totalSpanY = (safeCount - 1) * stepDist * Math.sin(rad);
      slotX = availX + (availW - slotW - Math.abs(totalSpanX)) / 2 - Math.min(0, totalSpanX) + idx * stepDist * Math.cos(rad);
      slotY = availY + (availH - slotH - Math.abs(totalSpanY)) / 2 - Math.min(0, totalSpanY) + idx * stepDist * Math.sin(rad);
      z = safeCount - idx;
    } else if (layoutId === 'fan') {
      const spreadAmount = 0.4 + 0.6 * (params.spread ?? 0.55);
      const spread = idx - (safeCount - 1) / 2;
      slotW = availW * 0.52;
      slotH = availH * 0.74;
      slotX = availX + availW / 2 - slotW / 2 + spread * (availW * 0.14 * spreadAmount);
      slotY = availY + availH / 2 - slotH / 2 + Math.abs(spread) * 20;
      rotateDelta = spread * 7 * spreadAmount;
      z = 10 - Math.abs(spread) * 2 - idx * 0.01;
    } else if (layoutId === 'bento') {
      if (idx === 0) {
        slotW = availW * 0.58 - gap / 2;
        slotH = availH;
        slotX = availX;
        slotY = availY;
      } else {
        const rightCount = safeCount - 1;
        const rowH = (availH - gap * (rightCount - 1)) / rightCount;
        slotW = availW * 0.42 - gap / 2;
        slotH = rowH;
        slotX = availX + availW * 0.58 + gap / 2;
        slotY = availY + (idx - 1) * (rowH + gap);
      }
      z = idx;
    } else if (layoutId === 'desktop-mobile') {
      if (idx === 0) {
        slotW = availW * 0.8;
        slotH = availH * 0.88;
        slotX = availX;
        slotY = availY;
        z = 1;
      } else {
        slotW = availW * 0.28;
        slotH = availH * 0.75;
        slotX = availX + availW - slotW;
        slotY = availY + availH - slotH;
        z = 2 + idx;
      }
    } else if (layoutId === 'panorama') {
      slotW = (availW - gap * (safeCount - 1)) / safeCount;
      slotH = availH;
      slotX = availX + idx * (slotW + gap);
      slotY = availY;
      z = idx;
    } else {
      // Balanced Side-by-Side row / grid
      const cols = safeCount <= 3 ? safeCount : Math.ceil(safeCount / 2);
      const rows = Math.ceil(safeCount / cols);
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      slotW = (availW - gap * (cols - 1)) / cols;
      slotH = (availH - gap * (rows - 1)) / rows;
      slotX = availX + c * (slotW + gap);
      slotY = availY + r * (slotH + gap);
      z = idx;
    }

    specs.push({ index: idx, slotX, slotY, slotW, slotH, rotateDelta, z });
  }

  return specs;
}

/**
 * Multi-subject parametric compositor supporting all 9 arrangement presets (`side-by-side`,
 * `overlap`, `hero`, `cascade`, `before-after`, `fan`, `bento`, `desktop-mobile`, `panorama`).
 * Sorts computed slot specs back-to-front (`z` ascending) so overlapping screenshots stack accurately.
 */
function renderMultiSubjectsFallback(
  ctx: CanvasRenderingContext2D,
  doc: StudioDocumentState,
  masterBox: SubjectRenderBox,
  assets: Map<string, LoadedAssetEntry>,
  options: RenderSceneOptions,
  outBoxes: SubjectRenderBox[]
): void {
  const subs =
    doc.multiLayout === 'before-after' ? doc.subjects.slice(0, 2) : doc.subjects.slice(0, 6);
  const count = subs.length;
  const headerBand = computeHeaderReservedBand(
    doc.header,
    masterBox.canvasWidth,
    masterBox.canvasHeight,
    doc.canvas.presetId === 'auto'
  );
  const pad = Math.max(16, doc.canvas.padding);
  const availX = pad + headerBand.leftReserve;
  const availY = pad + headerBand.topReserve;
  const availW = Math.max(120, masterBox.canvasWidth - headerBand.leftReserve - pad * 2);
  const availH = Math.max(120, masterBox.canvasHeight - headerBand.topReserve - headerBand.bottomReserve - pad * 2);

  const rawSpecs = computeMultiSlotSpecs(
    doc.multiLayout,
    count,
    availX,
    availY,
    availW,
    availH,
    doc.multiParams
  );

  // Paint in back-to-front painter order (`z` ascending) while recording outBoxes by original subject index
  const paintOrder = [...rawSpecs].sort((a, b) => a.z - b.z || a.index - b.index);
  const computedByIndex = new Array<SubjectRenderBox>(count);

  paintOrder.forEach((spec) => {
    const idx = spec.index;
    const sub = subs[idx]!;
    const { slotX, slotY, slotW, slotH } = spec;
    const rot = sub.rotationDeg + spec.rotateDelta;
    const isDevice = isHardwareDeviceFrame(sub.frameStyle);
    const devSpec = isDevice ? DEVICE_FRAME_SPECS[sub.frameStyle] : undefined;

    let slotBox: SubjectRenderBox;
    if (devSpec && sub.frameStyle !== 'device-generic') {
      const fAspect = devSpec.frameAspect;
      const fitH = Math.min(slotH, slotW / fAspect);
      const fw = fitH * fAspect;
      const fh = fitH;
      const fx = slotX + (slotW - fw) / 2;
      const fy = slotY + (slotH - fh) / 2;
      const sx = fx + devSpec.normalizedScreenRect.x * fw;
      const sy = fy + devSpec.normalizedScreenRect.y * fh;
      const sw = devSpec.normalizedScreenRect.w * fw;
      const sh = devSpec.normalizedScreenRect.h * fh;
      const imgFit = Math.min(sw / sub.naturalWidth, sh / sub.naturalHeight);
      const iw = sub.naturalWidth * imgFit;
      const ih = sub.naturalHeight * imgFit;
      const ix = sx + (sw - iw) / 2;
      const iy = sy + (sh - ih) / 2;
      slotBox = {
        ...masterBox,
        frameX: fx,
        frameY: fy,
        frameWidth: fw,
        frameHeight: fh,
        titleBarHeight: 0,
        screenX: sx,
        screenY: sy,
        screenWidth: sw,
        screenHeight: sh,
        imageX: ix,
        imageY: iy,
        imageWidth: iw,
        imageHeight: ih,
        insetTop: 0,
        insetRight: 0,
        insetBottom: 0,
        insetLeft: 0,
        outerRadius: Math.round(Math.min(fw, fh) * devSpec.outerCornerRatio),
        innerRadius: Math.round(Math.min(fw, fh) * devSpec.screenCornerRatio),
        isPixelExactEligible: false,
      };
    } else {
      const titleNat = sub.frameStyle === 'none' || sub.frameStyle === 'outline' || sub.frameStyle === 'design-canvas' ? 0 : 38;
      const fit = Math.min(slotW / sub.naturalWidth, slotH / (sub.naturalHeight + titleNat));
      const iw = sub.naturalWidth * fit;
      const ih = sub.naturalHeight * fit;
      const titleH = titleNat * fit;
      const fx = slotX + (slotW - iw) / 2;
      const fy = slotY + (slotH - (ih + titleH)) / 2;
      slotBox = {
        ...masterBox,
        frameX: fx,
        frameY: fy,
        frameWidth: iw,
        frameHeight: ih + titleH,
        titleBarHeight: titleH,
        screenX: fx,
        screenY: fy + titleH,
        screenWidth: iw,
        screenHeight: ih,
        imageX: fx,
        imageY: fy + titleH,
        imageWidth: iw,
        imageHeight: ih,
        insetTop: 0,
        insetRight: 0,
        insetBottom: 0,
        insetLeft: 0,
        outerRadius: sub.outerRadius,
        innerRadius: sub.outerRadius,
        isPixelExactEligible: false,
      };
    }

    computedByIndex[idx] = slotBox;
    drawSingleFramedSubject(
      ctx,
      { ...sub, rotationDeg: rot },
      { ...doc, layers: [] },
      slotBox,
      assets,
      options
    );

    if (doc.multiLayout === 'before-after' && idx < 2) {
      drawComparisonBadgePill(
        ctx,
        idx === 0 ? 'BEFORE' : 'AFTER',
        slotBox.frameX + 14,
        Math.max(availY + 2, slotBox.frameY - 28),
        idx === 1
      );
    }
  });

  outBoxes.length = 0;
  for (const boxItem of computedByIndex) {
    if (boxItem) outBoxes.push(boxItem);
  }

  // Render crisp vertical comparison split divider between Before and After frames
  if (doc.multiLayout === 'before-after' && count >= 2) {
    const midX = availX + availW / 2;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(midX, availY);
    ctx.lineTo(midX, availY + availH);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Paints crisp `BEFORE` / `AFTER` comparison pill badges anchored smoothly onto `before-after` slots.
 */
function drawComparisonBadgePill(
  ctx: CanvasRenderingContext2D,
  label: string,
  x: number,
  y: number,
  isAfter: boolean
): void {
  ctx.save();
  ctx.font = '700 11px Inter, sans-serif';
  const w = ctx.measureText(label).width + 20;
  const h = 22;
  ctx.beginPath();
  traceSquircleRect(ctx, x, y, w, h, 11, 0.3);
  ctx.fillStyle = isAfter ? '#10B981' : '#27272A';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 0.5);
  ctx.restore();
}

export { computeBezierMidpoint };
