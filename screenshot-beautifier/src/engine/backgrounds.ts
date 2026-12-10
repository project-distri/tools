import type { BackgroundConfig } from '../types/studio';
import { hexToRgb } from './analysis';

let cachedNoiseTile: HTMLCanvasElement | null = null;

/**
 * Generates a tileable 256x256 OffscreenCanvas monochrome grain tile centered around 128 (Section 5.3)
 */
export function getCached256NoiseTile(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (cachedNoiseTile) return cachedNoiseTile;

  const size = 256;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const ctx = tile.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const d = img.data;
  let seed = 0x5a7b9c11;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const centered = 98 + ((seed >>> 24) % 60);
    d[i] = centered;
    d[i + 1] = centered;
    d[i + 2] = centered;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  cachedNoiseTile = tile;
  return cachedNoiseTile;
}

function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawBuiltinWallpaper(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  wallpaperId: string
) {
  if (wallpaperId === 'wall-monterey') {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#082F49');
    g.addColorStop(0.5, '#1E1B4B');
    g.addColorStop(1, '#312E81');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const wave = ctx.createRadialGradient(w * 0.72, h * 0.25, 0, w * 0.72, h * 0.25, w * 0.75);
    wave.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
    wave.addColorStop(0.6, 'rgba(99, 102, 241, 0.25)');
    wave.addColorStop(1, 'transparent');
    ctx.fillStyle = wave;
    ctx.fillRect(0, 0, w, h);
  } else if (wallpaperId === 'wall-studio-silk') {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#F8FAFC');
    g.addColorStop(1, '#CBD5E1');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const r = ctx.createRadialGradient(w * 0.3, h * 0.22, 0, w * 0.3, h * 0.22, w * 0.7);
    r.addColorStop(0, 'rgba(224, 231, 255, 0.9)');
    r.addColorStop(1, 'transparent');
    ctx.fillStyle = r;
    ctx.fillRect(0, 0, w, h);
  } else if (wallpaperId === 'wall-neon-horizon') {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#09090B');
    g.addColorStop(1, '#3B0764');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const r = ctx.createRadialGradient(w * 0.5, h * 0.85, 0, w * 0.5, h * 0.85, w * 0.7);
    r.addColorStop(0, 'rgba(236, 72, 153, 0.65)');
    r.addColorStop(1, 'transparent');
    ctx.fillStyle = r;
    ctx.fillRect(0, 0, w, h);
  } else {
    // Sonoma Twilight default
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#1E1B4B');
    g.addColorStop(0.55, '#6D28D9');
    g.addColorStop(1, '#831843');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const sun = ctx.createRadialGradient(w * 0.25, h * 0.22, 0, w * 0.25, h * 0.22, w * 0.65);
    sun.addColorStop(0, 'rgba(251, 146, 60, 0.75)');
    sun.addColorStop(1, 'transparent');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);
  }
}

export function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: BackgroundConfig,
  customWallpaperSource?: CanvasImageSource | null,
  forceTransparent = false
): void {
  ctx.clearRect(0, 0, width, height);
  if (forceTransparent || config.mode === 'transparent') {
    return;
  }

  if (config.mode === 'solid' || config.mode === 'pattern') {
    ctx.fillStyle = config.solidColor;
    ctx.fillRect(0, 0, width, height);

    if (config.mode === 'pattern' && config.patternType !== 'none') {
      ctx.save();
      ctx.strokeStyle = rgba(config.patternColor || '#FFFFFF', config.patternOpacity);
      ctx.fillStyle = rgba(config.patternColor || '#FFFFFF', config.patternOpacity);
      const step = 28;
      if (config.patternType === 'dots') {
        for (let y = step / 2; y < height; y += step) {
          for (let x = step / 2; x < width; x += step) {
            ctx.beginPath();
            ctx.arc(x, y, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (config.patternType === 'grid') {
        ctx.lineWidth = 1;
        for (let x = 0; x <= width; x += step) {
          ctx.beginPath();
          ctx.moveTo(x + 0.5, 0);
          ctx.lineTo(x + 0.5, height);
          ctx.stroke();
        }
        for (let y = 0; y <= height; y += step) {
          ctx.beginPath();
          ctx.moveTo(0, y + 0.5);
          ctx.lineTo(width, y + 0.5);
          ctx.stroke();
        }
      } else {
        ctx.lineWidth = 1.5;
        for (let i = -height; i < width + height; i += 22) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i + height, height);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  } else if (config.mode === 'linear') {
    const rad = ((config.linearAngle - 90) * Math.PI) / 180;
    const cx = width / 2;
    const cy = height / 2;
    const half = Math.hypot(width, height) / 2;
    const grad = ctx.createLinearGradient(
      cx - Math.cos(rad) * half,
      cy - Math.sin(rad) * half,
      cx + Math.cos(rad) * half,
      cy + Math.sin(rad) * half
    );
    config.linearStops.forEach((s) => grad.addColorStop(s.offset, s.color));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (config.mode === 'radial') {
    const c1 = config.linearStops[0]?.color ?? config.meshBaseColor;
    const c2 = config.linearStops[1]?.color ?? config.solidColor;
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.4,
      0,
      width * 0.5,
      height * 0.5,
      Math.hypot(width, height) * 0.58
    );
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (config.mode === 'wallpaper') {
    ctx.save();
    if (config.imageBlur > 0) {
      ctx.filter = `blur(${config.imageBlur}px)`;
    }
    if (customWallpaperSource) {
      const iw = (customWallpaperSource as HTMLImageElement).naturalWidth || (customWallpaperSource as HTMLCanvasElement).width || width;
      const ih = (customWallpaperSource as HTMLImageElement).naturalHeight || (customWallpaperSource as HTMLCanvasElement).height || height;
      const cover = Math.max(width / Math.max(1, iw), height / Math.max(1, ih));
      const dw = iw * cover;
      const dh = ih * cover;
      ctx.drawImage(customWallpaperSource, (width - dw) / 2, (height - dh) / 2, dw, dh);
    } else {
      drawBuiltinWallpaper(ctx, width, height, config.wallpaperId);
    }
    ctx.restore();
  } else {
    // Mesh Gradient (solid base + 4..6 radial color stops)
    ctx.fillStyle = config.meshBaseColor;
    ctx.fillRect(0, 0, width, height);
    const diag = Math.hypot(width, height);
    for (const pt of config.meshPoints.slice(0, 6)) {
      const px = pt.x * width;
      const py = pt.y * height;
      const pr = Math.max(90, pt.radius * diag * 0.65);
      const grad = ctx.createRadialGradient(px, py, 0, px, py, pr);
      grad.addColorStop(0, rgba(pt.color, 0.85));
      grad.addColorStop(0.55, rgba(pt.color, 0.36));
      grad.addColorStop(1, rgba(pt.color, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
  }

  // Optional Vignette
  if (config.vignetteOpacity > 0) {
    const vig = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.35,
      width / 2,
      height / 2,
      Math.hypot(width, height) * 0.56
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(0,0,0,${Math.min(0.6, config.vignetteOpacity)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }

  // Anti-banding tileable 256x256 film grain (Section 5.3)
  const grain = Math.max(0, Math.min(0.25, config.grainOpacity));
  if (grain > 0) {
    const noiseTile = getCached256NoiseTile();
    if (noiseTile) {
      const pattern = ctx.createPattern(noiseTile, 'repeat');
      if (pattern) {
        ctx.save();
        ctx.globalCompositeOperation = 'overlay';
        ctx.globalAlpha = grain;
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    }
  }
}
