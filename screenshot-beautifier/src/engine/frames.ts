/**
 * @module engine/frames
 *
 * Procedural Canvas 2D renderer for window chrome (macOS, minimal/full browser,
 * Windows 11), translucent glass/liquid outer borders, declarative hardware device
 * shells, and foreground screen overlays (2D specular glare + notches/Dynamic Island).
 *
 * Role in app pipeline:
 * - Called by `drawSingleFramedSubject` (`engine/renderer2d.ts`) in two phases:
 *   1. `drawWindowAndDeviceShell` paints the outer shell, glass treatment, inset mat,
 *      and title-bar chrome BEFORE the clipped screenshot image is drawn.
 *   2. `drawDeviceForegroundOverlay` paints screen glare and hardware cutouts AFTER
 *      the screenshot image so notches and Dynamic Islands overlap the top of the screen.
 *
 * Inputs / Outputs:
 * - Consumes `CanvasRenderingContext2D`, `MockupSubject`, `SubjectRenderBox` (logical `1x` px),
 *   and `autoTopHex` from `engine/analysis.ts`.
 * - Mutates `ctx` cleanly within `ctx.save()` / `ctx.restore()` blocks.
 *
 * Critical Invariants & Gotchas:
 * - Glass border treatments (`light-glass`, `dark-glass`, `liquid`) are painted BEFORE
 *   title-bar chrome so the translucent frame plate sits behind the window content, while
 *   opaque/outline borders (`solid`, `outline`) are stroked AFTER so hairlines crisp up
 *   cleanly over the title bar seam.
 * - 1px hairlines (`dividerY`, outer `1px` borders, Windows caption buttons) offset strokes
 *   by `+0.5` so lines sit directly on pixel centers rather than straddling two pixels.
 * - `drawDeviceForegroundOverlay` skips 2D diagonal glare when `tiltX !== 0 || tiltY !== 0`
 *   because 3D tilted subjects apply ACES filmic glare inside `engine/webglTilt.ts`.
 */
import type { MockupSubject } from '../types/studio';
import {
  DEVICE_FRAME_SPECS,
  HARDWARE_FINISH_PALETTES,
  isHardwareDeviceFrame,
} from '../state/presets/devices';
import { hexToRgb, relativeLuminance } from './analysis';
import { traceSquircleRect, type SubjectRenderBox } from './geometry';

/**
 * Resolves effective dark/light theme colors (`titleBg`, `textHex`, `hairline`) for
 * a window frame. For `'macos-autotint'`, matches `autoTopHex` sampled from the top
 * scanlines of the screenshot and picks text polarity at luminance threshold `0.36`.
 */
export function resolveEffectiveTheme(
  subject: MockupSubject,
  autoTopHex: string
): { isDark: boolean; titleBg: string; textHex: string; hairline: string } {
  const style = subject.frameStyle;

  if (style === 'macos-autotint') {
    const { r, g, b } = hexToRgb(autoTopHex);
    const dark = relativeLuminance(r, g, b) < 0.36;
    return {
      isDark: dark,
      titleBg: autoTopHex,
      textHex: dark ? 'rgba(232, 232, 236, 0.85)' : 'rgba(17, 18, 20, 0.82)',
      hairline: dark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(17, 17, 17, 0.09)',
    };
  }

  const lightStyles = new Set([
    'macos-light',
    'arc-light',
    'browser-minimal-light',
    'browser-full-light',
    'windows11-light',
  ]);
  const isDark = !lightStyles.has(style);
  const isArc = style === 'arc-light' || style === 'arc-dark';
  return {
    isDark,
    titleBg: isArc
      ? isDark
        ? '#1A1B24'
        : '#ECEFF5'
      : isDark
        ? '#1E1F23'
        : '#F6F7F9',
    textHex: isDark ? 'rgba(232, 232, 236, 0.78)' : 'rgba(17, 18, 20, 0.72)',
    hairline: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(17, 17, 17, 0.08)',
  };
}

/**
 * Renders the three macOS window control dots (Close, Minimize, Zoom) vertically centered
 * at `centerY` starting `16px` from `frameX`. Supports `'color'`, `'monochrome'`,
 * `'tahoe'` (larger `7px` radius), and `'hidden'`.
 */
