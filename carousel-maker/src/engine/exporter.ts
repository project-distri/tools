import { getPlatformSpec } from '../presets/platforms';
import { ensureFontPairingReady } from '../presets/themes';
import type { BrandKit, CarouselDeck } from '../types/carousel';
import { preloadDeckImages, renderSlideToCanvas } from './slideRenderer';

const MAX_BROWSER_CANVAS_DIM = 4096;
const LINKEDIN_MAX_PDF_BYTES = 100 * 1024 * 1024;

export interface ExportResult {
  blob: Blob;
  filename: string;
  slideCount: number;
  estimatedTextMode: 'jpeg-2x-pdf' | 'srgb-1080-zip';
  sizeBytes: number;
  qualityDowngraded?: boolean;
}

function slugifyFilename(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'carousel'
  );
}

/**
 * Estimates LinkedIn PDF byte footprint (used in preflight checks & unit tests):
 * JPEG 0.92 @ 2x averages ~0.45 MB per slide vs ~16.7 MB uncompressed 2x bitmap.
 */
export function estimatePdfSizeMb(slideCount: number, jpegQuality = 0.92): number {
  const perSlideMb = jpegQuality >= 0.9 ? 0.45 : 0.32;
  return Number((slideCount * perSlideMb).toFixed(2));
}

function clampCanvasScale(w: number, h: number, desiredDpr: number): number {
  const maxDim = Math.max(w, h);
  if (maxDim * desiredDpr <= MAX_BROWSER_CANVAS_DIM) return desiredDpr;
  return MAX_BROWSER_CANVAS_DIM / maxDim;
}

async function yieldToMainThread(): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
}

export async function exportCarouselPdf(
  deck: CarouselDeck,
  brandKit: BrandKit,
  onProgress?: (current: number, total: number) => void
): Promise<ExportResult> {
  const spec = getPlatformSpec(deck.platformId);
  const visibleIndices = deck.slides
    .map((s, idx) => ({ s, idx }))
    .filter(({ s }) => !s.hidden);
  const slidesToExport = visibleIndices.length > 0 ? visibleIndices : [{ s: deck.slides[0]!, idx: 0 }];

  const customFonts = [brandKit.customHeadingFont, brandKit.customBodyFont].filter(
    (f): f is NonNullable<typeof f> => Boolean(f)
  );
  await ensureFontPairingReady(brandKit.fontPairingId, customFonts);
  const images = await preloadDeckImages(deck.slides, brandKit);

  const dpr = clampCanvasScale(spec.width, spec.height, 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(spec.width * dpr);
  canvas.height = Math.round(spec.height * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize export Canvas 2D context');

  const { jsPDF } = await import('jspdf');

  const encodePass = async (jpegQuality: number): Promise<Blob> => {
    const orientation = spec.width > spec.height ? 'l' : 'p';
    const pdf = new jsPDF({
      orientation,
      unit: 'px',
      format: [spec.width, spec.height],
      hotfixes: ['px_scaling'],
      compress: true,
    });

    for (let i = 0; i < slidesToExport.length; i++) {
      onProgress?.(i + 1, slidesToExport.length);
      const { idx } = slidesToExport[i]!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, spec.width, spec.height);

      await renderSlideToCanvas(ctx, {
        deck,
        slideIndex: idx,
        brandKit,
        spec,
        images,
        includeSafeZones: false,
      });

      const jpegDataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
      if (i > 0) {
        pdf.addPage([spec.width, spec.height], orientation);
      }
      pdf.addImage(jpegDataUrl, 'JPEG', 0, 0, spec.width, spec.height, undefined, 'FAST');
      await yieldToMainThread();
    }

    return pdf.output('blob');
  };

  let qualityDowngraded = false;
  let blob = await encodePass(0.92);
  if (blob.size > LINKEDIN_MAX_PDF_BYTES * 0.95) {
    qualityDowngraded = true;
    blob = await encodePass(0.84);
  }

  return {
    blob,
    filename: `${slugifyFilename(deck.title)}-${slidesToExport.length}-slides.pdf`,
    slideCount: slidesToExport.length,
    estimatedTextMode: 'jpeg-2x-pdf',
    sizeBytes: blob.size,
    qualityDowngraded,
  };
}

export async function exportCarouselZip(
  deck: CarouselDeck,
  brandKit: BrandKit,
  onProgress?: (current: number, total: number) => void
): Promise<ExportResult> {
  const spec = getPlatformSpec(deck.platformId);
  const visibleIndices = deck.slides
    .map((s, idx) => ({ s, idx }))
    .filter(({ s }) => !s.hidden);
  const slidesToExport = visibleIndices.length > 0 ? visibleIndices : [{ s: deck.slides[0]!, idx: 0 }];

  const customFonts = [brandKit.customHeadingFont, brandKit.customBodyFont].filter(
    (f): f is NonNullable<typeof f> => Boolean(f)
  );
  await ensureFontPairingReady(brandKit.fontPairingId, customFonts);
  const images = await preloadDeckImages(deck.slides, brandKit);

  const canvas = document.createElement('canvas');
  // Exact 1080px / 1200px platform native pixel resolution (avoids Instagram downscaling bloat)
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize ZIP Canvas 2D context');

  const files: Record<string, Uint8Array> = {};
  const mime = deck.zipImageFormat === 'png' ? 'image/png' : 'image/jpeg';
  const ext = deck.zipImageFormat === 'png' ? 'png' : 'jpg';

  for (let i = 0; i < slidesToExport.length; i++) {
    onProgress?.(i + 1, slidesToExport.length);
    const { idx } = slidesToExport[i]!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, spec.width, spec.height);

    await renderSlideToCanvas(ctx, {
      deck,
      slideIndex: idx,
      brandKit,
      spec,
      images,
      includeSafeZones: false,
    });

    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Canvas encoding failed'))),
        mime,
        deck.zipImageFormat === 'jpeg' ? 0.92 : undefined
      )
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const name = `${String(i + 1).padStart(2, '0')}-${spec.id}.${ext}`;
    files[name] = bytes;
    await yieldToMainThread();
  }

  const { zipSync } = await import('fflate');

  const zipped = zipSync(files, { level: 6 });
  const zipBlob = new Blob([new Uint8Array(zipped)], { type: 'application/zip' });

  return {
    blob: zipBlob,
    filename: `${slugifyFilename(deck.title)}-${spec.id}.zip`,
    slideCount: slidesToExport.length,
    estimatedTextMode: 'srgb-1080-zip',
    sizeBytes: zipBlob.size,
  };
}

