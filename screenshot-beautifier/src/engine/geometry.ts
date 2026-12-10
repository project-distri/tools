import type {
  FrameStyle,
  MockupSubject,
  StudioDocumentState,
} from '../types/studio';
import { DEVICE_FRAME_SPECS, isHardwareDeviceFrame } from '../state/presets/devices';
import { findPlatformPreset } from '../state/presets/platforms';

export interface SubjectRenderBox {
  canvasWidth: number;
  canvasHeight: number;
  frameX: number;
  frameY: number;
  frameWidth: number;
  frameHeight: number;
  titleBarHeight: number;
  screenX: number;
  screenY: number;
  screenWidth: number;
  screenHeight: number;
  imageX: number;
  imageY: number;
  imageWidth: number;
  imageHeight: number;
  outerRadius: number;
  innerRadius: number;
  insetTop: number;
  insetRight: number;
  insetBottom: number;
  insetLeft: number;
  isPixelExactEligible: boolean;
}

export function computeConcentricRadius(
  outerRadius: number,
  inset: number,
  borderWidth = 0
): number {
  if (outerRadius <= 0) return 0;
  const reduced = outerRadius - (inset + borderWidth);
  if (reduced <= 0) return 0;
  return Math.round(reduced);
}

/**
 * Traces a continuous-curvature Squircle or classic rounded rectangle onto Canvas 2D / Path2D.
 */
export function traceSquircleRect(
  ctx: CanvasRenderingContext2D | Path2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radii: number | [number, number, number, number],
  smoothing = 0
): void {
  const [tl, tr, br, bl] = typeof radii === 'number' ? [radii, radii, radii, radii] : radii;
  const maxR = Math.min(w, h) / 2;
  const rTL = Math.max(0, Math.min(maxR, tl));
  const rTR = Math.max(0, Math.min(maxR, tr));
  const rBR = Math.max(0, Math.min(maxR, br));
  const rBL = Math.max(0, Math.min(maxR, bl));

  const s = Math.max(0, Math.min(0.6, smoothing));
  // Cubic bezier kappa (0.55228) stretches smoothly toward continuous Apple superellipse at 60%
  const k = 0.55228 + s * 0.65;
  const shoulder = 1 + s * 0.45;

  ctx.moveTo(x + rTL * shoulder, y);
  ctx.lineTo(x + w - rTR * shoulder, y);
  ctx.bezierCurveTo(
    x + w - rTR * (1 - k * 0.6),
    y,
    x + w,
    y + rTR * (1 - k * 0.6),
    x + w,
    y + rTR * shoulder
  );
  ctx.lineTo(x + w, y + h - rBR * shoulder);
  ctx.bezierCurveTo(
    x + w,
    y + h - rBR * (1 - k * 0.6),
    x + w - rBR * (1 - k * 0.6),
    y + h,
    x + w - rBR * shoulder,
    y + h
  );
  ctx.lineTo(x + rBL * shoulder, y + h);
  ctx.bezierCurveTo(
    x + rBL * (1 - k * 0.6),
    y + h,
    x,
    y + h - rBL * (1 - k * 0.6),
    x,
    y + h - rBL * shoulder
  );
  ctx.lineTo(x, y + rTL * shoulder);
  ctx.bezierCurveTo(
    x,
    y + rTL * (1 - k * 0.6),
    x + rTL * (1 - k * 0.6),
    y,
    x + rTL * shoulder,
    y
  );
  ctx.closePath();
}

export function getTitleBarHeight(subject: MockupSubject): number {
  const style: FrameStyle = subject.frameStyle;
  if (style === 'none' || style === 'outline' || isHardwareDeviceFrame(style)) {
    return 0;
  }
  if (style === 'windows11-light' || style === 'windows11-dark') {
    return subject.windowsSearchBar ? 48 : 32;
  }
  if (style === 'browser-full-light' || style === 'browser-full-dark') {
    return 66;
  }
  return 40;
}

export function clampCrop(crop: { x: number; y: number; w: number; h: number }) {
  const minSpan = 0.05;
  const w = Math.max(minSpan, Math.min(1, crop.w));
  const h = Math.max(minSpan, Math.min(1, crop.h));
  const x = Math.max(0, Math.min(1 - w, crop.x));
  const y = Math.max(0, Math.min(1 - h, crop.y));
  return { x, y, w, h };
}

export function computeChordBezierControl(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  curveOffset: number
): { cx: number; cy: number } {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const L = Math.hypot(vx, vy) || 1;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const nx = -vy / L;
  const ny = vx / L;
  return {
    cx: mx + curveOffset * L * nx,
    cy: my + curveOffset * L * ny,
  };
}

export function computeCurveOffsetFromControlPoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  controlX: number,
  controlY: number
): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const L = Math.hypot(vx, vy);
  if (L < 1e-6) return 0;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const nx = -vy / L;
  const ny = vx / L;
  return ((controlX - mx) * nx + (controlY - my) * ny) / L;
}

export function computeCurveOffsetFromMidpoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  midPointX: number,
  midPointY: number
): number {
  // Since B(0.5) = 0.25*P1 + 0.5*C + 0.25*P2 = 0.5*M + 0.5*C => C = 2*B(0.5) - M
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const cx = 2 * midPointX - mx;
  const cy = 2 * midPointY - my;
  return computeCurveOffsetFromControlPoint(x1, y1, x2, y2, cx, cy);
}

export function computeBezierMidpoint(
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number
): { mx: number; my: number } {
  return {
    mx: 0.25 * x1 + 0.5 * cx + 0.25 * x2,
    my: 0.25 * y1 + 0.5 * cy + 0.25 * y2,
  };
}

export function computeSubjectLayout(
  subject: MockupSubject,
  doc: StudioDocumentState,
  exportScale = 1
): SubjectRenderBox {
  const safeCrop = clampCrop(subject.crop);
  const croppedW = Math.max(16, Math.round(subject.naturalWidth * safeCrop.w));
  const croppedH = Math.max(16, Math.round(subject.naturalHeight * safeCrop.h));

  const titleBarH = getTitleBarHeight(subject);
  const isDevice = isHardwareDeviceFrame(subject.frameStyle);
  const deviceSpec = isDevice ? DEVICE_FRAME_SPECS[subject.frameStyle] : undefined;

  const bezelInset =
    subject.borderTreatment === 'light-glass' ||
    subject.borderTreatment === 'dark-glass' ||
    subject.borderTreatment === 'liquid'
      ? Math.max(14, subject.borderWidth * 8)
      : 0;

  const baseInsetTop = subject.inset.top + bezelInset;
  const baseInsetRight = subject.inset.right + bezelInset;
  const baseInsetBottom = subject.inset.bottom + bezelInset;
  const baseInsetLeft = subject.inset.left + bezelInset;

  let naturalFrameW = croppedW + baseInsetLeft + baseInsetRight;
  let naturalFrameH = croppedH + titleBarH + baseInsetTop + baseInsetBottom;

  if (deviceSpec) {
    if (subject.frameStyle === 'device-generic') {
      const bz = Math.max(4, subject.genericBezelWidth);
      naturalFrameW = croppedW + bz * 2;
      naturalFrameH = croppedH + bz * 2;
    } else {
      const screenAspect =
        (deviceSpec.frameAspect * deviceSpec.normalizedScreenRect.w) /
        deviceSpec.normalizedScreenRect.h;
      const baseScreenH = Math.max(croppedH, Math.round(croppedW / screenAspect));
      naturalFrameW = (baseScreenH * screenAspect) / deviceSpec.normalizedScreenRect.w;
      naturalFrameH = baseScreenH / deviceSpec.normalizedScreenRect.h;
    }
  }

  const preset = findPlatformPreset(doc.canvas.presetId);
  let canvasWidth = preset.width;
  let canvasHeight = preset.height;
  let fitScale = subject.position.scale;

  if (preset.id === 'auto' || canvasWidth <= 0 || canvasHeight <= 0) {
    const pad = Math.max(0, doc.canvas.padding);
    canvasWidth = Math.max(320, Math.round(naturalFrameW * subject.position.scale + pad * 2));
    canvasHeight = Math.max(240, Math.round(naturalFrameH * subject.position.scale + pad * 2));
  } else {
    const pad = Math.max(8, doc.canvas.padding);
    const availW = Math.max(80, canvasWidth - pad * 2);
    const availH = Math.max(80, canvasHeight - pad * 2);
    fitScale = Math.min(availW / naturalFrameW, availH / naturalFrameH) * subject.position.scale;
  }

  const frameWidth = naturalFrameW * fitScale;
  const frameHeight = naturalFrameH * fitScale;

  const freeX = Math.max(0, (canvasWidth - frameWidth) / 2);
  const freeY = Math.max(0, (canvasHeight - frameHeight) / 2);
  const cx = canvasWidth / 2 + Math.max(-1, Math.min(1, subject.position.x)) * freeX * 0.9;
  const cy = canvasHeight / 2 + Math.max(-1, Math.min(1, subject.position.y)) * freeY * 0.9;

  let frameX = cx - frameWidth / 2;
  let frameY = cy - frameHeight / 2;

  let screenX: number;
  let screenY: number;
  let screenWidth: number;
  let screenHeight: number;
  let scaledTitleBar = titleBarH * fitScale;
  let scaledInTop = baseInsetTop * fitScale;
  let scaledInRight = baseInsetRight * fitScale;
  let scaledInBottom = baseInsetBottom * fitScale;
  let scaledInLeft = baseInsetLeft * fitScale;

  if (deviceSpec) {
    scaledTitleBar = 0;
    if (subject.frameStyle === 'device-generic') {
      const bz = Math.max(4, subject.genericBezelWidth) * fitScale;
      screenX = frameX + bz;
      screenY = frameY + bz;
      screenWidth = Math.max(20, frameWidth - bz * 2);
      screenHeight = Math.max(20, frameHeight - bz * 2);
    } else {
      screenX = frameX + deviceSpec.normalizedScreenRect.x * frameWidth;
      screenY = frameY + deviceSpec.normalizedScreenRect.y * frameHeight;
      screenWidth = deviceSpec.normalizedScreenRect.w * frameWidth;
      screenHeight = deviceSpec.normalizedScreenRect.h * frameHeight;
    }
    scaledInTop = 0;
    scaledInRight = 0;
    scaledInBottom = 0;
    scaledInLeft = 0;
  } else {
    screenX = frameX + scaledInLeft;
    screenY = frameY + scaledTitleBar + scaledInTop;
    screenWidth = Math.max(20, frameWidth - scaledInLeft - scaledInRight);
    screenHeight = Math.max(20, frameHeight - scaledTitleBar - scaledInTop - scaledInBottom);
  }

  let imageX = screenX;
  let imageY = screenY;
  let imageWidth = screenWidth;
  let imageHeight = screenHeight;

  if (deviceSpec && subject.frameStyle !== 'device-generic') {
    const imgFit = Math.min(screenWidth / croppedW, screenHeight / croppedH);
    imageWidth = croppedW * imgFit;
    imageHeight = croppedH * imgFit;
    imageX = screenX + (screenWidth - imageWidth) / 2;
    imageY = screenY + (screenHeight - imageHeight) / 2;
  }

  // Pixel-Exact 1:1 blit detection at export scale
  const renderedPixelW = imageWidth * exportScale;
  const renderedPixelH = imageHeight * exportScale;
  const isPixelExactEligible =
    subject.tiltX === 0 &&
    subject.tiltY === 0 &&
    subject.rotationDeg === 0 &&
    Math.abs(renderedPixelW - croppedW) <= 0.5 &&
    Math.abs(renderedPixelH - croppedH) <= 0.5;

  if (isPixelExactEligible && exportScale > 0) {
    // Snap integer coordinates cleanly on the physical export grid
    const snapX = Math.round(imageX * exportScale) / exportScale;
    const snapY = Math.round(imageY * exportScale) / exportScale;
    const dx = snapX - imageX;
    const dy = snapY - imageY;
    frameX += dx;
    frameY += dy;
    screenX = snapX;
    screenY = snapY;
    imageX = snapX;
    imageY = snapY;
  }

  const outerRadius = deviceSpec
    ? subject.frameStyle === 'device-generic'
      ? subject.outerRadius
      : Math.round(Math.min(frameWidth, frameHeight) * deviceSpec.outerCornerRatio)
    : subject.outerRadius;

  const avgInset = (scaledInLeft + scaledInRight + scaledInTop + scaledInBottom) / 4;
  const innerRadius = deviceSpec
    ? subject.frameStyle === 'device-generic'
      ? Math.max(2, outerRadius - Math.round(Math.max(4, subject.genericBezelWidth) * fitScale))
      : Math.round(Math.min(frameWidth, frameHeight) * deviceSpec.screenCornerRatio)
    : subject.concentricLock
      ? computeConcentricRadius(outerRadius, avgInset, subject.borderTreatment === 'outline' ? 1 : 0)
      : outerRadius;

  return {
    canvasWidth,
    canvasHeight,
    frameX,
    frameY,
    frameWidth,
    frameHeight,
    titleBarHeight: scaledTitleBar,
    screenX,
    screenY,
    screenWidth,
    screenHeight,
    imageX,
    imageY,
    imageWidth,
    imageHeight,
    outerRadius,
    innerRadius,
    insetTop: scaledInTop,
    insetRight: scaledInRight,
    insetBottom: scaledInBottom,
    insetLeft: scaledInLeft,
    isPixelExactEligible,
  };
}
