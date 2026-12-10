import type { RenderLayoutMetrics, StudioState } from '../types/studio';
import { traceRoundedRectPath } from './shadowRenderer';

interface FrameChromePalette {
  barBg: string;
  barBorder: string;
  surfaceBg: string;
  urlBg: string;
  urlBorder: string;
  urlText: string;
  outerStroke: string;
}

const DARK_CHROME: FrameChromePalette = {
  barBg: '#1F2024',
  barBorder: 'rgba(255, 255, 255, 0.08)',
  surfaceBg: '#18191C',
  urlBg: 'rgba(255, 255, 255, 0.06)',
  urlBorder: 'rgba(255, 255, 255, 0.08)',
  urlText: 'rgba(236, 238, 242, 0.65)',
  outerStroke: 'rgba(255, 255, 255, 0.14)',
};

const LIGHT_CHROME: FrameChromePalette = {
  barBg: '#F6F7F9',
  barBorder: 'rgba(0, 0, 0, 0.08)',
  surfaceBg: '#FFFFFF',
  urlBg: 'rgba(0, 0, 0, 0.04)',
  urlBorder: 'rgba(0, 0, 0, 0.07)',
  urlText: 'rgba(20, 21, 24, 0.62)',
  outerStroke: 'rgba(0, 0, 0, 0.10)',
};

function drawTrafficLights(
  ctx: CanvasRenderingContext2D,
  startX: number,
  centerY: number,
  style: StudioState['trafficLights'],
  isDarkChrome: boolean
): void {
  if (style === 'hidden') return;

  const lights =
    style === 'monochrome'
      ? [
          { fill: isDarkChrome ? '#4B4E57' : '#DDDDDD', stroke: isDarkChrome ? '#5E626D' : '#D1D0D2' },
          { fill: isDarkChrome ? '#4B4E57' : '#DDDDDD', stroke: isDarkChrome ? '#5E626D' : '#D1D0D2' },
          { fill: isDarkChrome ? '#4B4E57' : '#DDDDDD', stroke: isDarkChrome ? '#5E626D' : '#D1D0D2' },
        ]
      : [
          { fill: '#ED6A5F', stroke: '#E24B41' },
          { fill: '#F6BE50', stroke: '#E1A73E' },
          { fill: '#61C555', stroke: '#2DAC2F' },
        ];

  const radius = 6;
  const gap = 20;

  lights.forEach((dot, idx) => {
    const cx = startX + idx * gap;
    ctx.beginPath();
    ctx.arc(cx, centerY, radius, 0, Math.PI * 2);
    ctx.fillStyle = dot.fill;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = dot.stroke;
    ctx.stroke();
  });
}

export function drawWindowFrameContainer(
  ctx: CanvasRenderingContext2D,
  layout: RenderLayoutMetrics,
  state: StudioState,
  resolvedChromeTheme: 'light' | 'dark',
  edgeColor: string
): void {
  const { frameX, frameY, frameWidth, frameHeight, outerRadius, titleBarHeight } = layout;
  const palette = resolvedChromeTheme === 'dark' ? DARK_CHROME : LIGHT_CHROME;

  if (state.frameVariant === 'glass') {
    ctx.save();
    traceRoundedRectPath(ctx, frameX, frameY, frameWidth, frameHeight, outerRadius);
    ctx.fillStyle =
      resolvedChromeTheme === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.56)';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle =
      resolvedChromeTheme === 'dark' ? 'rgba(255, 255, 255, 0.28)' : 'rgba(255, 255, 255, 0.85)';
    ctx.stroke();
    ctx.restore();
    return;
  }

  const insetFillColor = state.autoInset
    ? edgeColor
    : state.frameVariant === 'none'
      ? edgeColor
      : palette.surfaceBg;

  ctx.save();
  traceRoundedRectPath(ctx, frameX, frameY, frameWidth, frameHeight, outerRadius);
  ctx.fillStyle = state.inset > 0 || state.autoInset ? insetFillColor : palette.surfaceBg;
  ctx.fill();

  if (titleBarHeight > 0 && (state.frameVariant === 'macos' || state.frameVariant === 'browser')) {
    ctx.save();
    traceRoundedRectPath(ctx, frameX, frameY, frameWidth, titleBarHeight, [
      outerRadius,
      outerRadius,
      0,
      0,
    ]);
    ctx.fillStyle = palette.barBg;
    ctx.fill();
    ctx.restore();

    const dividerY = Math.round(frameY + titleBarHeight) + 0.5;
    ctx.beginPath();
    ctx.moveTo(frameX, dividerY);
    ctx.lineTo(frameX + frameWidth, dividerY);
    ctx.lineWidth = 1;
    ctx.strokeStyle = palette.barBorder;
    ctx.stroke();

    const centerY = frameY + titleBarHeight / 2;
    drawTrafficLights(ctx, frameX + 20, centerY, state.trafficLights, resolvedChromeTheme === 'dark');

    if (state.frameVariant === 'browser') {
      const displayUrl = state.browserUrl.trim() || 'distridash.com';
      const pillWidth = Math.max(120, Math.min(frameWidth * 0.48, 340));
      const pillHeight = Math.min(24, Math.max(18, titleBarHeight - 14));
      const pillX = frameX + (frameWidth - pillWidth) / 2;
      const pillY = centerY - pillHeight / 2;

      traceRoundedRectPath(ctx, pillX, pillY, pillWidth, pillHeight, 6);
      ctx.fillStyle = palette.urlBg;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = palette.urlBorder;
      ctx.stroke();

      ctx.fillStyle = palette.urlText;
      ctx.font = `500 ${Math.max(11, Math.round(pillHeight * 0.52))}px Inter, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      let clipped = displayUrl;
      const maxTextWidth = pillWidth - 20;
      if (ctx.measureText(clipped).width > maxTextWidth) {
        while (clipped.length > 4 && ctx.measureText(`${clipped}…`).width > maxTextWidth) {
          clipped = clipped.slice(0, -1);
        }
        clipped = `${clipped}…`;
      }
      ctx.fillText(clipped, frameX + frameWidth / 2, centerY + 0.5);
    }
  }

  traceRoundedRectPath(ctx, frameX + 0.5, frameY + 0.5, frameWidth - 1, frameHeight - 1, outerRadius);
  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.outerStroke;
  ctx.stroke();
  ctx.restore();
}
