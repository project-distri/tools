import { useCallback, useEffect, useState } from 'react';
import { getInitialEmbedTheme, isEmbedMode, subscribeToParentTheme } from '../../shared/embed';
import { DistriDashBridge } from './components/DistriDashBridge';
import { ImageToPdfModal } from './components/ImageToPdfModal';
import { BlueprintModal } from './components/LeftRail/BlueprintModal';
import { ByoAiDrawer } from './components/LeftRail/ByoAiDrawer';
import { CaptionComposer } from './components/LeftRail/CaptionComposer';
import { CsvImportModal } from './components/LeftRail/CsvImportModal';
import { MarkdownImportModal } from './components/LeftRail/MarkdownImportModal';
import { OutlineEditor } from './components/LeftRail/OutlineEditor';
import { PostExportToast, type PostExportNotice } from './components/PostExportToast';
import { BrandKitPanel } from './components/RightRail/BrandKitPanel';
import { Filmstrip } from './components/Stage/Filmstrip';
import { SlideStage } from './components/Stage/SlideStage';
import { TemplatesPanel } from './components/TemplatesPanel';
import { TopBar } from './components/TopBar';
import {
  exportCarouselPdf,
  exportCarouselZip,
  triggerBrowserDownload,
} from './engine/exporter';
import { PLATFORM_SPECS } from './presets/platforms';
import { resolveBootPreset } from './state/bootPresets';
import {
  loadPersistedBrandKits,
  loadPersistedDeck,
  savePersistedBrandKits,
  savePersistedDeck,
} from './state/persistence';
import { useCarouselStore } from './state/store';
import type { TypographyGuardrailReport } from './types/carousel';

type EditorTab = 'write' | 'templates' | 'brand' | 'caption';

export function App() {
  const deck = useCarouselStore((s) => s.deck);
  const brandKits = useCarouselStore((s) => s.brandKits);
  const leftTab = useCarouselStore((s) => s.ui.leftTab);
  const setUi = useCarouselStore((s) => s.setUi);
  const setPlatform = useCarouselStore((s) => s.setPlatform);
  const hydrateState = useCarouselStore((s) => s.hydrateState);

  const [uiTheme, setUiTheme] = useState<'dark' | 'light'>(() => {
    const emb = getInitialEmbedTheme();
    if (emb) return emb;
    return 'light';
  });
  const [activeTab, setActiveTab] = useState<EditorTab>('write');
  const [hydrated, setHydrated] = useState(false);
  const [guardrailReport, setGuardrailReport] = useState<TypographyGuardrailReport | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [postExportNotice, setPostExportNotice] = useState<PostExportNotice | null>(null);

  useEffect(() => {
    if (leftTab === 'caption') setActiveTab('caption');
    else if (leftTab === 'outline' && activeTab === 'caption') setActiveTab('write');
  }, [leftTab, activeTab]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(uiTheme);
    root.setAttribute('data-theme', uiTheme);
  }, [uiTheme]);

  useEffect(() => {
    return subscribeToParentTheme((theme) => {
      setUiTheme(theme);
    });
  }, []);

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
        setActiveTab('caption');
      }
      setHydrated(true);
    };
    void init();
    return () => {
      active = false;
    };
  }, [hydrateState, setUi]);

  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      void savePersistedDeck(deck);
      void savePersistedBrandKits(brandKits);
    }, 250);
    return () => clearTimeout(t);
  }, [deck, brandKits, hydrated]);

  // Global Cmd/Ctrl + Z Undo / Redo outside editable fields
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
      className={
        embedded
          ? 'bg-transparent text-zinc-950 dark:text-zinc-50'
          : 'min-h-screen bg-zinc-50 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50'
      }
    >
      <TopBar
        onExportPrimary={(mode) => {
          void handleExport(mode);
        }}
        isExporting={isExporting}
        uiTheme={uiTheme}
        onToggleTheme={() => setUiTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      {/* Mobile/Tablet Platform Switcher */}
      <div className="border-b border-zinc-200 bg-white px-3 py-2 lg:hidden dark:border-zinc-800 dark:bg-zinc-900">
        <div className="studio-scroll flex gap-1 overflow-x-auto">
          {PLATFORM_SPECS.map((p) => {
            const active = deck.platformId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPlatform(p.id)}
                className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                }`}
              >
                {p.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 12-Column Studio Workspace matching sibling tools */}
      <main className={embedded ? 'w-full px-[4px] pt-3 pb-4' : 'mx-auto max-w-7xl px-4 py-6 sm:px-6'}>
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Left Tabbed Studio Card: Write | Templates | Brand | Caption */}
          <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-xs lg:col-span-5 dark:border-zinc-800 dark:bg-zinc-900/70">
            <div
              className="grid grid-cols-4 border-b border-zinc-200 bg-zinc-50/70 p-1.5 dark:border-zinc-800 dark:bg-zinc-950/60"
              role="tablist"
              aria-label="Carousel editor tabs"
            >
              {(
                [
                  { id: 'write', label: 'Write' },
                  { id: 'templates', label: 'Templates' },
                  { id: 'brand', label: 'Brand' },
                  { id: 'caption', label: 'Caption' },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (tab.id === 'write') setUi({ leftTab: 'outline' });
                      else if (tab.id === 'caption') setUi({ leftTab: 'caption' });
                    }}
                    className={`studio-focus rounded-xl py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                        : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className={activeTab === 'templates' || activeTab === 'brand' ? 'p-4' : ''}>
              {activeTab === 'write' && <OutlineEditor guardrailReport={guardrailReport} />}
              {activeTab === 'templates' && <TemplatesPanel />}
              {activeTab === 'brand' && <BrandKitPanel />}
              {activeTab === 'caption' && <CaptionComposer />}
            </div>
          </section>

          {/* Right Column: Live Preview Stage Card + Permanent Bottom-Right DistriDash Card */}
          <div className="space-y-5 lg:col-span-7">
            <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900/70">
              <SlideStage
                onGuardrailUpdate={setGuardrailReport}
                onSelectHeadlineField={() => setActiveTab('write')}
              />
              <Filmstrip />
            </section>

            {/* Permanent Bottom-Right Spotlight Banner matching OG & QR tools */}
            <DistriDashBridge />
          </div>
        </div>
      </main>

      <BlueprintModal />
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
