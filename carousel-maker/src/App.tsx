import { useCallback, useEffect, useState } from 'react';
import { getInitialEmbedTheme, isEmbedMode, subscribeToParentTheme } from '../../shared/embed';
import { ByoAiDrawer } from './components/LeftRail/ByoAiDrawer';
import { CaptionComposer } from './components/LeftRail/CaptionComposer';
import { CsvImportModal } from './components/LeftRail/CsvImportModal';
import { MarkdownImportModal } from './components/LeftRail/MarkdownImportModal';
import { OutlineEditor } from './components/LeftRail/OutlineEditor';
import { BrandKitPanel } from './components/RightRail/BrandKitPanel';
import { LayoutSwitcher } from './components/RightRail/LayoutSwitcher';
import { ThemeContrastPanel } from './components/RightRail/ThemeContrastPanel';
import { Filmstrip } from './components/Stage/Filmstrip';
import { SlideStage } from './components/Stage/SlideStage';
import { ImageToPdfModal } from './components/ImageToPdfModal';
import { PostExportToast, type PostExportNotice } from './components/PostExportToast';
import { TopBar } from './components/TopBar';
import {
  exportCarouselPdf,
  exportCarouselZip,
  triggerBrowserDownload,
} from './engine/exporter';
import { resolveBootPreset } from './state/bootPresets';
import {
  loadPersistedBrandKits,
  loadPersistedDeck,
  savePersistedBrandKits,
  savePersistedDeck,
} from './state/persistence';
import { useCarouselStore } from './state/store';
import type { TypographyGuardrailReport } from './types/carousel';

