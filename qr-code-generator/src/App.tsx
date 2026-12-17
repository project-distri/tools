/**
 * @module App
 * Root Application Shell for Never-Expiring Static QR & Photo QR Studio.
 * Coordinates URL/UTM building, ISO/IEC 18004 matrix analysis, bitmap decoding for Photo QR & logos,
 * closed-loop 6-axis jsQR stress verification, and SVG/PNG downloads.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DistriDashBridge } from './components/DistriDashBridge';
import { Header } from './components/Header';
import { QrControls, type QrEditorTab } from './components/QrControls';
import { QrPreviewStage } from './components/QrPreviewStage';
import {
  createExampleToolState,
  createInitialToolState,
  SAMPLE_PREVIEW_URL,
} from './data/presets';
import {
  copyTextToClipboard,
  downloadFramedCardPng,
  downloadQrFile,
  renderQrToRgbaForVerification,
} from './lib/export';
import { createSampleCenterLogoDataUrl, loadImageElement } from './lib/logoLoader';
import { analyzeQrMatrix, resolveEffectiveEcLevel } from './lib/matrixAnalyzer';
import {
  runScanStressVerification,
  type FixActionKind,
  type ScanStressReport,
} from './lib/scanVerifier';
import {
  getEmbedBookmarkBaseUrl,
  isEmbedMode,
  observeEmbedHeight,
  subscribeToParentTheme,
} from '../../shared/embed';
import {
  encodeStateToHash,
  loadInitialTheme,
  loadInitialToolState,
  persistToolState,
  saveTheme,
} from './lib/storage';
import { buildQrTargetUrl } from './lib/urlBuilder';
import type { QrToolState, ThemeMode } from './types/qr';

/**
 * Root studio component orchestrating URL/UTM resolution, ISO matrix inspection, async
 * photo/logo decoding, debounced 6-axis verification, and framed or standalone exports.
 */
