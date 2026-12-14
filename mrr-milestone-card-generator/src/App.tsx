/**
 * @module App
 * Root Application Shell for Build-in-Public MRR & Milestone Card Generator.
 *
 * Architectural Flow:
 * - Loads initial state from URL `#mrr=` bookmark -> `?preset=` SEO spoke -> LocalStorage -> clean blank state.
 * - Coordinates debounced storage persistence, product logo HTMLImageElement decoding, 2x PNG export,
 *   Safari-safe clipboard copying, Verified Badge modal gating, Companion Post Writer, and DistriDash Bridge.
 */
import { useEffect, useMemo, useState } from 'react';
import { CardPreviewStage } from './components/CardPreviewStage';
import { DistriDashBridge } from './components/DistriDashBridge';
import { Header } from './components/Header';
import { MilestoneControls, type ControlsTabId } from './components/MilestoneControls';
import { PostExportToast, type MilestoneExportNotice } from './components/PostExportToast';
import { PostWriterAndCalcs } from './components/PostWriterAndCalcs';
import { VerifiedBadgeModal } from './components/VerifiedBadgeModal';
import { buildCompanionPosts } from './engine/postTemplates';
import {
  copyPngToClipboardSafe,
  copyTextToClipboard,
  renderMilestonePngBlob,
  triggerPngDownload,
} from './lib/export';
import { loadImageElement } from './lib/logoLoader';
import {
  encodeCardStateToHash,
  loadInitialCardState,
  loadInitialTheme,
  persistCardState,
  saveTheme,
} from './lib/storage';
import { createExampleCardState, createInitialCardState } from './presets/milestones';
import type { MilestoneCardState, ThemeMode } from './types/card';

export function App() {
  const [state, setState] = useState<MilestoneCardState>(() => loadInitialCardState());
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [activeTab, setActiveTab] = useState<ControlsTabId>('milestone');
  const [uploadedImg, setUploadedImg] = useState<HTMLImageElement | null>(null);
  const [bookmarkCopied, setBookmarkCopied] = useState(false);
  const [copiedImageState, setCopiedImageState] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const [isExporting, setIsExporting] = useState(false);
  const [verifiedModalOpen, setVerifiedModalOpen] = useState(false);
  const [exportNotice, setExportNotice] = useState<MilestoneExportNotice | null>(null);
  const [selectedPostIdx, setSelectedPostIdx] = useState(0);

  // Sync Tailwind `.dark` root class + local theme preference
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    root.setAttribute('data-theme', theme);
    saveTheme(theme);
  }, [theme]);

  // Debounced LocalStorage draft persistence
  useEffect(() => {
    const t = window.setTimeout(() => persistCardState(state), 180);
    return () => window.clearTimeout(t);
  }, [state]);

  // Decode uploaded product logo DataURL asynchronously into an HTMLImageElement for Canvas
  useEffect(() => {
    let active = true;
    const src = state.uploadedLogoDataUrl;
    if (!src) {
      setUploadedImg(null);
      return;
    }
    loadImageElement(src)
      .then((img) => {
        if (active) setUploadedImg(img);
      })
      .catch(() => {
        if (active) setUploadedImg(null);
      });
    return () => {
      active = false;
    };
  }, [state.uploadedLogoDataUrl]);

  const activeTweetText = useMemo(() => {
    const drafts = buildCompanionPosts(state);
    return (drafts[selectedPostIdx] ?? drafts[0]!).text;
  }, [state, selectedPostIdx]);

  const handleDownloadPng = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const { blob, width, height } = await renderMilestonePngBlob(state, uploadedImg, 2);
      triggerPngDownload(blob, state.exportFilename || state.milestoneBadge || 'milestone-card');
      setExportNotice({
        actionLabel: 'Downloaded crisp 2× PNG',
        dimensionsLabel: `${width}×${height}`,
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyImage = async () => {
    if (isExporting) return;
    setIsExporting(true);
    let capturedDims = '';
    try {
      const result = await copyPngToClipboardSafe(async () => {
        const res = await renderMilestonePngBlob(state, uploadedImg, 2);
        capturedDims = `${res.width}×${res.height}`;
        return res.blob;
      });
      if (result === 'copied') {
        setCopiedImageState('copied');
        setExportNotice({
          actionLabel: 'Card copied to clipboard',
          dimensionsLabel: capturedDims || '2× PNG',
        });
        window.setTimeout(() => setCopiedImageState('idle'), 2000);
      } else {
        setCopiedImageState('fallback');
        await handleDownloadPng();
        window.setTimeout(() => setCopiedImageState('idle'), 2000);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyBookmark = async () => {
    const hash = encodeCardStateToHash(state);
    const fullUrl = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
    try {
      window.history.replaceState(null, '', hash);
    } catch {
      // Ignore restricted history state contexts
    }
    const ok = await copyTextToClipboard(fullUrl);
    if (ok) {
      setBookmarkCopied(true);
      window.setTimeout(() => setBookmarkCopied(false), 2000);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50">
      <Header
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onLoadExample={() => setState(createExampleCardState())}
        onCopyBookmark={() => void handleCopyBookmark()}
        bookmarkCopied={bookmarkCopied}
        onReset={() => setState(createInitialCardState())}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Left Configuration Rail (5 cols) */}
          <div className="lg:col-span-5">
            <MilestoneControls
              state={state}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              onChange={setState}
              onOpenVerifiedModal={() => setVerifiedModalOpen(true)}
            />
          </div>

          {/* Right Live Preview Stage + Prominent Bottom-Right Bridge + Post Writer & Calculators (7 cols) */}
          <div className="space-y-5 lg:col-span-7">
            <CardPreviewStage
              state={state}
              uploadedImg={uploadedImg}
              copiedState={copiedImageState}
              isExporting={isExporting}
              onChangeRatio={(ratioId) => setState((prev) => ({ ...prev, ratioId }))}
              onCopyImage={() => void handleCopyImage()}
              onDownloadPng={() => void handleDownloadPng()}
              onLoadExample={() => setState(createExampleCardState())}
              tweetIntentText={activeTweetText}
            />

            <DistriDashBridge />

            <PostWriterAndCalcs
              state={state}
              selectedFrameworkIdx={selectedPostIdx}
              onSelectFramework={setSelectedPostIdx}
            />
          </div>
        </div>
      </main>

      <VerifiedBadgeModal open={verifiedModalOpen} onClose={() => setVerifiedModalOpen(false)} />

      <PostExportToast notice={exportNotice} onDismiss={() => setExportNotice(null)} />
    </div>
  );
}

export default App;
