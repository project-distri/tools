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
import { analyzeImageSource } from './analysis';
import { drawBackdrop } from './backgrounds';
import { drawDeviceForegroundOverlay, drawWindowAndDeviceShell } from './frames';
import {
  clampCrop,
  computeBezierMidpoint,
  computeChordBezierControl,
  computeSubjectLayout,
  traceSquircleRect,
  type SubjectRenderBox,
} from './geometry';
import {
  applyIrreversibleRedactionToImageData,
  drawSpotlightDimmer,
  drawZoomLoupeLayer,
} from './redaction';
import { drawSixLayerShadow } from './shadows';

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
  customWallpaper?: CanvasImageSource | null;
  webglTiltHook?: WebglTiltHook;
  motionTransform?: {
    dx?: number;
    dy?: number;
    scaleMult?: number;
    tiltXDelta?: number;
    tiltYDelta?: number;
  };
}

/**
 * Paints a single normalized `0..1` annotation overlay (`arrow`, `rect`, `ellipse`, `step-badge`,
 * `text`, or `image`) mapped relative to the primary subject's inner screenshot `refBox`.
 * Stroke widths and font sizes scale smoothly with `refScale` so annotations look consistent across 1x–3x.
 */
function drawAnnotationLayer(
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
  }
}

/**
 * Renders one framed mockup subject inside `box`:
 * shadow stack -> window/hardware chrome -> squircle screen clip -> screenshot/code/video bitmap ->
 * pixel-level irreversible redactions (when active) -> spotlight dimmer -> zoom loupes -> glare/notch overlay.
 */
export function drawSingleFramedSubject(
  ctx: CanvasRenderingContext2D,
  subject: MockupSubject,
  doc: StudioDocumentState,
  box: SubjectRenderBox,
  assets: Map<string, LoadedAssetEntry>,
  options: RenderSceneOptions = {}
): void {
  const { fastMode = false, resampledSubjectImage, codeCanvas } = options;
  const asset = assets.get(subject.assetId);
  const srcImg = doc.mode === 'code' && codeCanvas ? codeCanvas : asset?.source;
  const srcW =
    doc.mode === 'code' && codeCanvas
      ? ((codeCanvas as HTMLCanvasElement).width || subject.naturalWidth)
      : (asset?.width ?? subject.naturalWidth);
  const srcH =
    doc.mode === 'code' && codeCanvas
      ? ((codeCanvas as HTMLCanvasElement).height || subject.naturalHeight)
      : (asset?.height ?? subject.naturalHeight);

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
    const safeCrop = clampCrop(subject.crop);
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
          pCtx.imageSmoothingEnabled = !box.isPixelExactEligible;
          pCtx.imageSmoothingQuality = 'high';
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
      ctx.imageSmoothingEnabled = !box.isPixelExactEligible;
      ctx.imageSmoothingQuality = 'high';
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
  const codeCanvasEl =
    doc.mode === 'code' && options.codeCanvas ? (options.codeCanvas as HTMLCanvasElement) : null;
  const normalizedBase = codeCanvasEl
    ? {
        ...baseSubject,
        naturalWidth: Math.max(16, codeCanvasEl.width),
        naturalHeight: Math.max(16, codeCanvasEl.height),
        crop: { x: 0, y: 0, w: 1, h: 1 },
      }
    : baseSubject;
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
    const flatCanvas = document.createElement('canvas');
    flatCanvas.width = Math.max(1, Math.round(box.canvasWidth * scale));
    flatCanvas.height = Math.max(1, Math.round(box.canvasHeight * scale));
    const fCtx = flatCanvas.getContext('2d');
    if (fCtx) {
      fCtx.scale(scale, scale);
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
        ctx.drawImage(glOut, 0, 0, box.canvasWidth, box.canvasHeight);
      } else {
        drawSingleFramedSubject(ctx, activeSubject, doc, box, assets, options);
      }
    }
  } else {
    drawSingleFramedSubject(ctx, activeSubject, doc, box, assets, options);
  }

  // 4. Render above-frame annotations in strict layer stacking order
  for (const layer of doc.layers) {
    if (layer.zPlacement !== 'below') {
      drawAnnotationLayer(ctx, layer, box, assets);
    }
  }

  // 5. Optional opt-in bottom-right watermark (strictly off by default)
  if (doc.canvas.optInWatermark) {
    ctx.save();
    ctx.font = '600 12px Inter, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('distridash.com/tools', box.canvasWidth - 16, box.canvasHeight - 12);
    ctx.restore();
  }

  ctx.restore();
  void fastMode;
  return { box, multiBoxes };
}