function drawTrafficLights(
  ctx: CanvasRenderingContext2D,
  frameX: number,
  centerY: number,
  subject: MockupSubject,
  isDark: boolean
): void {
  if (subject.trafficLights === 'hidden') return;

  const isTahoe = subject.trafficLights === 'tahoe';
  const radius = isTahoe ? 7 : 6;
  const startX = frameX + 16 + radius;
  const stepX = radius * 2 + 8;

  const palette =
    subject.trafficLights === 'monochrome'
      ? [
          { fill: isDark ? '#4B4E56' : '#DDDDDD', rim: isDark ? '#626671' : '#D1D0D2' },
          { fill: isDark ? '#4B4E56' : '#DDDDDD', rim: isDark ? '#626671' : '#D1D0D2' },
          { fill: isDark ? '#4B4E56' : '#DDDDDD', rim: isDark ? '#626671' : '#D1D0D2' },
        ]
      : [
          { fill: '#ED6A5F', rim: '#E24B41' },
          { fill: '#F6BE50', rim: '#E1A73E' },
          { fill: '#61C555', rim: '#2DAC2F' },
        ];

  palette.forEach((dot, i) => {
    const cx = startX + i * stepX;
    ctx.beginPath();
    ctx.arc(cx, centerY, radius, 0, Math.PI * 2);
    ctx.fillStyle = dot.fill;
    ctx.fill();
    ctx.lineWidth = 0.75;
    ctx.strokeStyle = dot.rim;
    ctx.stroke();
  });
}

/**
 * Draws the outer border/bezel treatment (`light-glass`, `dark-glass`, `liquid`,
 * `solid`, or `outline`) along the squircle perimeter of `box`.
 */
