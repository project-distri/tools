/**
 * @module App
 * @description Root application shell coordinating persisted card/meta state,
 * embed-host theme & height synchronization, async logo decoding, offscreen
 * `1200×630` PNG export, and the two-column editor/preview workspace.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { CanvasPreview } from './components/CanvasPreview';
import { CardControls, type EditorTab } from './components/CardControls';
import { DistriDashBridge } from './components/DistriDashBridge';
import { Header } from './components/Header';
import { MetaTagOutput } from './components/MetaTagOutput';
import { createExampleToolState, createInitialToolState } from './data/presets';
import { OG_HEIGHT, OG_WIDTH, renderSocialCardToCanvas } from './lib/canvasRenderer';
import { copyTextToClipboard, downloadCanvasAsPng } from './lib/export';
import {
  getEmbedBookmarkBaseUrl,
  isEmbedMode,
  observeEmbedHeight,
  subscribeToParentTheme,
} from '../../shared/embed';
import { loadImageElement } from './lib/logoLoader';
import {
  encodeStateToHash,
  loadInitialTheme,
  loadInitialToolState,
  persistToolState,
  saveTheme,
} from './lib/storage';
import type { SocialCardToolState, ThemeMode } from './types/socialCard';

/**
 * Top-level Social Card (`og:image`) & Meta Tag Generator application component.
 */
export function App() {
  const [state, setState] = useState<SocialCardToolState>(() => loadInitialToolState());
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [activeTab, setActiveTab] = useState<EditorTab>('content');
  const [uploadedImg, setUploadedImg] = useState<HTMLImageElement | null>(null);
  const [bookmarkCopied, setBookmarkCopied] = useState(false);
  const [renderInfo, setRenderInfo] = useState({
    headlineTruncated: false,
    subtextTruncated: false,
  });
  const embed = isEmbedMode();

  const shellRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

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

  // Debounce persistence so rapid typing or color-picker drags do not thrash localStorage or history.replaceState.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      persistToolState(state);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [state]);

  useEffect(() => {
    let active = true;
    const src = state.card.uploadedLogoDataUrl;
    if (!src) {
      setUploadedImg(null);
      return;
    }

    loadImageElement(src)
      .then((img) => {
        // Ignore stale decode completions if the user swapped or cleared the logo mid-flight.
        if (active) {
          setUploadedImg(img);
        }
      })
      .catch(() => {
        if (active) {
          setUploadedImg(null);
        }
      });

    return () => {
      active = false;
    };
  }, [state.card.uploadedLogoDataUrl]);

  // Bail out when truncation flags match previous values to break render -> CanvasPreview effect loops.
  const handleRenderInfo = useCallback(
    (next: { headlineTruncated: boolean; subtextTruncated: boolean }) => {
      setRenderInfo((prev) =>
        prev.headlineTruncated === next.headlineTruncated &&
        prev.subtextTruncated === next.subtextTruncated
          ? prev
          : next
      );
    },
    []
  );

  // Render onto a dedicated offscreen 1200x630 canvas so stage safe-zone guides never leak into exported PNGs.
  const handleDownloadPng = async () => {
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = OG_WIDTH;
    exportCanvas.height = OG_HEIGHT;
    const ctx = exportCanvas.getContext('2d');
    if (!ctx) {
      return;
    }

    renderSocialCardToCanvas(ctx, state.card, uploadedImg, {
      showSafeGuides: false,
      showSampleWhenEmpty: true,
    });
    await downloadCanvasAsPng(exportCanvas, state.meta.downloadFilename);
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
          {/* Left Tabbed Editor */}
          <div className="lg:col-span-5">
            <CardControls
              activeTab={activeTab}
              card={state.card}
              meta={state.meta}
              headlineTruncated={renderInfo.headlineTruncated}
              subtextTruncated={renderInfo.subtextTruncated}
              onTabChange={setActiveTab}
              onCardChange={(card) => setState((prev) => ({ ...prev, card }))}
              onMetaChange={(meta) => setState((prev) => ({ ...prev, meta }))}
              onDownloadPng={handleDownloadPng}
            />
          </div>

          {/* Right Studio Preview Stage, Meta Output & Bridge */}
          <div className="space-y-5 lg:col-span-7">
            <CanvasPreview
              card={state.card}
              meta={state.meta}
              uploadedImg={uploadedImg}
              canvasRef={canvasRef}
              onRenderInfo={handleRenderInfo}
              onDownloadPng={handleDownloadPng}
              onLoadExample={() => setState(createExampleToolState())}
            />

            <MetaTagOutput
              card={state.card}
              meta={state.meta}
              onEditMetaUrls={() => setActiveTab('meta')}
            />

            <DistriDashBridge />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
