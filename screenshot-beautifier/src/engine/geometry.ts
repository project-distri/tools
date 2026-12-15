/**
 * @module engine/geometry
 *
 * Pure geometric layout solver, squircle path builder, and quadratic Bezier arrow
 * math for the Screenshot Beautifier rendering pipeline.
 *
 * Role in app pipeline:
 * - Translates abstract `StudioDocumentState` + `MockupSubject` parameters (crop,
 *   insets, frame style, platform preset, pan/scale, and export DPR scale) into
 *   exact logical-canvas bounding boxes (`SubjectRenderBox`).
 * - Supplies `traceSquircleRect` to `frames.ts`, `shadows.ts`, and `renderer2d.ts`
 *   so frame shells, shadow casters, inner screen clips, and annotation pills share
 *   identical corner geometry.
 * - Provides bidirectional conversion between normalized arrow `curveOffset` and
 *   screen-space quadratic Bezier control/midpoint handles for canvas pointer editing.
 *
 * Inputs / Outputs:
 * - Pure deterministic math (`SubjectRenderBox` in logical `1x` canvas coordinates,
 *   plus Canvas 2D / `Path2D` subpath commands). No DOM or mutable global state.
 *
 * Critical Invariants & Gotchas:
 * - All boxes inside `SubjectRenderBox` are expressed in logical `1x` canvas `px`;
 *   `renderer2d.ts` scales the Canvas 2D CTM by `exportScale` before drawing.
 * - Pixel-Exact 1:1 blitting (`isPixelExactEligible`) holds ONLY when 2D/3D rotations
 *   are zero and `imageWidth * exportScale` matches `croppedW` within `0.5px`; when
 *   eligible, `imageX`/`imageY` are snapped onto the physical pixel grid (`1 / exportScale`)
 *   to prevent bilinear sub-pixel blur on crisp UI typography.
 * - `clampCrop` enforces a minimum `0.05` (5%) span in both axes so extreme crops never
 *   collapse to zero dimensions or divide by zero.
 */
import type {
  CanvasAnchorId,
  FrameStyle,
  HeaderOverlayConfig,
  MockupSubject,
  StudioDocumentState,
} from '../types/studio';
import { DEVICE_FRAME_SPECS, isHardwareDeviceFrame } from '../state/presets/devices';
import { findPlatformPreset } from '../state/presets/platforms';

/**
 * Resolved bounding boxes and corner radii for a single framed subject, expressed
 * in logical `1x` canvas pixels (`0..canvasWidth`, `0..canvasHeight`).
 */
export interface SubjectRenderBox {
  /** Total logical canvas width in `px` (before `exportScale` multiplication). */
  canvasWidth: number;
  /** Total logical canvas height in `px` (before `exportScale` multiplication). */
  canvasHeight: number;
  /** Outer frame/shell top-left X in logical `px`. */
  frameX: number;
  /** Outer frame/shell top-left Y in logical `px`. */
  frameY: number;
  /** Outer frame/shell width in logical `px` (includes chrome, insets, and bezels). */
  frameWidth: number;
  /** Outer frame/shell height in logical `px`. */
  frameHeight: number;
  /** Scaled window title-bar height in logical `px` (`0` for `none`, `outline`, and hardware devices). */
  titleBarHeight: number;
  /** Inner screen aperture top-left X in logical `px`. */
  screenX: number;
  /** Inner screen aperture top-left Y in logical `px`. */
  screenY: number;
  /** Inner screen aperture width in logical `px`. */
  screenWidth: number;
  /** Inner screen aperture height in logical `px`. */
  screenHeight: number;
  /** Cropped screenshot draw destination X (differs from `screenX` when aspect-fitted inside hardware). */
  imageX: number;
  /** Cropped screenshot draw destination Y. */
  imageY: number;
  /** Cropped screenshot draw destination width in logical `px`. */
  imageWidth: number;
  /** Cropped screenshot draw destination height in logical `px`. */
  imageHeight: number;
  /** Outer frame corner radius in logical `px`. */
  outerRadius: number;
  /** Inner screen clip corner radius in logical `px` (concentric-locked when enabled). */
  innerRadius: number;
  /** Scaled inset padding along top/right/bottom/left screen edges in logical `px`. */
  insetTop: number;
  insetRight: number;
  insetBottom: number;
  insetLeft: number;
  /** `true` when zero rotation/tilt and physical output pixel dimensions match cropped pixels 1:1. */
  isPixelExactEligible: boolean;
}

