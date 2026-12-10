import { useEffect, useMemo, useRef, useState } from 'react';
import { DistriDashBridge } from './components/DistriDashBridge';
import { Header } from './components/Header';
import { QrControls, type QrEditorTab } from './components/QrControls';
import { QrPreviewStage } from './components/QrPreviewStage';
import {
  createExampleToolState,
  createInitialToolState,
  SAMPLE_PREVIEW_URL,
} from './data/presets';
import { copyTextToClipboard, downloadQrFile } from './lib/export';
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

export function App() {
  const [state, setState] = useState<QrToolState>(() => loadInitialToolState());
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [activeTab, setActiveTab] = useState<QrEditorTab>('link');
  const [bookmarkCopied, setBookmarkCopied] = useState(false);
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

  useEffect(() => {
    const timer = window.setTimeout(() => {
      persistToolState(state);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [state]);

  const urlResult = useMemo(
    () => buildQrTargetUrl(state.destinationUrl, state.utm),
    [state.destinationUrl, state.utm]
  );

  const encodedUrl = urlResult.isValid ? urlResult.finalUrl : '';

  const handleDownload = async (ext: 'svg' | 'png') => {
    const targetData = encodedUrl || SAMPLE_PREVIEW_URL;
    await downloadQrFile(
      targetData,
      state.style,
      state.exportSize,
      state.downloadFilename,
      ext
    );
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
            <QrControls
              activeTab={activeTab}
              destinationUrl={state.destinationUrl}
              utm={state.utm}
              style={state.style}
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

          {/* Right Studio Preview Stage & Bridge */}
          <div className="space-y-5 lg:col-span-7">
            <QrPreviewStage
              encodedUrl={encodedUrl}
              hasCustomUrl={urlResult.isValid}
              style={state.style}
              exportSize={state.exportSize}
              onDownload={handleDownload}
              onLoadExample={() => setState(createExampleToolState())}
            />

            <DistriDashBridge />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