function drawBorderTreatment(
  ctx: CanvasRenderingContext2D,
  subject: MockupSubject,
  box: SubjectRenderBox,
  isDark: boolean
): void {
  const { frameX, frameY, frameWidth, frameHeight, outerRadius } = box;
  const smooth = subject.squircleSmoothing;

  if (subject.borderTreatment === 'none') {
    return;
  }

  ctx.save();
  if (subject.borderTreatment === 'light-glass' || subject.borderTreatment === 'dark-glass' || subject.borderTreatment === 'liquid') {
    ctx.beginPath();
    traceSquircleRect(ctx, frameX, frameY, frameWidth, frameHeight, outerRadius, smooth);
    const fillRgba =
      subject.borderTreatment === 'dark-glass'
        ? 'rgba(18, 19, 23, 0.54)'
        : subject.borderTreatment === 'liquid'
          ? 'rgba(255, 255, 255, 0.22)'
          : 'rgba(255, 255, 255, 0.42)';
    ctx.fillStyle = fillRgba;
    ctx.fill();

    // Specular outer hairline + inner liquid ring (inset by 0.5px so stroke remains strictly inside bounds)
    ctx.beginPath();
    traceSquircleRect(ctx, frameX + 0.5, frameY + 0.5, frameWidth - 1, frameHeight - 1, outerRadius, smooth);
    ctx.lineWidth = subject.borderTreatment === 'liquid' ? 1.5 : 1;
    ctx.strokeStyle =
      subject.borderTreatment === 'dark-glass'
        ? 'rgba(255, 255, 255, 0.18)'
        : 'rgba(255, 255, 255, 0.78)';
    ctx.stroke();

    if (subject.borderTreatment === 'liquid') {
      // Secondary inner rim separating glass bezel from screen aperture
      ctx.beginPath();
      traceSquircleRect(
        ctx,
        box.screenX - 0.5,
        box.screenY - 0.5,
        box.screenWidth + 1,
        box.screenHeight + 1,
        box.innerRadius,
        smooth
      );
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Solid or Outline edge
  ctx.beginPath();
  traceSquircleRect(ctx, frameX + 0.5, frameY + 0.5, frameWidth - 1, frameHeight - 1, outerRadius, smooth);
  ctx.lineWidth = subject.borderTreatment === 'outline' ? Math.max(1.5, subject.borderWidth) : 1;
  ctx.strokeStyle =
    subject.borderTreatment === 'outline'
      ? isDark
        ? 'rgba(255, 255, 255, 0.28)'
        : 'rgba(17, 17, 17, 0.24)'
      : isDark
        ? 'rgba(255, 255, 255, 0.12)'
        : 'rgba(17, 17, 17, 0.10)';
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders the outer hardware chassis or OS window background, inset mat, title bar,
 * and border hairlines behind the screenshot area.
 */
export function drawWindowAndDeviceShell(
  ctx: CanvasRenderingContext2D,
  subject: MockupSubject,
  box: SubjectRenderBox,
  autoTopHex: string
): void {
  const {
    frameX,
    frameY,
    frameWidth,
    frameHeight,
    titleBarHeight,
    outerRadius,
    screenX,
    screenY,
    screenWidth,
    screenHeight,
  } = box;
  const smooth = subject.squircleSmoothing;
  const theme = resolveEffectiveTheme(subject, autoTopHex);

  // Hardware device frames rendered declaratively from JSON spec
  if (isHardwareDeviceFrame(subject.frameStyle)) {
    const spec = DEVICE_FRAME_SPECS[subject.frameStyle];
    if (spec) {
      const finishKey = subject.hardwareFinish ?? 'default';
      const finish = HARDWARE_FINISH_PALETTES[finishKey];
      const shellHex =
        subject.frameStyle === 'device-generic'
          ? subject.genericBezelColor
          : finishKey !== 'default'
            ? finish.shellColor
            : spec.shellColor;
      const rimStroke =
        finishKey !== 'default' ? finish.bezelRim : 'rgba(255, 255, 255, 0.18)';

      ctx.save();
      ctx.beginPath();
      traceSquircleRect(ctx, frameX, frameY, frameWidth, frameHeight, outerRadius, smooth);
      ctx.fillStyle = shellHex;
      ctx.fill();

      // Inner dark bezel plate
      if (subject.frameStyle !== 'device-generic') {
        const shellRim = Math.max(3, frameWidth * 0.014);
        ctx.beginPath();
        traceSquircleRect(
          ctx,
          frameX + shellRim,
          frameY + shellRim,
          frameWidth - shellRim * 2,
          frameHeight - shellRim * 2,
          Math.max(4, outerRadius - shellRim),
          smooth
        );
        ctx.fillStyle = spec.bezelColor;
        ctx.fill();

        // Crisp OLED/Display background fill behind aspect-fitted screenshot
        ctx.beginPath();
        traceSquircleRect(ctx, screenX, screenY, screenWidth, screenHeight, box.innerRadius, smooth);
        ctx.fillStyle = '#0B0C10';
        ctx.fill();
      }

      // Outer specular metallic rim
      ctx.beginPath();
      traceSquircleRect(ctx, frameX + 0.5, frameY + 0.5, frameWidth - 1, frameHeight - 1, outerRadius, smooth);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = rimStroke;
      ctx.stroke();

      // Hardware silhouette accents (strictly within [frameX..frameWidth, frameY..frameHeight])
      if (subject.frameStyle === 'device-macbook-pro-14') {
        const lipH = Math.max(8, frameHeight * 0.032);
        const lipY = frameY + frameHeight - lipH;
        ctx.fillStyle = '#3F424A';
        ctx.fillRect(frameX + frameWidth * 0.42, lipY, frameWidth * 0.16, Math.max(3, lipH * 0.45));
      } else if (subject.frameStyle === 'device-studio-display') {
        // Subtle silver chin stand reflection bar along bottom edge of Studio Display
        const chinH = Math.max(4, frameHeight * 0.016);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
        ctx.fillRect(frameX + frameWidth * 0.41, frameY + frameHeight - chinH - 2, frameWidth * 0.18, chinH);
      } else if (subject.frameStyle === 'device-watch-ultra') {
        // Iconic international orange Action Button strip & Digital Crown bezel tick inside rim
        const btnH = Math.max(18, frameHeight * 0.16);
        ctx.fillStyle = '#F97316';
        ctx.fillRect(frameX + 1.5, frameY + frameHeight * 0.34, Math.max(3, frameWidth * 0.014), btnH);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.fillRect(frameX + frameWidth - Math.max(4, frameWidth * 0.016) - 1, frameY + frameHeight * 0.25, Math.max(3, frameWidth * 0.014), btnH * 0.85);
      }
      ctx.restore();
    }
    return;
  }

  // Border / Glass Outer Surface
  const hasGlass =
    subject.borderTreatment === 'light-glass' ||
    subject.borderTreatment === 'dark-glass' ||
    subject.borderTreatment === 'liquid';

  if (hasGlass) {
    drawBorderTreatment(ctx, subject, box, theme.isDark);
  } else {
    ctx.save();
    ctx.beginPath();
    traceSquircleRect(ctx, frameX, frameY, frameWidth, frameHeight, outerRadius, smooth);
    ctx.fillStyle =
      subject.inset.top > 0 || subject.inset.left > 0
        ? subject.inset.fill
        : theme.isDark
          ? '#16171A'
          : '#FFFFFF';
    ctx.fill();
    ctx.restore();
  }

  // Fill inset area inside window screen bounds if auto-balance or manual inset active
  if (box.insetTop > 0 || box.insetLeft > 0 || box.insetRight > 0 || box.insetBottom > 0) {
    ctx.save();
    ctx.beginPath();
    traceSquircleRect(
      ctx,
      screenX - box.insetLeft,
      screenY - box.insetTop,
      screenWidth + box.insetLeft + box.insetRight,
      screenHeight + box.insetTop + box.insetBottom,
      box.innerRadius,
      smooth
    );
    ctx.fillStyle = subject.inset.fill || '#14161D';
    ctx.fill();
    ctx.restore();
  }

  // Window Title Bar Chrome (macOS / Minimal Browser / Full Browser / Windows 11)
  if (titleBarHeight > 0) {
    ctx.save();
    ctx.beginPath();
    // Round only top corners so title bar meets the rectangular top of the viewport flush
    traceSquircleRect(ctx, frameX, frameY, frameWidth, titleBarHeight, [outerRadius, outerRadius, 0, 0], smooth);
    ctx.fillStyle = theme.titleBg;
    ctx.fill();
    ctx.restore();

    const dividerY = Math.round(frameY + titleBarHeight) + 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(frameX, dividerY);
    ctx.lineTo(frameX + frameWidth, dividerY);
    ctx.lineWidth = 1;
    ctx.strokeStyle = theme.hairline;
    ctx.stroke();
    ctx.restore();

    if (
      subject.frameStyle === 'windows11-light' ||
      subject.frameStyle === 'windows11-dark'
    ) {
      drawWindows11Chrome(ctx, subject, box, theme);
    } else {
      drawMacOrBrowserChrome(ctx, subject, box, theme);
    }
  }

  if (!hasGlass) {
    drawBorderTreatment(ctx, subject, box, theme.isDark);
  }
}

/**
 * Renders foreground screen optics and hardware cutouts on top of the drawn screenshot:
 * - Diagonal specular glass sheen when un-tilted (`tiltX === 0 && tiltY === 0`)
 * - Dynamic Island pill, iPad camera dot, or MacBook Pro notch per `DeviceFrameSpec.cutout`
 */
export function drawDeviceForegroundOverlay(
  ctx: CanvasRenderingContext2D,
  subject: MockupSubject,
  box: SubjectRenderBox
): void {
  // Subtle 2D glass specular screen sheen when flat (WebGL2 handles rotated glare in 3D)
  if (subject.screenGlare > 0.005 && subject.tiltX === 0 && subject.tiltY === 0) {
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
    const sheen = ctx.createLinearGradient(
      box.screenX,
      box.screenY,
      box.screenX + box.screenWidth * 0.72,
      box.screenY + box.screenHeight * 0.68
    );
    const alpha = Math.min(0.32, subject.screenGlare * 0.34);
    sheen.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    sheen.addColorStop(0.45, `rgba(255, 255, 255, ${alpha * 0.28})`);
    sheen.addColorStop(0.65, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(box.screenX, box.screenY, box.screenWidth, box.screenHeight);
    ctx.restore();
  }

  // Figma-style Artboard / Design Canvas selection frame, label, corner handles, and W×H badge
  if (subject.frameStyle === 'design-canvas') {
    const accent = '#0D99FF';
    const r = Math.max(0, Math.min(box.outerRadius, box.frameWidth / 2, box.frameHeight / 2));
    const title = (subject.windowTitle || '').trim() || 'Frame 1';
    const dimText = `${Math.round(box.imageWidth)} × ${Math.round(box.imageHeight)}`;

    ctx.save();
    // Crisp vector selection perimeter
    ctx.beginPath();
    traceSquircleRect(ctx, box.frameX, box.frameY, box.frameWidth, box.frameHeight, r, subject.squircleSmoothing);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = accent;
    ctx.stroke();

    // 4 square resize corner handles
    const hs = 7;
    const corners: Array<[number, number]> = [
      [box.frameX, box.frameY],
      [box.frameX + box.frameWidth, box.frameY],
      [box.frameX + box.frameWidth, box.frameY + box.frameHeight],
      [box.frameX, box.frameY + box.frameHeight],
    ];
    for (const [cx, cy] of corners) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs);
    }

    // Artboard title above top-left corner
    ctx.font = '600 13px Inter, -apple-system, sans-serif';
    ctx.fillStyle = accent;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(title, box.frameX + 2, box.frameY - 8, Math.max(60, box.frameWidth));

    // Dimension pill tag centered beneath bottom edge
    ctx.font = '600 11px Inter, ui-monospace, monospace';
    const tw = ctx.measureText(dimText).width;
    const tagW = tw + 14;
    const tagH = 20;
    const tagX = box.frameX + box.frameWidth / 2 - tagW / 2;
    const tagY = box.frameY + box.frameHeight + 8;
    ctx.beginPath();
    traceSquircleRect(ctx, tagX, tagY, tagW, tagH, 5, 0.25);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(dimText, tagX + tagW / 2, tagY + tagH / 2 + 0.5);
    ctx.restore();
    return;
  }

  const spec = isHardwareDeviceFrame(subject.frameStyle)
    ? DEVICE_FRAME_SPECS[subject.frameStyle]
    : undefined;
  if (!spec || spec.cutout === 'none') return;

  ctx.save();
  ctx.fillStyle = '#070709';
  if (spec.cutout === 'dynamic-island') {
    const islandW = Math.max(36, box.screenWidth * 0.28);
    const islandH = Math.max(10, Math.min(24, islandW * 0.27));
    const ix = box.screenX + (box.screenWidth - islandW) / 2;
    const iy = box.screenY + Math.max(7, box.screenHeight * 0.015);
    ctx.beginPath();
    traceSquircleRect(ctx, ix, iy, islandW, islandH, islandH / 2, 0.2);
    ctx.fill();
  } else if (spec.cutout === 'camera-dot') {
    // Centered halfway inside the top bezel strip above the screen aperture
    const cy = box.screenY * 0.5 + box.frameY * 0.5;
    ctx.beginPath();
    ctx.arc(box.frameX + box.frameWidth / 2, cy, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#1E293B';
    ctx.fill();
  } else if (spec.cutout === 'notch') {
    const nw = Math.max(60, box.screenWidth * 0.14);
    const nh = Math.max(12, box.screenHeight * 0.025);
    const nx = box.screenX + (box.screenWidth - nw) / 2;
    ctx.beginPath();
    traceSquircleRect(ctx, nx, box.screenY - 1, nw, nh, [0, 0, 7, 7], 0.1);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws macOS window dots and optional single-row (`browser-minimal-*` / `macos-autotint`)
 * or dual-row (`browser-full-*`) tab + navigation URL chrome.
 */
function drawMacOrBrowserChrome(
  ctx: CanvasRenderingContext2D,
  subject: MockupSubject,
  box: SubjectRenderBox,
  theme: { isDark: boolean; textHex: string; hairline: string }
): void {
  const { frameX, frameY, frameWidth, titleBarHeight } = box;
  const isFullBrowser =
    subject.frameStyle === 'browser-full-light' || subject.frameStyle === 'browser-full-dark';
  const isMinimalBrowser =
    subject.frameStyle === 'browser-minimal-light' ||
    subject.frameStyle === 'browser-minimal-dark';
  const isArcBrowser =
    subject.frameStyle === 'arc-light' || subject.frameStyle === 'arc-dark';

  if (isFullBrowser) {
    const topStripH = Math.round(titleBarHeight * 0.48);
    drawTrafficLights(ctx, frameX, frameY + topStripH / 2, subject, theme.isDark);

    // Active Browser Tab pill (height + 2 overlaps toolbar seam cleanly without bottom gap)
    const tabX = frameX + 86;
    const tabW = Math.min(200, Math.max(96, frameWidth * 0.22));
    const tabH = Math.max(20, topStripH - 8);
    ctx.save();
    ctx.beginPath();
    traceSquircleRect(ctx, tabX, frameY + topStripH - tabH, tabW, tabH + 2, [7, 7, 0, 0], 0.15);
    ctx.fillStyle = theme.isDark ? '#2B2D34' : '#FFFFFF';
    ctx.fill();
    ctx.fillStyle = theme.textHex;
    ctx.font = `500 ${Math.max(10, Math.round(tabH * 0.46))}px Inter, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(subject.windowTitle || 'DistriDash', tabX + 12, frameY + topStripH - tabH / 2);

    // Nav glyphs + full address bar on lower toolbar row
    const barY = frameY + topStripH;
    const barH = titleBarHeight - topStripH;
    const barCy = barY + barH / 2;
    ctx.fillStyle = theme.isDark ? '#24262C' : '#FFFFFF';
    ctx.fillRect(frameX + 1, barY, frameWidth - 2, barH);

    ctx.fillStyle = theme.textHex;
    ctx.font = `500 ${Math.max(11, Math.round(barH * 0.44))}px Inter, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('‹   ›   ↻', frameX + 16, barCy + 0.5);

    const urlX = frameX + 90;
    const urlW = Math.max(120, frameWidth - 130);
    const urlH = Math.max(18, barH - 10);
    ctx.beginPath();
    traceSquircleRect(ctx, urlX, barCy - urlH / 2, urlW, urlH, 6, 0.1);
    ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = theme.textHex;
    ctx.font = `500 ${Math.max(10, Math.round(urlH * 0.52))}px Inter, sans-serif`;
    ctx.fillText(subject.urlBarText || 'distridash.com', urlX + 12, barCy + 0.5);
    ctx.restore();
    return;
  }

  if (isArcBrowser) {
    const centerY = frameY + titleBarHeight / 2;
    drawTrafficLights(ctx, frameX, centerY, subject, theme.isDark);

    // Floating Arc command bar capsule + subtle left workspace badge
    const pillW = Math.min(400, Math.max(150, frameWidth * 0.48));
    const pillH = Math.min(26, Math.max(18, titleBarHeight * 0.62));
    const pillX = frameX + (frameWidth - pillW) / 2;
    const pillY = centerY - pillH / 2;
    ctx.save();
    ctx.beginPath();
    traceSquircleRect(ctx, pillX, pillY, pillW, pillH, 9, 0.25);
    ctx.fillStyle = theme.isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.85)';
    ctx.fill();
    ctx.strokeStyle = theme.hairline;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = theme.textHex;
    ctx.font = `500 ${Math.max(10, Math.round(pillH * 0.48))}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let label = subject.urlBarText.trim() || 'distridash.com';
    while (label.length > 4 && ctx.measureText(label).width > pillW - 24) {
      label = `${label.slice(0, -2)}…`;
    }
    ctx.fillText(label, frameX + frameWidth / 2, centerY + 0.5);

    // Subtle right boost/split indicators
    ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.28)' : 'rgba(17,18,20,0.28)';
    ctx.beginPath();
    ctx.arc(frameX + frameWidth - 22, centerY, 3, 0, Math.PI * 2);
    ctx.arc(frameX + frameWidth - 34, centerY, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const centerY = frameY + titleBarHeight / 2;
  drawTrafficLights(ctx, frameX, centerY, subject, theme.isDark);

  if (isMinimalBrowser || subject.frameStyle === 'macos-autotint') {
    const pillW = Math.max(120, Math.min(frameWidth * 0.46, 360));
    const pillH = Math.min(24, Math.max(16, titleBarHeight * 0.6));
    const pillX = frameX + (frameWidth - pillW) / 2;
    const pillY = centerY - pillH / 2;

    ctx.save();
    ctx.beginPath();
    traceSquircleRect(ctx, pillX, pillY, pillW, pillH, 6, 0.1);
    ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.045)';
    ctx.fill();
    ctx.strokeStyle = theme.hairline;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = theme.textHex;
    ctx.font = `500 ${Math.max(10, Math.round(pillH * 0.52))}px Inter, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let label = subject.urlBarText.trim() || 'distridash.com';
    const maxW = pillW - 18;
    // Truncate long URLs cleanly with ellipsis so text stays inside pill margins
    while (label.length > 4 && ctx.measureText(label).width > maxW) {
      label = `${label.slice(0, -2)}…`;
    }
    ctx.fillText(label, frameX + frameWidth / 2, centerY + 0.5);
    ctx.restore();
  }
}

/**
 * Draws Windows 11 title-bar chrome: left app badge + window caption, optional centered
 * search/URL pill (`windowsSearchBar`), and right-aligned Minimize/Maximize/Close glyphs.
 */
function drawWindows11Chrome(
  ctx: CanvasRenderingContext2D,
  subject: MockupSubject,
  box: SubjectRenderBox,
  theme: { isDark: boolean; textHex: string; hairline: string }
): void {
  const { frameX, frameY, frameWidth, titleBarHeight } = box;
  const centerY = frameY + titleBarHeight / 2;
  const iconSize = Math.min(16, Math.max(12, titleBarHeight * 0.45));
  const iconX = frameX + 16;
  const iconY = centerY - iconSize / 2;

  ctx.save();
  // App icon badge (16x16 inset 16px left)
  ctx.fillStyle = '#4A9EFF';
  ctx.beginPath();
  traceSquircleRect(ctx, iconX, iconY, iconSize, iconSize, 4, 0.2);
  ctx.fill();

  // Caption title 16px right of icon
  ctx.fillStyle = theme.textHex;
  ctx.font = `500 ${Math.max(11, Math.round(titleBarHeight * 0.34))}px "Segoe UI", Inter, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(subject.windowTitle || 'DistriDash', iconX + iconSize + 14, centerY + 0.5);

  if (subject.windowsSearchBar) {
    const sw = Math.min(340, Math.max(130, frameWidth * 0.36));
    const sh = Math.min(28, titleBarHeight - 14);
    const sx = frameX + (frameWidth - sw) / 2;
    const sy = centerY - sh / 2;
    ctx.beginPath();
    traceSquircleRect(ctx, sx, sy, sw, sh, 6, 0.1);
    ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.045)';
    ctx.fill();
    ctx.fillStyle = theme.textHex;
    ctx.textAlign = 'center';
    ctx.fillText(subject.urlBarText || 'distridash.com', frameX + frameWidth / 2, centerY + 0.5);
  }

  // Right-aligned Windows 11 caption buttons (Minimize, Maximize, Close)
  const btnW = Math.min(46, Math.max(32, frameWidth * 0.045));
  const strokeCol = theme.isDark ? '#E8E8EC' : '#111214';
  const minX = frameX + frameWidth - btnW * 3 + btnW / 2;
  const maxX = frameX + frameWidth - btnW * 2 + btnW / 2;
  const closeX = frameX + frameWidth - btnW + btnW / 2;

  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1.2;

  // Minimize (+0.5 pixel snap for crisp horizontal stroke)
  ctx.beginPath();
  ctx.moveTo(minX - 5, Math.round(centerY) + 0.5);
  ctx.lineTo(minX + 5, Math.round(centerY) + 0.5);
  ctx.stroke();

  // Maximize (9x9 square snapped to half-pixel grid)
  ctx.strokeRect(Math.round(maxX - 4.5) + 0.5, Math.round(centerY - 4.5) + 0.5, 9, 9);

  // Close (9x9 diagonal X)
  ctx.beginPath();
  ctx.moveTo(closeX - 4.5, centerY - 4.5);
  ctx.lineTo(closeX + 4.5, centerY + 4.5);
  ctx.moveTo(closeX + 4.5, centerY - 4.5);
  ctx.lineTo(closeX - 4.5, centerY + 4.5);
  ctx.stroke();
  ctx.restore();
}