/**
 * Computes an optically concentric inner corner radius by subtracting inset padding
 * and border stroke width from the outer radius (`R_inner = round(R_outer - inset - border)`),
 * clamping to `0` so negative radii never occur.
 */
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
 *
 * Accepts either a uniform radius or `[topLeft, topRight, bottomRight, bottomLeft]` tuple in `px`.
 * `smoothing` in `[0, 0.6]` pulls the straight-edge anchor back by `shoulder = 1 + s * 0.45`
 * and extends the cubic Bezier tangent handles via `k = 0.55228 + s * 0.65` to emulate
 * Apple-style G2-continuous superellipse corner transitions.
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
  // Cap per-corner radius at half the shorter box edge so adjacent curves never invert
  const maxR = Math.min(w, h) / 2;
  const rTL = Math.max(0, Math.min(maxR, tl));
  const rTR = Math.max(0, Math.min(maxR, tr));
  const rBR = Math.max(0, Math.min(maxR, br));
  const rBL = Math.max(0, Math.min(maxR, bl));

  // Note: when s > 0, shoulder can reach 1.27; clamp radius below assumes moderate corners relative to span
  const s = Math.max(0, Math.min(0.6, smoothing));
  // Cubic bezier kappa (0.55228) stretches smoothly toward continuous Apple superellipse at 60%
  const k = 0.55228 + s * 0.65;
  const shoulder = 1 + s * 0.45;

  // Trace clockwise from top-left straight shoulder -> top-right -> bottom-right -> bottom-left -> close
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

/**
 * Returns the unscaled title-bar chrome height in logical `px` for `subject.frameStyle`:
 * - `0px`: `'none'`, `'outline'`, and all `'device-*'` hardware frames
 * - `32px` / `48px`: Windows 11 (taller when `windowsSearchBar` is active)
 * - `66px`: Full dual-row browser (tab strip + URL toolbar)
 * - `40px`: Standard macOS / minimal browser title bars
 */
export function getTitleBarHeight(subject: MockupSubject): number {
  const style: FrameStyle = subject.frameStyle;
  if (style === 'none' || style === 'outline' || style === 'design-canvas' || isHardwareDeviceFrame(style)) {
    return 0;
  }
  if (style === 'windows11-light' || style === 'windows11-dark') {
    return subject.windowsSearchBar ? 48 : 32;
  }
  if (style === 'browser-full-light' || style === 'browser-full-dark') {
    return 66;
  }
  if (style === 'arc-light' || style === 'arc-dark') {
    return 44;
  }
  return 40;
}

/**
 * Clamps a normalized `[0, 1]` crop rectangle so width/height are at least `0.05` (5%)
 * and `(x + w, y + h)` never exceed `1.0`.
 */
export function clampCrop(crop: { x: number; y: number; w: number; h: number }) {
  const minSpan = 0.05;
  const w = Math.max(minSpan, Math.min(1, crop.w));
  const h = Math.max(minSpan, Math.min(1, crop.h));
  const x = Math.max(0, Math.min(1 - w, crop.x));
  const y = Math.max(0, Math.min(1 - h, crop.y));
  return { x, y, w, h };
}

/**
 * Resolves effective normalized source crop for ShotCandy's Tall Capture handling:
 * ultra-tall captures (`height / width > 2.4` in `'auto'`, or `> 1.55` in `'top'`)
 * are cleanly capped to a hero viewport with an automatic soft bottom edge fade.
 */