export function App() {
  const [state, setState] = useState<QrToolState>(() => loadInitialToolState());
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [activeTab, setActiveTab] = useState<QrEditorTab>('link');
  const [bookmarkCopied, setBookmarkCopied] = useState(false);

  const [photoImg, setPhotoImg] = useState<HTMLImageElement | null>(null);
  const [logoImg, setLogoImg] = useState<HTMLImageElement | null>(null);
  const [stressReport, setStressReport] = useState<ScanStressReport | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyNonce, setVerifyNonce] = useState(0);

  const embed = isEmbedMode();
  const shellRef = useRef<HTMLDivElement>(null);

  useEffect(() => subscribeToParentTheme(setTheme), []);
  useEffect(() => observeEmbedHeight(shellRef.current), []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  // Debounce localStorage + URL #s= hash writes so rapid typing/sliders don't thrash history.replaceState
  useEffect(() => {
    const timer = window.setTimeout(() => {
      persistToolState(state);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Decode Photo QR background bitmap cleanly when uploaded
  useEffect(() => {
    let active = true;
    const src = state.style.renderMode === 'photo' ? state.style.photoDataUrl : '';
    if (!src) {
      setPhotoImg(null);
      return;
    }
    loadImageElement(src).then((img) => {
      if (active) setPhotoImg(img);
    });
    return () => {
      active = false;
    };
  }, [state.style.renderMode, state.style.photoDataUrl]);

  // Decode center brand logo bitmap cleanly for Photo QR Canvas overlay
  useEffect(() => {
    let active = true;
    const { logoMode, uploadedLogoDataUrl, renderMode, photoDarkTint, fgColor } = state.style;
    const logoSrc =
      logoMode === 'uploaded' && uploadedLogoDataUrl
        ? uploadedLogoDataUrl
        : logoMode === 'sample'
          ? createSampleCenterLogoDataUrl(renderMode === 'photo' ? photoDarkTint : fgColor)
          : '';
    if (!logoSrc) {
      setLogoImg(null);
      return;
    }
    loadImageElement(logoSrc).then((img) => {
      if (active) setLogoImg(img);
    });
    return () => {
      active = false;
    };
  }, [
    state.style.logoMode,
    state.style.uploadedLogoDataUrl,
    state.style.renderMode,
    state.style.photoDarkTint,
    state.style.fgColor,
  ]);

  const urlResult = useMemo(
    () => buildQrTargetUrl(state.destinationUrl, state.utm),
    [state.destinationUrl, state.utm]
  );

  const encodedUrl = urlResult.isValid ? urlResult.finalUrl : '';
  const targetData = encodedUrl || SAMPLE_PREVIEW_URL;

  const resolvedEc = resolveEffectiveEcLevel(state.style.ecLevel, state.style);
  const matrixSnapshot = useMemo(
    () => analyzeQrMatrix(targetData, resolvedEc),
    [targetData, resolvedEc]
  );

  // Debounced closed-loop 6-axis jsQR verification after style/URL settles (240ms keeps slider drags fluid)
  useEffect(() => {
    let cancelled = false;
    setIsVerifying(true);
    const timer = window.setTimeout(async () => {
      try {
        // Verify at 512px before downsampling inside scanVerifier so fine halftone dots rasterize accurately
        const sizePx = 512;
        const rgba = await renderQrToRgbaForVerification(
          targetData,
          state.style,
          sizePx,
          matrixSnapshot
        );
        if (cancelled) return;
        const report = runScanStressVerification(
          rgba,
          sizePx,
          targetData,
          state.style,
          matrixSnapshot
        );
        if (!cancelled) {
          setStressReport(report);
        }
      } catch {
        // Ignore transient raster failures in restricted test environments
      } finally {
        if (!cancelled) {
          setIsVerifying(false);
        }
      }
    }, 240);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [targetData, state.style, matrixSnapshot, photoImg, logoImg, verifyNonce]);

  const handleApplyStressFix = useCallback((fix: FixActionKind) => {
    setState((prev) => {
      const next = { ...prev.style };
      if (fix === 'boost-contrast') {
        if (next.renderMode === 'photo') {
          next.photoDarkTint = '#09090b';
          next.photoLightTint = '#ffffff';
        } else {
          next.fgColor = '#09090b';
          next.fgColor2 = '#1e1b4b';
          next.bgColor = '#ffffff';
        }
      } else if (fix === 'restore-margin') {
        next.marginPreset = 'standard';
      } else if (fix === 'reduce-logo') {
        next.logoScale = 0.26;
      } else if (fix === 'boost-ec-high') {
        next.ecLevel = 'H';
      } else if (fix === 'sharpen-halftone') {
        next.halftoneDotScale = Math.min(0.68, Math.max(next.halftoneDotScale + 0.06, 0.62));
        next.photoOpacity = Math.min(next.photoOpacity, 0.78);
      }
      return { ...prev, style: next };
    });
  }, []);

  const handleDownload = async (ext: 'svg' | 'png') => {
    await downloadQrFile(
      targetData,
      state.style,
      state.exportSize,
      state.downloadFilename,
      ext
    );
  };

  const handleDownloadCard = async (context: 'slide' | 'flyer') => {
    await downloadFramedCardPng({
      context,
      encodedUrl: targetData,
      style: state.style,
      cardCopy: state.cardCopy,
      filename: state.downloadFilename,
    });
  };

  const handleCopyBookmark = async () => {
    const hash = encodeStateToHash(state);
    const fullUrl = `${getEmbedBookmarkBaseUrl()}${hash}`;
    const ok = await copyTextToClipboard(fullUrl);
    if (ok) {
      setBookmarkCopied(true);
      window.setTimeout(() => setBookmarkCopied(false), 2000);
    }
  };

  return (
    <div
      ref={shellRef}
      className={
        embed
          ? 'bg-transparent text-zinc-950 dark:text-zinc-50'
          : 'min-h-screen bg-zinc-50 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50'
      }
    >
      <Header
        theme={theme}
        isEmbed={embed}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        onLoadExample={() => setState(createExampleToolState())}
        onCopyBookmark={handleCopyBookmark}
        bookmarkCopied={bookmarkCopied}
        onReset={() => setState(createInitialToolState())}
      />

      <main className={embed ? 'w-full px-[4px] pb-4' : 'mx-auto max-w-7xl px-4 py-6 sm:px-6'}>
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Left Tabbed Studio Editor */}
          <div className="lg:col-span-5">
            <QrControls
              activeTab={activeTab}
              destinationUrl={state.destinationUrl}
              utm={state.utm}
              style={state.style}
              matrix={matrixSnapshot}
              exportSize={state.exportSize}
              downloadFilename={state.downloadFilename}
              urlResult={urlResult}
              onTabChange={setActiveTab}
              onDestinationUrlChange={(destinationUrl) =>
                setState((prev) => ({ ...prev, destinationUrl }))
              }
              onUtmChange={(utm) => setState((prev) => ({ ...prev, utm }))}
              onStyleChange={(style) => setState((prev) => ({ ...prev, style }))}
              onExportSizeChange={(exportSize) =>
                setState((prev) => ({ ...prev, exportSize }))
              }
              onFilenameChange={(downloadFilename) =>
                setState((prev) => ({ ...prev, downloadFilename }))
              }
              onDownload={handleDownload}
            />
          </div>

          {/* Right Preview Stage + 6-Axis Verifier + DistriDash Bridge */}
          <div className="space-y-5 lg:col-span-7">
            <QrPreviewStage
              encodedUrl={encodedUrl}
              hasCustomUrl={urlResult.isValid}
              style={state.style}
              cardCopy={state.cardCopy}
              exportSize={state.exportSize}
              matrix={matrixSnapshot}
              photoImg={photoImg}
              logoImg={logoImg}
              stressReport={stressReport}
              isVerifying={isVerifying}
              onCardCopyChange={(cardCopy) => setState((prev) => ({ ...prev, cardCopy }))}
              onDownload={handleDownload}
              onDownloadCard={handleDownloadCard}
              onLoadExample={() => setState(createExampleToolState())}
              onRerunStressCheck={() => setVerifyNonce((n) => n + 1)}
              onApplyStressFix={handleApplyStressFix}
            />

            <DistriDashBridge />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