export function App() {
  const deck = useCarouselStore((s) => s.deck);
  const brandKits = useCarouselStore((s) => s.brandKits);
  const leftTab = useCarouselStore((s) => s.ui.leftTab);
  const setUi = useCarouselStore((s) => s.setUi);
  const hydrateState = useCarouselStore((s) => s.hydrateState);

  const [uiTheme, setUiTheme] = useState<'dark' | 'light'>(() => {
    const emb = getInitialEmbedTheme();
    if (emb) return emb;
    return 'dark';
  });
  const [hydrated, setHydrated] = useState(false);
  const [guardrailReport, setGuardrailReport] = useState<TypographyGuardrailReport | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [postExportNotice, setPostExportNotice] = useState<PostExportNotice | null>(null);
  const [mobileTab, setMobileTab] = useState<'stage' | 'outline' | 'brand'>('stage');

  // Theme sync with host iframe (?embed=1) & standalone root attribute
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(uiTheme);
    root.setAttribute('data-theme', uiTheme);
  }, [uiTheme]);

  useEffect(() => {
    const unsub = subscribeToParentTheme((theme) => {
      setUiTheme(theme);
    });
    return unsub;
  }, []);

  // Hydrate persisted IndexedDB / localStorage + apply ?preset= SEO spoke overrides
  useEffect(() => {
    let active = true;
    const init = async () => {
      const [loadedDeck, loadedKits] = await Promise.all([
        loadPersistedDeck(),
        loadPersistedBrandKits(),
      ]);
      if (!active) return;

      const boot = resolveBootPreset(window.location.search);
      const nextDeck = {
        ...loadedDeck,
        ...boot.deckPatch,
      };
      hydrateState(nextDeck, loadedKits);
      if (boot.openMarkdownImporter) {
        setUi({ markdownModalOpen: true });
      } else if (boot.focusCaptionTab) {
        setUi({ leftTab: 'caption' });
      }
      setHydrated(true);
    };
    void init();
    return () => {
      active = false;
    };
  }, [hydrateState, setUi]);

  // Persist deck & Brand Kits smoothly after edits
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      void savePersistedDeck(deck);
      void savePersistedBrandKits(brandKits);
    }, 250);
    return () => clearTimeout(t);
  }, [deck, brandKits, hydrated]);

  // Global Cmd/Ctrl + Z Undo / Redo outside editable inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isEditable =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        (activeEl instanceof HTMLElement && activeEl.isContentEditable);
      if (isEditable) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) useCarouselStore.temporal.getState().redo();
        else useCarouselStore.temporal.getState().undo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeKit = brandKits.find((k) => k.id === deck.brandKitId) ?? brandKits[0]!;

  const handleExport = useCallback(
    async (mode: 'pdf' | 'zip') => {
      if (isExporting) return;
      setIsExporting(true);
      try {
        const onProgress = (current: number, total: number) =>
          setUi({ exportProgress: { current, total } });

        const res =
          mode === 'pdf'
            ? await exportCarouselPdf(deck, activeKit, onProgress)
            : await exportCarouselZip(deck, activeKit, onProgress);

        triggerBrowserDownload(res.blob, res.filename);
        setPostExportNotice({
          filename: res.filename,
          sizeBytes: res.sizeBytes,
          slideCount: res.slideCount,
        });
      } finally {
        setIsExporting(false);
        setUi({ exportProgress: null });
      }
    },
    [deck, activeKit, isExporting, setUi]
  );

  const embedded = isEmbedMode();

  return (
    <div
      className="flex flex-col"
      style={{
        minHeight: embedded ? '820px' : '100vh',
        height: embedded ? '860px' : '100vh',
        backgroundColor: 'var(--surface-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      <TopBar
        onExportPrimary={(mode) => {
          void handleExport(mode);
        }}
        isExporting={isExporting}
        uiTheme={uiTheme}
        onToggleTheme={() => setUiTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      {/* Mobile Tab Selector (< lg) */}
      <div
        className="flex border-b px-2 py-1 lg:hidden"
        style={{
          backgroundColor: 'var(--surface-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        {(
          [
            { id: 'stage', label: 'Preview & Slides' },
            { id: 'outline', label: 'Write Outline' },
            { id: 'brand', label: 'Brand & Layout' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobileTab(tab.id)}
            className="flex-1 rounded-md py-1.5 text-xs font-semibold"
            style={{
              backgroundColor: mobileTab === tab.id ? 'var(--accent-primary)' : 'transparent',
              color: mobileTab === tab.id ? 'var(--accent-foreground)' : 'var(--text-secondary)',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main 3-Column Split-Screen Studio */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Panel: Text-First Outline & Post Caption */}
        <aside
          className={`${
            mobileTab === 'outline' ? 'flex w-full' : 'hidden'
          } studio-scroll w-80 shrink-0 flex-col overflow-y-auto border-r lg:flex`}
          style={{
            backgroundColor: 'var(--surface-panel)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div
            className="flex border-b p-1.5"
            role="tablist"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            {(
              [
                { id: 'outline', label: 'Slide Outline' },
                { id: 'caption', label: 'Post Caption' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={leftTab === t.id}
                onClick={() => setUi({ leftTab: t.id })}
                className="flex-1 rounded-lg py-1.5 text-xs font-semibold transition"
                style={{
                  backgroundColor: leftTab === t.id ? 'var(--surface-raised)' : 'transparent',
                  color: leftTab === t.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          {leftTab === 'outline' ? (
            <OutlineEditor guardrailReport={guardrailReport} />
          ) : (
            <CaptionComposer />
          )}
        </aside>

        {/* Center Stage + Bottom Filmstrip */}
        <main
          className={`${
            mobileTab === 'stage' ? 'flex' : 'hidden'
          } min-h-0 flex-1 flex-col overflow-hidden lg:flex`}
        >
          <SlideStage onGuardrailUpdate={setGuardrailReport} />
          <Filmstrip />
        </main>

        {/* Right Panel: Brand Kits, Theme & Constrained Layouts */}
        <aside
          className={`${
            mobileTab === 'brand' ? 'flex w-full' : 'hidden'
          } studio-scroll w-80 shrink-0 flex-col overflow-y-auto border-l p-3 lg:flex`}
          style={{
            backgroundColor: 'var(--surface-panel)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <BrandKitPanel />
          <div className="pt-3">
            <ThemeContrastPanel />
          </div>
          <div className="pt-2">
            <LayoutSwitcher />
          </div>
        </aside>
      </div>

      {/* Modals & Non-Blocking Post-Export Attribution Toast */}
      <MarkdownImportModal />
      <ByoAiDrawer />
      <CsvImportModal />
      <ImageToPdfModal
        onBundledToast={(filename, sizeBytes, slideCount) =>
          setPostExportNotice({ filename, sizeBytes, slideCount })
        }
      />
      <PostExportToast
        notice={postExportNotice}
        onDismiss={() => setPostExportNotice(null)}
      />
    </div>
  );
}

export default App;