export function resolveEffectiveSubjectCrop(subject: MockupSubject): {
  crop: { x: number; y: number; w: number; h: number };
  wasTallCapped: boolean;
  fadeAmount: number;
} {
  const safe = clampCrop(subject.crop);
  const tallMode = subject.tallMode ?? 'auto';
  const isDevice = isHardwareDeviceFrame(subject.frameStyle);
  const rawW = Math.max(1, subject.naturalWidth * safe.w);
  const rawH = Math.max(1, subject.naturalHeight * safe.h);
  const aspect = rawH / rawW;

  const shouldCap =
    !isDevice &&
    tallMode !== 'full' &&
    ((tallMode === 'top' && aspect > 1.55) || (tallMode === 'auto' && aspect > 2.4));

  if (shouldCap) {
    const capH = Math.round(rawW * 1.45);
    const ratio = capH / rawH;
    const cappedH = Math.max(0.05, safe.h * ratio);
    return {
      crop: { x: safe.x, y: safe.y, w: safe.w, h: cappedH },
      wasTallCapped: true,
      fadeAmount: subject.bottomFade && subject.bottomFade > 0 ? subject.bottomFade : 0.24,
    };
  }

  return {
    crop: safe,
    wasTallCapped: false,
    fadeAmount: subject.bottomFade ?? 0,
  };
}

const ANCHOR_VECTORS: Record<CanvasAnchorId, [number, number]> = {
  center: [0, 0],
  top: [0, -1],
  bottom: [0, 1],
  left: [-1, 0],
  right: [1, 0],
  'top-left': [-1, -1],
  'top-right': [1, -1],
  'bottom-left': [-1, 1],
  'bottom-right': [1, 1],
};

/**
 * Computes the quadratic Bezier control point `(cx, cy)` from endpoints `P1=(x1,y1)`,
 * `P2=(x2,y2)` and normalized perpendicular offset `curveOffset` (in chord-length units).
 * Uses the 90°-rotated unit normal `n = (-vy/L, vx/L)` around chord midpoint `M`.
 */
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

/**
 * Inverse projection of `computeChordBezierControl`: projects vector `(control - M)`
 * onto unit normal `n` and normalizes by chord length `L` to recover `curveOffset`.
 */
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

/**
 * Converts a dragged on-curve midpoint handle `B(0.5)` into the normalized `curveOffset`
 * by solving the de Casteljau midpoint identity for the off-curve control point `C`.
 */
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

/**
 * Evaluates the on-curve midpoint `B(0.5)` of quadratic Bezier `(P1, C, P2)` for
 * rendering interactive curve-bend drag handles directly on the arrow shaft.
 */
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

/**
 * Master layout solver converting subject dimensions, crop, chrome, hardware bezels,
 * platform canvas preset, and `exportScale` into pixel-accurate `SubjectRenderBox` geometry.
 *
 * Step-by-step pipeline:
 * 1. Clamp crop and derive cropped source pixel dimensions (`croppedW`, `croppedH`).
 * 2. Compute unscaled natural frame dimensions (`naturalFrameW/H`) from title bar +
 *    manual/Auto-Balance insets + glass bezel cushion OR hardware `DeviceFrameSpec`.
 * 3. Resolve canvas dimensions and `fitScale` (either wrapping tightly around `'auto'`
 *    canvas + padding, or fitting inside fixed platform dimensions minus padding).
 * 4. Apply signed pan offset `position.x/y` (`[-1, 1]`) damped by `0.9` of free margin.
 * 5. Derive `screenX..H` and aspect-fitted `imageX..H` inside hardware device apertures.
 * 6. Detect `isPixelExactEligible` and snap image origin to physical `exportScale` grid.
 * 7. Compute outer and concentric-locked inner corner radii.
 */
/** Reserved stage regions computed for optional poster headline typography bands. */
export interface HeaderReservedBand {
  topReserve: number;
  bottomReserve: number;
  leftReserve: number;
  /** Logical 1× box inside which the header copy is rendered, or `null` when disabled. */
  textRect: { x: number; y: number; width: number; height: number } | null;
}