/**
 * Bidirectional Image-to-PDF Converter (`igli`-style): bundles dropped IG/X PNG/JPG slides
 * directly into a crisp LinkedIn PDF in seconds inside the browser.
 */
export async function bundleImagesToLinkedInPdf(options: {
  imagesDataUrls: string[];
  targetMode: 'linkedin-4x5' | 'universal-1x1' | 'native';
  backgroundColor?: string;
}): Promise<Blob> {
  const { imagesDataUrls, targetMode, backgroundColor = '#0B1020' } = options;
  if (imagesDataUrls.length === 0) {
    throw new Error('Add at least one image before bundling PDF');
  }

  const loadedImgs = await Promise.all(
    imagesDataUrls.map(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img;
    })
  );

  const pageW =
    targetMode === 'linkedin-4x5'
      ? 1080
      : targetMode === 'universal-1x1'
        ? 1080
        : loadedImgs[0]!.naturalWidth || 1080;
  const pageH =
    targetMode === 'linkedin-4x5'
      ? 1350
      : targetMode === 'universal-1x1'
        ? 1080
        : loadedImgs[0]!.naturalHeight || 1350;

  const dpr = clampCanvasScale(pageW, pageH, 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(pageW * dpr);
  canvas.height = Math.round(pageH * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize Image-to-PDF canvas');

  const { jsPDF } = await import('jspdf');
  const orientation = pageW > pageH ? 'l' : 'p';
  const pdf = new jsPDF({
    orientation,
    unit: 'px',
    format: [pageW, pageH],
    hotfixes: ['px_scaling'],
    compress: true,
  });

  for (let i = 0; i < loadedImgs.length; i++) {
    const img = loadedImgs[i]!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, pageW, pageH);

    const scale = Math.min(pageW / img.naturalWidth, pageH / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, (pageW - dw) / 2, (pageH - dh) / 2, dw, dh);

    const jpegUrl = canvas.toDataURL('image/jpeg', 0.92);
    if (i > 0) pdf.addPage([pageW, pageH], orientation);
    pdf.addImage(jpegUrl, 'JPEG', 0, 0, pageW, pageH, undefined, 'FAST');
    await yieldToMainThread();
  }

  return pdf.output('blob');
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