/**
 * Computes parametric bounding boxes and renders 2–6 screenshots simultaneously across Multi-Screen
 * presets (`before-after`, `fan`, `bento`, `desktop-mobile`, `side-by-side`, `store-panorama`).
 * Hardware device presets scale proportionally inside each slot while chrome windows derive titlebar height.
 */
function renderMultiSubjectsFallback(
  ctx: CanvasRenderingContext2D,
  doc: StudioDocumentState,
  masterBox: SubjectRenderBox,
  assets: Map<string, LoadedAssetEntry>,
  options: RenderSceneOptions,
  outBoxes: SubjectRenderBox[]
): void {
  const subs = doc.subjects.slice(0, 6);
  const count = subs.length;
  const pad = Math.max(16, doc.canvas.padding);
  const availW = Math.max(120, masterBox.canvasWidth - pad * 2);
  const availH = Math.max(120, masterBox.canvasHeight - pad * 2);
  const gap = 24;

  outBoxes.length = 0;

  subs.forEach((sub, idx) => {
    let slotX = pad;
    let slotY = pad;
    let slotW = availW;
    let slotH = availH;
    let rot = sub.rotationDeg;

    if (doc.multiLayout === 'before-after' && count >= 2) {
      const halfW = (availW - gap) / 2;
      slotX = idx % 2 === 0 ? pad : pad + halfW + gap;
      slotW = halfW;
      slotH = availH;
    } else if (doc.multiLayout === 'fan') {
      const spread = (idx - (count - 1) / 2);
      slotW = availW * 0.52;
      slotH = availH * 0.72;
      slotX = masterBox.canvasWidth / 2 - slotW / 2 + spread * (availW * 0.14);
      slotY = masterBox.canvasHeight / 2 - slotH / 2 + Math.abs(spread) * 18;
      rot = spread * 6;
    } else if (doc.multiLayout === 'bento') {
      if (idx === 0) {
        slotW = availW * 0.58 - gap / 2;
        slotH = availH;
        slotX = pad;
        slotY = pad;
      } else {
        const rightCount = count - 1;
        const rowH = (availH - gap * (rightCount - 1)) / rightCount;
        slotW = availW * 0.42 - gap / 2;
        slotH = rowH;
        slotX = pad + availW * 0.58 + gap / 2;
        slotY = pad + (idx - 1) * (rowH + gap);
      }
    } else if (doc.multiLayout === 'desktop-mobile') {
      if (idx === 0) {
        slotW = availW * 0.8;
        slotH = availH * 0.88;
        slotX = pad;
        slotY = pad;
      } else {
        slotW = availW * 0.28;
        slotH = availH * 0.75;
        slotX = pad + availW - slotW;
        slotY = pad + availH - slotH;
      }
    } else {
      // Side-by-Side or Store Panorama
      const cols = count <= 3 ? count : Math.ceil(count / 2);
      const rows = Math.ceil(count / cols);
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      slotW = (availW - gap * (cols - 1)) / cols;
      slotH = (availH - gap * (rows - 1)) / rows;
      slotX = pad + c * (slotW + gap);
      slotY = pad + r * (slotH + gap);
    }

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
      const titleNat = sub.frameStyle === 'none' || sub.frameStyle === 'outline' ? 0 : 38;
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

    outBoxes.push(slotBox);
    drawSingleFramedSubject(
      ctx,
      { ...sub, rotationDeg: rot },
      { ...doc, layers: [] },
      slotBox,
      assets,
      options
    );
  });
}

export { computeBezierMidpoint };