/**
 * Calculates how much canvas margin to reserve for `doc.header` without letting headlines
 * collide with the framed screenshot (expands `'auto'` canvases cleanly or carves space in
 * fixed aspect ratios).
 */
export function computeHeaderReservedBand(
  header: HeaderOverlayConfig | undefined,
  canvasW: number,
  canvasH: number,
  isAutoCanvas: boolean
): HeaderReservedBand {
  if (!header?.enabled) {
    return { topReserve: 0, bottomReserve: 0, leftReserve: 0, textRect: null };
  }
  const hasCopy = Boolean(
    header.eyebrow.trim() || header.headline.trim() || header.subtitle.trim()
  );
  if (!hasCopy) {
    return { topReserve: 0, bottomReserve: 0, leftReserve: 0, textRect: null };
  }

  const fScale = Math.max(0.75, Math.min(1.45, header.fontScale || 1));
  if (header.layout === 'split-left') {
    const rawW = Math.round(410 * fScale);
    const leftReserve = isAutoCanvas
      ? rawW
      : Math.min(Math.round(Math.max(220, canvasW * 0.4)), rawW);
    return {
      topReserve: 0,
      bottomReserve: 0,
      leftReserve,
      textRect: { x: 40, y: 36, width: Math.max(160, leftReserve - 52), height: Math.max(140, canvasH - 72) },
    };
  }

  const rowHeight =
    (header.eyebrow.trim() ? 30 : 0) +
    (header.headline.trim() ? 58 : 0) +
    (header.subtitle.trim() ? 38 : 0);
  const desired = Math.max(92, Math.round(rowHeight * fScale + 26));
  const bandH = isAutoCanvas ? desired : Math.min(Math.round(canvasH * 0.36), desired);

  if (header.layout === 'bottom') {
    return {
      topReserve: 0,
      bottomReserve: bandH,
      leftReserve: 0,
      textRect: { x: 44, y: canvasH - bandH + 10, width: Math.max(200, canvasW - 88), height: Math.max(64, bandH - 22) },
    };
  }

  return {
    topReserve: bandH,
    bottomReserve: 0,
    leftReserve: 0,
    textRect: { x: 44, y: 24, width: Math.max(200, canvasW - 88), height: Math.max(64, bandH - 24) },
  };
}

export function computeSubjectLayout(
  subject: MockupSubject,
  doc: StudioDocumentState,
  exportScale = 1
): SubjectRenderBox {
  const { crop: safeCrop } = resolveEffectiveSubjectCrop(subject);
  const croppedW = Math.max(16, Math.round(subject.naturalWidth * safeCrop.w));
  const croppedH = Math.max(16, Math.round(subject.naturalHeight * safeCrop.h));

  const titleBarH = getTitleBarHeight(subject);
  const isDevice = isHardwareDeviceFrame(subject.frameStyle);
  const deviceSpec = isDevice ? DEVICE_FRAME_SPECS[subject.frameStyle] : undefined;

  // Translucent glass/liquid treatments expand the outer border shell beyond hairline width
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
      // Lock outer shell to hardware spec aspect while guaranteeing the screen aperture can fit croppedW/H
      const screenAspect =
        (deviceSpec.frameAspect * deviceSpec.normalizedScreenRect.w) /
        deviceSpec.normalizedScreenRect.h;
      const baseScreenH = Math.max(croppedH, Math.round(croppedW / screenAspect));
      naturalFrameW = (baseScreenH * screenAspect) / deviceSpec.normalizedScreenRect.w;
      naturalFrameH = baseScreenH / deviceSpec.normalizedScreenRect.h;
    }
  }

  const preset = findPlatformPreset(doc.canvas.presetId);
  const isAutoCanvas = preset.id === 'auto' || preset.width <= 0 || preset.height <= 0;
  let canvasWidth = preset.width;
  let canvasHeight = preset.height;
  let fitScale = subject.position.scale;
  let headerBand: HeaderReservedBand;

  const anchorId = doc.canvas.canvasAnchor ?? 'center';
  let [ax, ay] = ANCHOR_VECTORS[anchorId] ?? [0, 0];
  const bleed = Math.max(0, Math.min(0.7, doc.canvas.edgeBleed ?? 0));
  if (bleed > 0 && ax === 0 && ay === 0) {
    // Center anchor + non-zero bleed peeks upward cleanly from bottom edge (Mint Peek convention)
    ay = 1;
  }
  const bleedX = ax !== 0 && bleed > 0;
  const bleedY = ay !== 0 && bleed > 0;
  const canvasFit = doc.canvas.canvasFit ?? 'contain';

  if (isAutoCanvas) {
    // Auto canvas tightly wraps scaled subject frame plus symmetrical outer padding (or asymmetric edge bleed) + header band
    const pad = Math.max(0, doc.canvas.padding);
    const scaledW = naturalFrameW * subject.position.scale;
    const scaledH = naturalFrameH * subject.position.scale;
    const rawW = bleedX ? scaledW * (1 - bleed) + pad : scaledW + pad * 2;
    const rawH = bleedY ? scaledH * (1 - bleed) + pad : scaledH + pad * 2;
    const baseW = Math.max(320, Math.round(rawW));
    const baseH = Math.max(240, Math.round(rawH));
    headerBand = computeHeaderReservedBand(doc.header, baseW, baseH, true);
    canvasWidth = baseW + headerBand.leftReserve;
    canvasHeight = baseH + headerBand.topReserve + headerBand.bottomReserve;
  } else {
    // Fixed platform preset: carve out header band & padding first, then fit subject per contain/auto/fill/bleed rules
    headerBand = computeHeaderReservedBand(doc.header, canvasWidth, canvasHeight, false);
    const pad = Math.max(8, doc.canvas.padding);
    const availW = Math.max(80, canvasWidth - headerBand.leftReserve - pad * 2);
    const availH = Math.max(
      80,
      canvasHeight - headerBand.topReserve - headerBand.bottomReserve - pad * 2
    );
    const containScale = Math.min(availW / naturalFrameW, availH / naturalFrameH);
    const fillScale = Math.max(availW / naturalFrameW, availH / naturalFrameH);
    if (canvasFit === 'fill') {
      fitScale = fillScale * subject.position.scale;
    } else if (canvasFit === 'auto' && fillScale / containScale > 1.28) {
      fitScale = Math.min(fillScale, containScale * 1.42) * subject.position.scale;
    } else if (bleed > 0) {
      const targetScale =
        bleedX && !bleedY
          ? availH / naturalFrameH
          : bleedY && !bleedX
            ? availW / naturalFrameW
            : Math.min(fillScale, containScale * 1.24);
      fitScale = targetScale * subject.position.scale;
    } else {
      fitScale = containScale * subject.position.scale;
    }
  }

  const frameWidth = naturalFrameW * fitScale;
  const frameHeight = naturalFrameH * fitScale;

  // Resolve horizontal & vertical frame coordinates supporting centered pan, edge-pin, and Edge Peek bleed
  const contentW = Math.max(1, canvasWidth - headerBand.leftReserve);
  const contentH = Math.max(1, canvasHeight - headerBand.topReserve - headerBand.bottomReserve);
  const padFixed = Math.max(8, doc.canvas.padding);
  const freeX = Math.max(0, (contentW - frameWidth) / 2);
  const freeY = Math.max(0, (contentH - frameHeight) / 2);

  let frameX: number;
  if (bleedX) {
    frameX =
      ax > 0
        ? headerBand.leftReserve + contentW - frameWidth * (1 - bleed)
        : headerBand.leftReserve - frameWidth * bleed;
    frameX += Math.max(-1, Math.min(1, subject.position.x)) * contentW * 0.18;
  } else if (ax !== 0 && !isAutoCanvas) {
    const minX = headerBand.leftReserve + Math.min(padFixed, Math.max(0, contentW - frameWidth));
    const maxX = headerBand.leftReserve + Math.max(0, contentW - padFixed - frameWidth);
    frameX = (ax < 0 ? minX : maxX) + Math.max(-1, Math.min(1, subject.position.x)) * freeX * 0.4;
  } else {
    const cx =
      headerBand.leftReserve +
      contentW / 2 +
      Math.max(-1, Math.min(1, subject.position.x)) * freeX * 0.9;
    frameX = cx - frameWidth / 2;
  }

  let frameY: number;
  if (bleedY) {
    frameY =
      ay > 0
        ? headerBand.topReserve + contentH - frameHeight * (1 - bleed)
        : headerBand.topReserve - frameHeight * bleed;
    frameY += Math.max(-1, Math.min(1, subject.position.y)) * contentH * 0.18;
  } else if (ay !== 0 && !isAutoCanvas) {
    const minY = headerBand.topReserve + Math.min(padFixed, Math.max(0, contentH - frameHeight));
    const maxY = headerBand.topReserve + Math.max(0, contentH - padFixed - frameHeight);
    frameY = (ay < 0 ? minY : maxY) + Math.max(-1, Math.min(1, subject.position.y)) * freeY * 0.4;
  } else {
    const cy =
      headerBand.topReserve +
      contentH / 2 +
      Math.max(-1, Math.min(1, subject.position.y)) * freeY * 0.9;
    frameY = cy - frameHeight / 2;
  }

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

  // Contain-fit screenshots whose aspect ratio differs from the fixed hardware screen aperture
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

/** Result returned by `computeMagneticSnapBox()` describing snapped box coordinates and active guide lines. */
export interface MagneticSnapResult {
  x: number;
  y: number;
  /** Normalized `[0, 1]` X coordinate of the active vertical guide line, or `null` if unsnapped. */
  guideX: number | null;
  /** Normalized `[0, 1]` Y coordinate of the active horizontal guide line, or `null` if unsnapped. */
  guideY: number | null;
}

/**
 * Evaluates magnetic center (`0.5`) and safe-margin (`0.04` / `0.96`) alignment guides
 * for normalized image-local box annotations so dragging locks smoothly onto key axes.
 */
export function computeMagneticSnapBox(
  x: number,
  y: number,
  w: number,
  h: number,
  threshold = 0.016
): MagneticSnapResult {
  let snappedX = x;
  let guideX: number | null = null;
  if (Math.abs(x + w / 2 - 0.5) < threshold) {
    snappedX = 0.5 - w / 2;
    guideX = 0.5;
  } else if (Math.abs(x - 0.04) < threshold) {
    snappedX = 0.04;
    guideX = 0.04;
  } else if (Math.abs(x + w - 0.96) < threshold) {
    snappedX = 0.96 - w;
    guideX = 0.96;
  }

  let snappedY = y;
  let guideY: number | null = null;
  if (Math.abs(y + h / 2 - 0.5) < threshold) {
    snappedY = 0.5 - h / 2;
    guideY = 0.5;
  } else if (Math.abs(y - 0.04) < threshold) {
    snappedY = 0.04;
    guideY = 0.04;
  } else if (Math.abs(y + h - 0.96) < threshold) {
    snappedY = 0.96 - h;
    guideY = 0.96;
  }

  return { x: snappedX, y: snappedY, guideX, guideY };
}

/**
 * Clamps normalized subject framing position `[-1, 1]` and snaps magnetically to exact
 * horizontal/vertical stage centers (`0`) when within `threshold`.
 */
export function computeSubjectSnapPosition(
  rawX: number,
  rawY: number,
  threshold = 0.03
): { x: number; y: number; snapX: boolean; snapY: boolean } {
  const clampedX = Math.max(-1, Math.min(1, rawX));
  const clampedY = Math.max(-1, Math.min(1, rawY));
  const snapX = Math.abs(clampedX) < threshold;
  const snapY = Math.abs(clampedY) < threshold;
  return {
    x: snapX ? 0 : clampedX,
    y: snapY ? 0 : clampedY,
    snapX,
    snapY,
  };
}
