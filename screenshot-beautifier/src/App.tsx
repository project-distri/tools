/**
 * @module App
 * Root Application Shell & Orchestrator for DistriDash Screenshot Beautifier & Mockup Studio.
 *
 * Architectural Responsibilities:
 * 1. Hydration & Local Storage: Seeds procedural cold-start sample assets (`sample-dashboard`,
 *    `sample-mobile`), restores user images/wallpapers from IndexedDB (`state/persistence.ts`),
 *    and debounces document snapshots + theme preference persistence (`light`/`dark`/`system`).
 * 2. Embed Bridge Coordination: Syncs light/dark theme and reports outer content height via
 *    `shared/embed.ts` (`?embed=1`) so `landing-page` iframes resize seamlessly.
 * 3. Multimodal Ingestion: Accepts Ctrl+V image or multi-line code snippet pastes, drag-and-drop
 *    (1 file -> single mockup; 2+ files -> Batch Queue), Screen Capture stream, and video clips.
 * 4. Studio Features: Coordinates lazy Shiki code tokenization (`engine/codeRenderer.ts`), offline
 *    Tesseract.js secret auto-redaction + text copy (`workers/ocr.worker.ts`), Auto-Vibe backdrop
 *    palette matching, Pica + WASM WebP + 24-bit store PNG export (`engine/exportPipeline.ts`),
 *    sharable URL style bookmarks, Command Palette (`Cmd/Ctrl+K`), and keyboard shortcuts (`?`, `1px`/`10px` nudge).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  renderTokenizedCodeToCanvas,
  buildVectorCodeSvg,
  tokenizeCodeSnippet,
  type TokenizedCodeScene,
} from './engine/codeRenderer';
import { analyzeImageSource } from './engine/analysis';
import {
  copyCanvasToClipboardSafe,
  detectNativeWebpEncoding,
  renderExportBlob,
  triggerDownload,
} from './engine/exportPipeline';
import { captureScreenStreamFrame, decodeImageBlobToCanvas } from './engine/ingest';
import { exportAppStoreSetZip } from './engine/appStoreSet';
import { renderPostCardToCanvas } from './engine/postCardRenderer';
import { parseStudioProjectJson, PROJECT_FILE_EXTENSION, serializeStudioProject } from './engine/projectSerializer';
import { resolveModeSubjectSurface, type LoadedAssetEntry } from './engine/renderer2d';
import {
  createSampleDashboardCanvas,
  createSampleMobileCanvas,
  getSampleDashboardOcrWords,
} from './engine/sampleGenerator';
import { exportBatchQueue } from './engine/batchExport';
import { renderWebglTiltedQuad } from './engine/webglTilt';
import {
  encodeStyleToHash,
  loadAssetBlob,
  saveAssetBlob,
  savePersistedDocument,
} from './state/persistence';
import { ALL_STYLE_PRESETS } from './state/presets/styles';
import { LOOK_RECIPES } from './state/presets/looks';
import { computeSubjectLayout } from './engine/geometry';
import { createDefaultSubject, createInitialDocumentState, useStudioStore } from './state/store';
import type { AnnotationToolId, BatchItemConfig, FrameStyle } from './types/studio';
import { runLocalOcrScan, scanOcrWordsForSecrets } from './workers/ocr.worker';
import { AppStoreModeView } from './components/AppStoreModeView';
import { CandyJarModal } from './components/CandyJarModal';
import { CodeEditorDrawer } from './components/CodeEditorDrawer';
import { PostCardDrawer } from './components/PostCardDrawer';
import { CommandPalette } from './components/CommandPalette';
import { ContextualStrip } from './components/ContextualStrip';
import { BatchModeView } from './components/Inspector/BatchModeView';
import { RightInspector } from './components/Inspector/RightInspector';
import { MotionTimeline } from './components/MotionTimeline';
import { MultiScreenControls } from './components/MultiScreenControls';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StageCanvas } from './components/StageCanvas';
import { TopActionBar } from './components/TopActionBar';
import {
  getEmbedBookmarkBaseUrl,
  isEmbedMode,
  observeEmbedHeight,
  subscribeToParentTheme,
} from '../../shared/embed';

// Let Vite codeRenderer helper not re-export style/auto-vibe unless defined here:
/** Look up a backdrop preset by ID, gracefully defaulting to the first style if removed/stale. */
function getStylePresetById(id: string) {
  return ALL_STYLE_PRESETS.find((p) => p.id === id) ?? ALL_STYLE_PRESETS[0]!;
}

/**
 * Guards global single-key shortcuts (`S`, `V`, `Cmd+C`, `Cmd+Z`, `Delete`, Arrow nudge) so typing
 * inside inputs, textareas, contentEditable overlays, or copying highlighted text is never hijacked.
 */
function isEditableOrSelectionActive(e?: KeyboardEvent): boolean {
  const target = (e?.target as HTMLElement | null) ?? (document.activeElement as HTMLElement | null);
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  ) {
    return true;
  }
  const sel = window.getSelection?.()?.toString() ?? '';
  return sel.trim().length > 0;
}

/** Snapshot helper converting an HTMLCanvasElement / ImageBitmap / HTMLVideoElement into PNG Blob for OCR. */
async function canvasToPngBlob(source: CanvasImageSource, w: number, h: number): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  c.getContext('2d')?.drawImage(source, 0, 0, c.width, c.height);
  return await new Promise<Blob>((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to snapshot image'))), 'image/png');
  });
}

export function App() {
  const doc = useStudioStore((s) => s);
  const setMode = useStudioStore((s) => s.setMode);
  const setUi = useStudioStore((s) => s.setUi);
  const updateDoc = useStudioStore((s) => s.updateDoc);
  const updateActiveSubject = useStudioStore((s) => s.updateActiveSubject);
  const applyPlatformPreset = useStudioStore((s) => s.applyPlatformPreset);
  const applyLookRecipe = useStudioStore((s) => s.applyLookRecipe);
  const addLayer = useStudioStore((s) => s.addLayer);
  const updateLayer = useStudioStore((s) => s.updateLayer);
  const deleteSelectedLayers = useStudioStore((s) => s.deleteSelectedLayers);
  const addBatchItems = useStudioStore((s) => s.addBatchItems);
  const resetDocument = useStudioStore((s) => s.resetDocument);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const mainUploadRef = useRef<HTMLInputElement | null>(null);
  const logoUploadRef = useRef<HTMLInputElement | null>(null);
  const wallpaperUploadRef = useRef<HTMLInputElement | null>(null);
  const avatarUploadRef = useRef<HTMLInputElement | null>(null);
  const slideUploadRef = useRef<HTMLInputElement | null>(null);
  const slideUploadIdxRef = useRef<number>(0);
  const projectUploadRef = useRef<HTMLInputElement | null>(null);
  const videoUploadRef = useRef<HTMLInputElement | null>(null);

  const [isEmbed] = useState(() => isEmbedMode());
  const [assets, setAssets] = useState<Map<string, LoadedAssetEntry>>(() => new Map());
  const [customWallpaper, setCustomWallpaper] = useState<CanvasImageSource | null>(null);
  const [codeCanvas, setCodeCanvas] = useState<HTMLCanvasElement | null>(null);
  const [postCanvas, setPostCanvas] = useState<HTMLCanvasElement | null>(null);
  const [tokenizedCode, setTokenizedCode] = useState<TokenizedCodeScene | null>(null);
  const [redactCodeSecrets, setRedactCodeSecrets] = useState(true);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const [styleLinkCopied, setStyleLinkCopied] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const rawActiveSubject =
    doc.subjects.find((s) => s.id === doc.ui.activeSubjectId) ?? doc.subjects[0]!;
  const activeSubject = resolveModeSubjectSurface(doc, rawActiveSubject, {
    codeCanvas,
    postCanvas,
  }).subject;
  const activeBox = computeSubjectLayout(activeSubject, doc, doc.exportPrefs.scale);

  // Track zundo temporal undo/redo counts reactively
  useEffect(() => {
    const sync = () => {
      const t = useStudioStore.temporal.getState();
      setCanUndo(t.pastStates.length > 0);
      setCanRedo(t.futureStates.length > 0);
    };
    sync();
    return useStudioStore.temporal.subscribe(sync);
  }, []);

  // Theme application + embed bridge subscription + height reporting
  useEffect(() => {
    const applyResolved = () => {
      const pref = doc.ui.uiTheme;
      const sysDark =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      const resolved = pref === 'system' ? (sysDark ? 'dark' : 'light') : pref;
      document.documentElement.setAttribute('data-theme', resolved);
      document.documentElement.classList.toggle('dark', resolved === 'dark');
    };
    applyResolved();
    try {
      window.localStorage.setItem('distridash:studio-v2:ui-theme', doc.ui.uiTheme);
    } catch {
      // Ignore storage error
    }

    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener?.('change', applyResolved);
    return () => mq?.removeEventListener?.('change', applyResolved);
  }, [doc.ui.uiTheme]);

  useEffect(() => {
    const unsubTheme = subscribeToParentTheme((t) => setUi({ uiTheme: t }));
    const unsubHeight = isEmbed ? observeEmbedHeight(rootRef.current) : () => {};
    return () => {
      unsubTheme();
      unsubHeight();
    };
  }, [isEmbed, setUi]);

  // Persist non-ephemeral document settings debounced
  useEffect(() => {
    const timer = window.setTimeout(() => {
      savePersistedDocument(useStudioStore.getState());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    doc.mode,
    doc.canvas,
    doc.background,
    doc.shadow,
    doc.subjects,
    doc.multiLayout,
    doc.layers,
    doc.codeBlock,
    doc.postCard,
    doc.appStoreSet,
    doc.motion,
    doc.exportPrefs,
  ]);

  // Seed default dashboard + hydrate persisted IndexedDB blobs + check WebP support
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const sampleCanvas = createSampleDashboardCanvas(1600, 1000);
      const sampleMeta = analyzeImageSource(sampleCanvas, 1600, 1000);
      const sampleMobileCanvas = createSampleMobileCanvas(780, 1520);
      const nextMap = new Map<string, LoadedAssetEntry>();
      nextMap.set('sample-dashboard', {
        source: sampleCanvas,
        width: 1600,
        height: 1000,
        declaredPpi: 144,
        topBarColor: sampleMeta.topBarColor,
      });
      nextMap.set('sample-mobile', {
        source: sampleMobileCanvas,
        width: 780,
        height: 1520,
        declaredPpi: 144,
        topBarColor: '#14161D',
      });

      const stateNow = useStudioStore.getState();
      for (const sub of stateNow.subjects) {
        if (sub.assetId !== 'sample-dashboard' && sub.assetId !== 'sample-mobile') {
          const blob = await loadAssetBlob(sub.assetId);
          if (blob) {
            try {
              const decoded = await decodeImageBlobToCanvas(blob);
              const meta = analyzeImageSource(decoded.canvas, decoded.width, decoded.height);
              nextMap.set(sub.assetId, {
                source: decoded.canvas,
                width: decoded.width,
                height: decoded.height,
                declaredPpi: decoded.declaredPpi,
                topBarColor: meta.topBarColor,
              });
            } catch {
              // Fallback cleanly to sample dashboard if corrupt
            }
          }
        }
      }

      if (stateNow.background.imageAssetId) {
        const bgBlob = await loadAssetBlob(stateNow.background.imageAssetId);
        if (bgBlob) {
          try {
            const decodedBg = await decodeImageBlobToCanvas(bgBlob);
            if (!cancelled) setCustomWallpaper(decodedBg.canvas);
          } catch {
            // ignore
          }
        }
      }

      if (stateNow.postCard?.avatarAssetId) {
        const avBlob = await loadAssetBlob(stateNow.postCard.avatarAssetId);
        if (avBlob) {
          try {
            const decodedAv = await decodeImageBlobToCanvas(avBlob);
            nextMap.set(stateNow.postCard.avatarAssetId, {
              source: decodedAv.canvas,
              width: decodedAv.width,
              height: decodedAv.height,
              declaredPpi: decodedAv.declaredPpi,
            });
          } catch {
            // ignore
          }
        }
      }

      if (stateNow.appStoreSet?.slides) {
        for (const sl of stateNow.appStoreSet.slides) {
          if (sl.assetId && !nextMap.has(sl.assetId) && sl.assetId !== 'sample-mobile' && sl.assetId !== 'sample-dashboard') {
            const slBlob = await loadAssetBlob(sl.assetId);
            if (slBlob) {
              try {
                const decodedSl = await decodeImageBlobToCanvas(slBlob);
                nextMap.set(sl.assetId, {
                  source: decodedSl.canvas,
                  width: decodedSl.width,
                  height: decodedSl.height,
                  declaredPpi: decodedSl.declaredPpi,
                });
              } catch {
                // ignore
              }
            }
          }
        }
      }

      const nativeWebp = await detectNativeWebpEncoding();
      if (!cancelled) {
        setAssets(nextMap);
        setUi({
          webpNativeSupported: nativeWebp,
          extractedSwatches: sampleMeta.swatches,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [setUi]);

  // Compile Shiki Code-to-Image scene lazily when Code mode active
  useEffect(() => {
    if (doc.mode !== 'code') return;
    let cancelled = false;
    void (async () => {
      try {
        const tok = await tokenizeCodeSnippet(
          doc.codeBlock.code,
          doc.codeBlock.language,
          doc.codeBlock.theme
        );
        if (cancelled) return;
        const rendered = renderTokenizedCodeToCanvas(tok, doc.codeBlock, redactCodeSecrets);
        setTokenizedCode(tok);
        setCodeCanvas(rendered);
      } catch {
        // Fallback safely if dynamic Shiki grammar load interrupted
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc.mode, doc.codeBlock, redactCodeSecrets]);

  // Rasterize Social Post & 5-Star Testimonial Launch Card when Post mode active
  useEffect(() => {
    if (doc.mode !== 'post' || !doc.postCard) return;
    const rendered = renderPostCardToCanvas(doc.postCard, assets, 2);
    if (rendered) {
      setPostCanvas(rendered);
    }
  }, [doc.mode, doc.postCard, assets]);

  const showPeakToast = useCallback(
    (headline: string) => {
      setUi({
        lastSavedToast: { visible: true, headline },
        peakToastConsumed: true,
      });
    },
    [setUi]
  );

  // Unified Image Ingestion (paste, drop, picker, multi-add)
  const ingestFiles = useCallback(
    async (files: FileList | File[], opts: { forceAddMulti?: boolean; asBatch?: boolean } = {}) => {
      const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (list.length === 0) return;

      // Multi-file drop -> Batch Queue automatically (unless explicitly adding multi-screen slot)
      if ((list.length > 1 || opts.asBatch || doc.mode === 'batch') && !opts.forceAddMulti) {
        const batchEntries: BatchItemConfig[] = [];
        const newAssetMap = new Map(assets);
        for (const file of list) {
          const id = `batch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          await saveAssetBlob(id, file);
          const decoded = await decodeImageBlobToCanvas(file);
          const meta = analyzeImageSource(decoded.canvas, decoded.width, decoded.height);
          newAssetMap.set(id, {
            source: decoded.canvas,
            width: decoded.width,
            height: decoded.height,
            declaredPpi: decoded.declaredPpi,
            topBarColor: meta.topBarColor,
          });
          batchEntries.push({
            id,
            assetId: id,
            filename: file.name,
            naturalWidth: decoded.width,
            naturalHeight: decoded.height,
            declaredPpi: decoded.declaredPpi,
            crop: { x: 0, y: 0, w: 1, h: 1 },
            included: true,
          });
        }
        setAssets(newAssetMap);
        addBatchItems(batchEntries);
        if (list.length > 1) {
          setMode('batch');
        }
        showPeakToast(`Queued ${batchEntries.length} image(s) for batch export`);
        return;
      }

      const file = list[0]!;
      const assetId = `asset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      await saveAssetBlob(assetId, file);
      const decoded = await decodeImageBlobToCanvas(file);
      const meta = analyzeImageSource(decoded.canvas, decoded.width, decoded.height);

      setAssets((prev) => {
        const next = new Map(prev);
        next.set(assetId, {
          source: decoded.canvas,
          width: decoded.width,
          height: decoded.height,
          declaredPpi: decoded.declaredPpi,
          topBarColor: meta.topBarColor,
        });
        return next;
      });
      setUi({ extractedSwatches: meta.swatches });

      if (doc.mode === 'multi' && opts.forceAddMulti) {
        const sub = createDefaultSubject({
          id: `sub-${Date.now().toString(36)}`,
          assetId,
          name: file.name,
          naturalWidth: decoded.width,
          naturalHeight: decoded.height,
          declaredPpi: decoded.declaredPpi,
        });
        updateDoc((d) => {
          d.subjects = [...d.subjects.slice(0, 5), { ...sub, crop: { x: 0, y: 0, w: 1, h: 1 } }];
        });
        setUi({ activeSubjectId: sub.id });
      } else {
        updateDoc((d) => {
          d.mode = 'screenshot';
          const primary = d.subjects[0]!;
          primary.assetId = assetId;
          primary.name = file.name;
          primary.naturalWidth = decoded.width;
          primary.naturalHeight = decoded.height;
          primary.declaredPpi = decoded.declaredPpi;
          primary.crop = { x: 0, y: 0, w: 1, h: 1 };
        });
        setUi({ activeSubjectId: doc.subjects[0]?.id ?? 'subject-primary', isCropping: false });
      }
    },
    [assets, doc.mode, doc.subjects, addBatchItems, setMode, setUi, updateDoc, showPeakToast]
  );

  // Handlers
  const handleApplyStylePreset = useCallback(
    (presetId: string) => {
      const preset = getStylePresetById(presetId);
      updateDoc((d) => {
        Object.assign(d.background, preset.patch);
        d.background.presetId = preset.id;
        d.exportPrefs.transparentBackground = d.background.mode === 'transparent';
      });
    },
    [updateDoc]
  );

  const handleShuffle = useCallback(() => {
    const candidates = LOOK_RECIPES.filter((r) => r.id !== doc.ui.activeLookId);
    const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? LOOK_RECIPES[0]!;
    applyLookRecipe(pick.id);
  }, [doc.ui.activeLookId, applyLookRecipe]);

  // 1-Click Auto-Vibe: samples dominant swatches from active screenshot & builds harmonious 4-node mesh + autotint frame
  const handleAutoVibe = useCallback(() => {
    const asset = assets.get(activeSubject.assetId);
    const src = asset?.source;
    const analysis = src
      ? analyzeImageSource(src, asset.width, asset.height)
      : { swatches: doc.ui.extractedSwatches, topBarColor: '#18181B', isDarkTop: true };

    const s0 = analysis.swatches[0] ?? '#6366F1';
    const s1 = analysis.swatches[1] ?? '#3B82F6';
    const s2 = analysis.swatches[2] ?? '#8B5CF6';

    setUi({ extractedSwatches: analysis.swatches });
    updateDoc((d) => {
      d.background.mode = 'mesh';
      d.background.presetId = 'auto-vibe';
      d.background.meshBaseColor = analysis.isDarkTop ? '#0B0F19' : '#E2E8F0';
      d.background.solidColor = s0;
      d.background.meshPoints = [
        { x: 0.16, y: 0.2, color: s0, radius: 0.72 },
        { x: 0.85, y: 0.2, color: s1, radius: 0.65 },
        { x: 0.76, y: 0.84, color: s2, radius: 0.68 },
        { x: 0.2, y: 0.82, color: analysis.topBarColor, radius: 0.56 },
      ];
      d.shadow.tintFromBackdrop = true;
      d.shadow.preset = 'spread';
      if (d.subjects[0] && d.subjects[0].frameStyle !== 'none') {
        d.subjects[0].frameStyle = 'macos-autotint';
      }
    });
  }, [activeSubject.assetId, assets, doc.ui.extractedSwatches, setUi, updateDoc]);

  const handleToggleAutoBalance = useCallback(() => {
    const nextEnabled = !activeSubject.autoBalance;
    if (!nextEnabled) {
      updateActiveSubject({
        autoBalance: false,
        inset: { top: 0, right: 0, bottom: 0, left: 0, fill: '#0B0C10' },
      });
      return;
    }
    const asset = assets.get(activeSubject.assetId);
    if (!asset) return;
    const analysis = analyzeImageSource(asset.source, asset.width, asset.height);
    updateActiveSubject({
      autoBalance: true,
      inset: analysis.autoBalance.inset,
    });
  }, [activeSubject.assetId, activeSubject.autoBalance, assets, updateActiveSubject]);

  // Local Tesseract.js OCR Secret Scanner: detects AWS/Stripe/OpenAI/GitHub/JWT/emails/cards and adds redaction layers
  const handleRunAutoRedactOcr = useCallback(async () => {
    const asset = assets.get(activeSubject.assetId);
    if (!asset || doc.ui.isOcrRunning) return;
    setUi({ isOcrRunning: true, ocrStatusText: 'Scanning secrets locally...' });
    try {
      let secrets;
      if (activeSubject.assetId === 'sample-dashboard') {
        const sampleOcr = getSampleDashboardOcrWords();
        secrets = scanOcrWordsForSecrets(sampleOcr.words, asset.width, asset.height);
      } else {
        const blob = await canvasToPngBlob(asset.source, asset.width, asset.height);
        const res = await runLocalOcrScan(blob, asset.width, asset.height);
        secrets = res.secrets;
      }

      if (secrets.length > 0) {
        updateDoc((d) => {
          for (const sec of secrets) {
            d.layers.push({
              id: `redact-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
              name: `Secret (${sec.category.toUpperCase()})`,
              type: 'redact',
              zPlacement: 'above',
              visible: true,
              locked: false,
              x: sec.normalizedRect.x,
              y: sec.normalizedRect.y,
              w: sec.normalizedRect.w,
              h: sec.normalizedRect.h,
              style: 'frosted',
              solidColor: '#18181B',
              seed: Math.floor(Math.random() * 1000000),
              detectedKind: sec.category,
            });
          }
        });
        setUi({ ocrStatusText: `Redacted ${secrets.length} secret(s)` });
        showPeakToast(`Auto-Redacted ${secrets.length} secret match(es)`);
      } else {
        setUi({ ocrStatusText: 'No secrets matched' });
      }
    } catch {
      setUi({ ocrStatusText: 'OCR model unavailable offline (draw Redact box manually)' });
    } finally {
      setUi({ isOcrRunning: false });
      window.setTimeout(() => setUi({ ocrStatusText: null }), 3200);
    }
  }, [activeSubject.assetId, assets, doc.ui.isOcrRunning, setUi, updateDoc, showPeakToast]);

  const handleCopyTextOcr = useCallback(async () => {
    const asset = assets.get(activeSubject.assetId);
    if (!asset || doc.ui.isOcrRunning) return;
    setUi({ isOcrRunning: true, ocrStatusText: 'Extracting text locally...' });
    try {
      let extracted = '';
      if (activeSubject.assetId === 'sample-dashboard') {
        extracted = getSampleDashboardOcrWords().fullText;
      } else {
        const blob = await canvasToPngBlob(asset.source, asset.width, asset.height);
        const res = await runLocalOcrScan(blob, asset.width, asset.height);
        extracted = res.fullText;
      }
      if (extracted) {
        await navigator.clipboard?.writeText(extracted).catch(() => {});
        setUi({ extractedOcrText: extracted, ocrStatusText: `Copied ${extracted.length} chars` });
        showPeakToast(`Copied ${extracted.split(/\s+/).length} extracted words`);
      } else {
        setUi({ ocrStatusText: 'No text detected' });
      }
    } catch {
      setUi({ ocrStatusText: 'OCR model unavailable offline' });
    } finally {
      setUi({ isOcrRunning: false });
      window.setTimeout(() => setUi({ ocrStatusText: null }), 3000);
    }
  }, [activeSubject.assetId, assets, doc.ui.isOcrRunning, setUi, showPeakToast]);

  const handleCaptureScreen = useCallback(async () => {
    try {
      const blob = await captureScreenStreamFrame();
      if (!blob) return;
      const file = new File([blob], `screen-capture-${Date.now()}.png`, { type: 'image/png' });
      await ingestFiles([file]);
    } catch {
      // User canceled screen picker cleanly
    }
  }, [ingestFiles]);

  // Export dispatcher: Batch ZIP, Vector Code SVG, or High-DPI Raster PNG/JPEG/WebP
  const handleDownload = useCallback(async () => {
    setUi({ isExporting: true });
    try {
      if (doc.mode === 'appstore' && doc.appStoreSet) {
        const zipRes = await exportAppStoreSetZip(doc.appStoreSet, doc, assets, customWallpaper);
        triggerDownload(zipRes.blob, `distridash-${doc.appStoreSet.sizePresetId}-slides.zip`);
        showPeakToast(`Exported ${zipRes.count} store-compliant ${zipRes.width}×${zipRes.height} PNGs (.zip)`);
        return;
      }

      if (doc.mode === 'batch') {
        const res = await exportBatchQueue(doc, assets, { mode: 'zip', customWallpaper });
        showPeakToast(`Exported ${res.count} batch item(s) -> ${res.targetName}`);
        return;
      }

      if (doc.mode === 'code' && doc.exportPrefs.format === 'svg' && tokenizedCode) {
        const svg = buildVectorCodeSvg(tokenizedCode, doc.codeBlock, doc.background.meshBaseColor);
        const blob = new Blob([svg], { type: 'image/svg+xml' });
        triggerDownload(blob, `${doc.codeBlock.title || 'snippet'}.svg`);
        showPeakToast('Exported Vector Code SVG');
        return;
      }

      const res = await renderExportBlob(doc, assets, {
        codeCanvas,
        postCanvas,
        customWallpaper,
        nativeWebpSupported: doc.ui.webpNativeSupported,
        webglTiltHook: renderWebglTiltedQuad,
      });

      const ext = doc.exportPrefs.format === 'svg' ? 'png' : doc.exportPrefs.format === 'jpeg' ? 'jpg' : doc.exportPrefs.format;
      const fname = `distridash-studio-${res.width}x${res.height}.${ext}`;
      triggerDownload(res.blob, fname);
      showPeakToast(
        `Saved ${res.width}×${res.height} ${ext.toUpperCase()} · ${res.ppi} PPI${
          res.pixelExact ? ' · 1:1' : ''
        }`
      );
    } finally {
      setUi({ isExporting: false });
    }
  }, [doc, assets, tokenizedCode, codeCanvas, postCanvas, customWallpaper, setUi, showPeakToast]);

  const handleCopyImage = useCallback(async () => {
    setUi({ isExporting: true });
    try {
      const status = await copyCanvasToClipboardSafe(async () => {
        const res = await renderExportBlob(doc, assets, {
          overrideFormat: 'png',
          codeCanvas,
          postCanvas,
          customWallpaper,
          nativeWebpSupported: doc.ui.webpNativeSupported,
          webglTiltHook: renderWebglTiltedQuad,
        });
        return res.blob;
      });

      if (status === 'copied') {
        setCopyState('copied');
        showPeakToast('Copied crisp PNG to clipboard');
      } else {
        setCopyState('fallback');
        await handleDownload();
      }
      window.setTimeout(() => setCopyState('idle'), 2000);
    } finally {
      setUi({ isExporting: false });
    }
  }, [doc, assets, codeCanvas, postCanvas, customWallpaper, setUi, showPeakToast, handleDownload]);

  const handleCopyStyleLink = useCallback(async () => {
    const base = getEmbedBookmarkBaseUrl();
    const hash = encodeStyleToHash(doc);
    const fullUrl = `${base}${hash}`;
    try {
      window.history.replaceState(null, '', hash);
    } catch {
      // Ignore iframe history restriction
    }
    try {
      await navigator.clipboard?.writeText(fullUrl);
    } catch {
      // Fallback safely when clipboard write requires direct gesture/HTTPS
    }
    setStyleLinkCopied(true);
    window.setTimeout(() => setStyleLinkCopied(false), 2200);
  }, [doc]);

  const handleExportProjectFile = useCallback(() => {
    const json = serializeStudioProject(doc, assets);
    const filename = `launch-project-${Date.now()}${PROJECT_FILE_EXTENSION}`;
    triggerDownload(new Blob([json], { type: 'application/json' }), filename);
    showPeakToast(`Saved ${filename}`);
  }, [doc, assets, showPeakToast]);

  // Global Paste (⌘V) -> Screenshot Image OR Code Text
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = Boolean(
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      );

      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        void ingestFiles(imageFiles);
        return;
      }

      if (!inInput) {
        const text = e.clipboardData?.getData('text/plain') ?? '';
        if (text.trim().length >= 8 && text.includes('\n')) {
          e.preventDefault();
          updateDoc((d) => {
            d.mode = 'code';
            d.codeBlock.code = text.slice(0, 8000);
          });
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [ingestFiles, updateDoc]);

  // Global Keyboard Shortcuts (Respecting Selection / Input Focus)
  useEffect(() => {
    const TOOL_HOTKEYS: Record<string, AnnotationToolId> = {
      v: 'select',
      a: 'arrow',
      m: 'highlighter',
      d: 'pen',
      b: 'callout',
      h: 'spotlight',
      p: 'redact',
      t: 'text',
      z: 'loupe',
      r: 'rect',
      o: 'ellipse',
      n: 'step-badge',
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setUi({ commandPaletteOpen: !doc.ui.commandPaletteOpen });
        return;
      }

      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleDownload();
        return;
      }

      if (mod && e.key.toLowerCase() === 'c') {
        if (isEditableOrSelectionActive(e)) {
          return;
        }
        e.preventDefault();
        void handleCopyImage();
        return;
      }

      if (mod && e.key.toLowerCase() === 'z') {
        if (isEditableOrSelectionActive(e)) return;
        e.preventDefault();
        if (e.shiftKey) {
          useStudioStore.temporal.getState().redo();
        } else {
          useStudioStore.temporal.getState().undo();
        }
        return;
      }

      if (mod && e.key.toLowerCase() === 'y') {
        if (isEditableOrSelectionActive(e)) return;
        e.preventDefault();
        useStudioStore.temporal.getState().redo();
        return;
      }

      if (e.key === 'Escape') {
        if (doc.ui.candyJarOpen) setUi({ candyJarOpen: false });
        else if (doc.ui.commandPaletteOpen) setUi({ commandPaletteOpen: false });
        else if (doc.ui.shortcutsOpen) setUi({ shortcutsOpen: false });
        else if (doc.ui.isCropping) setUi({ isCropping: false });
        else setUi({ activeTool: 'select', selectedLayerIds: [] });
        return;
      }

      if (isEditableOrSelectionActive(e)) return;

      if (e.key === '?') {
        e.preventDefault();
        setUi({ shortcutsOpen: !doc.ui.shortcutsOpen });
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (doc.ui.selectedLayerIds.length > 0) {
          e.preventDefault();
          deleteSelectedLayers();
        }
        return;
      }

      if (
        (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        doc.ui.selectedLayerIds.length === 1
      ) {
        const layer = doc.layers.find((l) => l.id === doc.ui.selectedLayerIds[0]);
        if (!layer || layer.locked) return;
        e.preventDefault();
        const delta = e.shiftKey ? 0.02 : 0.002;
        const dx = e.key === 'ArrowRight' ? delta : e.key === 'ArrowLeft' ? -delta : 0;
        const dy = e.key === 'ArrowDown' ? delta : e.key === 'ArrowUp' ? -delta : 0;
        if (layer.type === 'arrow') {
          updateLayer(layer.id, {
            x1: layer.x1 + dx,
            y1: layer.y1 + dy,
            x2: layer.x2 + dx,
            y2: layer.y2 + dy,
          });
        } else if (layer.type === 'spotlight') {
          updateLayer(layer.id, {
            regions: layer.regions.map((rg) => ({ ...rg, x: rg.x + dx, y: rg.y + dy })),
          });
        } else if (layer.type === 'loupe') {
          updateLayer(layer.id, {
            sourceX: layer.sourceX + dx,
            sourceY: layer.sourceY + dy,
            targetX: layer.targetX + dx,
            targetY: layer.targetY + dy,
          });
        } else if (layer.type === 'highlighter' || layer.type === 'pen') {
          updateLayer(layer.id, {
            points: layer.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })),
          });
        } else if (layer.type === 'callout') {
          updateLayer(layer.id, {
            x: layer.x + dx,
            y: layer.y + dy,
            tipX: layer.tipX + dx,
            tipY: layer.tipY + dy,
          });
        } else {
          updateLayer(layer.id, { x: layer.x + dx, y: layer.y + dy });
        }
        return;
      }

      if (!mod && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'g') {
          e.preventDefault();
          setUi({ candyJarOpen: !doc.ui.candyJarOpen });
          return;
        }
        if (lower === 's') {
          e.preventDefault();
          handleShuffle();
          return;
        }
        const tool = TOOL_HOTKEYS[lower];
        if (tool) {
          e.preventDefault();
          setUi({ activeTool: tool });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    doc.ui.candyJarOpen,
    doc.ui.commandPaletteOpen,
    doc.ui.shortcutsOpen,
    doc.ui.isCropping,
    doc.ui.selectedLayerIds,
    doc.layers,
    setUi,
    handleDownload,
    handleCopyImage,
    handleShuffle,
    deleteSelectedLayers,
    updateLayer,
  ]);

  return (
    <div
      ref={rootRef}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files?.length) {
          void ingestFiles(e.dataTransfer.files);
        }
      }}
      className={`studio-shell relative flex flex-col overflow-hidden ${
        isEmbed
          ? 'min-h-[680px] w-full rounded-xl lg:h-[760px]'
          : 'h-screen w-screen'
      }`}
      style={{
        backgroundColor: 'var(--surface-canvas)',
        color: 'var(--text-primary)',
        ...(isEmbed ? { border: '1px solid var(--border-hairline)' } : {}),
      }}
    >
      {/* Hidden File Inputs */}
      <input
        ref={mainUploadRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void ingestFiles(e.target.files, {
              forceAddMulti: doc.mode === 'multi' && doc.subjects.length < 6,
            });
          }
          e.currentTarget.value = '';
        }}
      />

      <input
        ref={logoUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.currentTarget.value = '';
          if (!f) return;
          const logoId = `logo-${Date.now().toString(36)}`;
          await saveAssetBlob(logoId, f);
          const decoded = await decodeImageBlobToCanvas(f);
          setAssets((prev) => {
            const next = new Map(prev);
            next.set(logoId, {
              source: decoded.canvas,
              width: decoded.width,
              height: decoded.height,
            });
            return next;
          });
          const aspect = decoded.width / Math.max(1, decoded.height);
          addLayer({
            id: `layer-${Date.now().toString(36)}`,
            name: `Logo (${f.name.slice(0, 12)})`,
            type: 'image',
            zPlacement: 'above',
            visible: true,
            locked: false,
            x: 0.78,
            y: 0.06,
            w: 0.14,
            h: 0.14 / Math.max(0.3, aspect),
            assetId: logoId,
            color: '#FFFFFF',
            opacity: 0.95,
          });
        }}
      />

      <input
        ref={wallpaperUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.currentTarget.value = '';
          if (!f) return;
          const bgId = `bg-${Date.now().toString(36)}`;
          await saveAssetBlob(bgId, f);
          const decoded = await decodeImageBlobToCanvas(f);
          setCustomWallpaper(decoded.canvas);
          updateDoc((d) => {
            d.background.mode = 'wallpaper';
            d.background.presetId = 'custom-wallpaper';
            d.background.imageAssetId = bgId;
          });
        }}
      />

      <input
        ref={avatarUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.currentTarget.value = '';
          if (!f) return;
          const avId = `avatar-${Date.now().toString(36)}`;
          await saveAssetBlob(avId, f);
          const decoded = await decodeImageBlobToCanvas(f);
          setAssets((prev) => {
            const next = new Map(prev);
            next.set(avId, {
              source: decoded.canvas,
              width: decoded.width,
              height: decoded.height,
              declaredPpi: decoded.declaredPpi,
            });
            return next;
          });
          updateDoc((d) => {
            if (d.postCard) {
              d.postCard.avatarAssetId = avId;
            }
          });
        }}
      />

      <input
        ref={slideUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.currentTarget.value = '';
          if (!f) return;
          const idx = slideUploadIdxRef.current;
          const slId = `appstore-${Date.now().toString(36)}`;
          await saveAssetBlob(slId, f);
          const decoded = await decodeImageBlobToCanvas(f);
          const meta = analyzeImageSource(decoded.canvas, decoded.width, decoded.height);
          setAssets((prev) => {
            const next = new Map(prev);
            next.set(slId, {
              source: decoded.canvas,
              width: decoded.width,
              height: decoded.height,
              declaredPpi: decoded.declaredPpi,
              topBarColor: meta.topBarColor,
            });
            return next;
          });
          updateDoc((d) => {
            if (d.appStoreSet?.slides[idx]) {
              d.appStoreSet.slides[idx]!.assetId = slId;
              d.appStoreSet.activeSlideIndex = idx;
            }
          });
        }}
      />

      <input
        ref={projectUploadRef}
        type="file"
        accept=".json,.studio.json,application/json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.currentTarget.value = '';
          if (!f) return;
          try {
            const rawText = await f.text();
            const { document: importedDoc, assets: embedded } = parseStudioProjectJson(
              rawText,
              createInitialDocumentState()
            );
            const nextMap = new Map(assets);
            for (const item of embedded) {
              const resp = await fetch(item.dataUrl);
              const blob = await resp.blob();
              await saveAssetBlob(item.assetId, blob);
              const decoded = await decodeImageBlobToCanvas(blob);
              const meta = analyzeImageSource(decoded.canvas, decoded.width, decoded.height);
              nextMap.set(item.assetId, {
                source: decoded.canvas,
                width: decoded.width,
                height: decoded.height,
                declaredPpi: item.declaredPpi || decoded.declaredPpi,
                topBarColor: meta.topBarColor,
              });
            }
            setAssets(nextMap);
            if (importedDoc.background.imageAssetId && nextMap.has(importedDoc.background.imageAssetId)) {
              setCustomWallpaper(nextMap.get(importedDoc.background.imageAssetId)!.source);
            } else {
              setCustomWallpaper(null);
            }
            updateDoc((d) => {
              Object.assign(d, importedDoc);
            });
            setUi({
              activeSubjectId: importedDoc.subjects[0]?.id ?? 'subject-primary',
              selectedLayerIds: [],
              isCropping: false,
            });
            showPeakToast(`Loaded ${f.name}`);
          } catch (err) {
            showPeakToast(err instanceof Error ? err.message : 'Failed to open project file');
          }
        }}
      />

      <input
        ref={videoUploadRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.currentTarget.value = '';
          if (!f) return;
          const vid = document.createElement('video');
          vid.muted = true;
          vid.playsInline = true;
          vid.loop = true;
          vid.src = URL.createObjectURL(f);
          await new Promise<void>((res) => {
            vid.onloadeddata = () => res();
          });
          await vid.play().catch(() => {});
          const videoAssetId = `vid-${Date.now().toString(36)}`;
          setAssets((prev) => {
            const next = new Map(prev);
            next.set(videoAssetId, {
              source: vid,
              width: Math.max(320, vid.videoWidth || 1280),
              height: Math.max(240, vid.videoHeight || 720),
              declaredPpi: 96,
            });
            return next;
          });
          updateDoc((d) => {
            d.mode = 'motion';
            d.motion.videoAssetId = videoAssetId;
            d.motion.videoDurationSec = Math.min(15, Math.max(2, Math.round(vid.duration || 4)));
            d.motion.durationSec = d.motion.videoDurationSec;
            if (d.subjects[0]) {
              d.subjects[0].assetId = videoAssetId;
              d.subjects[0].naturalWidth = vid.videoWidth || 1280;
              d.subjects[0].naturalHeight = vid.videoHeight || 720;
            }
          });
        }}
      />

      {/* Top Action Bar */}
      <TopActionBar
        isEmbed={isEmbed}
        mode={doc.mode}
        uiTheme={doc.ui.uiTheme}
        canUndo={canUndo}
        canRedo={canRedo}
        zoomUi={doc.ui.zoomUi}
        canvasWidth={activeBox.canvasWidth}
        canvasHeight={activeBox.canvasHeight}
        isPixelExact={activeBox.isPixelExactEligible}
        exportPrefs={doc.exportPrefs}
        webpNativeSupported={doc.ui.webpNativeSupported}
        presetId={doc.canvas.presetId}
        backgroundMode={doc.background.mode}
        frameStyle={activeSubject.frameStyle}
        header={doc.header}
        ocrText={doc.ui.extractedOcrText}
        codeTitle={doc.codeBlock.title}
        copyState={copyState}
        styleLinkCopied={styleLinkCopied}
        isExporting={doc.ui.isExporting}
        batchCount={doc.batchItems.filter((b) => b.included).length}
        onSetMode={setMode}
        onUndo={() => useStudioStore.temporal.getState().undo()}
        onRedo={() => useStudioStore.temporal.getState().redo()}
        onChangeZoom={(z) => setUi({ zoomUi: z })}
        onOpenCanvasPresets={() => setUi({ inspectorTab: 'layout' })}
        onChangeTheme={(pref) => setUi({ uiTheme: pref })}
        onCopyStyleLink={() => void handleCopyStyleLink()}
        onExportProject={handleExportProjectFile}
        onImportProjectClick={() => projectUploadRef.current?.click()}
        onOpenCandyJar={() => setUi({ candyJarOpen: true })}
        onCopy={() => void handleCopyImage()}
        onDownload={() => void handleDownload()}
        onUpdateExportPrefs={(patch) =>
          updateDoc((d) => {
            Object.assign(d.exportPrefs, patch);
          })
        }
        onOpenCommandPalette={() => setUi({ commandPaletteOpen: true })}
        onOpenShortcuts={() => setUi({ shortcutsOpen: true })}
      />

      {/* Contextual Mode Strip */}
      {doc.mode === 'screenshot' && (
        <ContextualStrip
          isCropping={doc.ui.isCropping}
          autoBalance={activeSubject.autoBalance}
          showSafeZones={doc.canvas.showSafeZones}
          isOcrRunning={doc.ui.isOcrRunning}
          ocrStatusText={doc.ui.ocrStatusText}
          displayCaptureSupported={doc.ui.displayCaptureSupported}
          onToggleCrop={() => setUi({ isCropping: !doc.ui.isCropping })}
          onResetCrop={() => updateActiveSubject({ crop: { x: 0, y: 0, w: 1, h: 1 } })}
          onToggleAutoBalance={handleToggleAutoBalance}
          onRunAutoRedactOcr={() => void handleRunAutoRedactOcr()}
          onCopyTextOcr={() => void handleCopyTextOcr()}
          onCaptureScreen={() => void handleCaptureScreen()}
          onToggleSafeZones={() =>
            updateDoc((d) => {
              d.canvas.showSafeZones = !d.canvas.showSafeZones;
            })
          }
          onReplaceClick={() => mainUploadRef.current?.click()}
          onClearAll={() => {
            setCustomWallpaper(null);
            resetDocument();
          }}
        />
      )}

      {doc.mode === 'post' && (
        <PostCardDrawer onPickAvatar={() => avatarUploadRef.current?.click()} />
      )}

      {doc.mode === 'code' && (
        <CodeEditorDrawer
          redactCodeSecrets={redactCodeSecrets}
          onToggleRedactCodeSecrets={() => setRedactCodeSecrets((v) => !v)}
          onExportVectorSvg={() => {
            if (!tokenizedCode) return;
            const svg = buildVectorCodeSvg(
              tokenizedCode,
              doc.codeBlock,
              doc.background.meshBaseColor
            );
            triggerDownload(
              new Blob([svg], { type: 'image/svg+xml' }),
              `${doc.codeBlock.title || 'snippet'}.svg`
            );
            showPeakToast('Exported Vector Code SVG');
          }}
        />
      )}

      {doc.mode === 'multi' && (
        <MultiScreenControls onAddScreenshotClick={() => mainUploadRef.current?.click()} />
      )}

      {doc.mode === 'motion' && (
        <MotionTimeline
          assets={assets}
          codeCanvas={codeCanvas}
          customWallpaper={customWallpaper}
          onUploadVideoClick={() => videoUploadRef.current?.click()}
          onToast={showPeakToast}
        />
      )}

      {/* Main 2-Zone Workspace: Stage Left/Center + Precision Inspector Right */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {doc.mode === 'batch' ? (
          <BatchModeView
            assets={assets}
            customWallpaper={customWallpaper}
            onAddFilesClick={() => mainUploadRef.current?.click()}
            onToast={showPeakToast}
          />
        ) : doc.mode === 'appstore' ? (
          <AppStoreModeView
            assets={assets}
            customWallpaper={customWallpaper}
            onPickSlideImage={(slideIdx) => {
              slideUploadIdxRef.current = slideIdx;
              slideUploadRef.current?.click();
            }}
            onToast={showPeakToast}
          />
        ) : (
          <StageCanvas
            assets={assets}
            codeCanvas={codeCanvas}
            postCanvas={postCanvas}
            customWallpaper={customWallpaper}
            onAddLogoClick={() => logoUploadRef.current?.click()}
            onCopyStyleLink={() => void handleCopyStyleLink()}
            styleLinkCopied={styleLinkCopied}
            onToggleAutoBalance={handleToggleAutoBalance}
            onQuickCopy={() => void handleCopyImage()}
          />
        )}

        <RightInspector
          assets={assets}
          onAutoVibe={handleAutoVibe}
          onShuffle={handleShuffle}
          onApplyStylePreset={handleApplyStylePreset}
          onPickWallpaper={() => wallpaperUploadRef.current?.click()}
          onCopyStyleLink={() => void handleCopyStyleLink()}
          styleLinkCopied={styleLinkCopied}
        />
      </div>

      {/* Drag-over Drop Curtain */}
      {dragOver && (
        <div
          className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center border-2 border-dashed"
          style={{
            backgroundColor: 'rgba(18, 18, 20, 0.72)',
            borderColor: 'var(--accent-primary)',
          }}
        >
          <div
            className="rounded-xl px-6 py-4 text-sm font-semibold shadow-2xl"
            style={{
              backgroundColor: 'var(--surface-popover)',
              border: '1px solid var(--border-strong)',
            }}
          >
            Drop image to open on Stage — drop multiple images to populate Batch Queue
          </div>
        </div>
      )}

      {/* Command Palette (⌘K) & Keyboard Shortcuts (?) */}
      <CommandPalette
        open={doc.ui.commandPaletteOpen}
        onClose={() => setUi({ commandPaletteOpen: false })}
        onSwitchMode={setMode}
        onSelectTool={(t) => setUi({ activeTool: t })}
        onApplyStylePreset={handleApplyStylePreset}
        onApplyLookRecipe={applyLookRecipe}
        onApplyPlatformPreset={applyPlatformPreset}
        onSetFrameStyle={(fs: FrameStyle) => updateActiveSubject({ frameStyle: fs })}
        onRunAutoBalance={handleToggleAutoBalance}
        onRunAutoVibe={handleAutoVibe}
        onRunAutoRedact={() => void handleRunAutoRedactOcr()}
        onShuffle={handleShuffle}
        onOpenCandyJar={() => setUi({ candyJarOpen: true })}
        onExportProject={handleExportProjectFile}
        onCopy={() => void handleCopyImage()}
        onDownload={() => void handleDownload()}
      />

      <ShortcutsModal
        open={doc.ui.shortcutsOpen}
        onClose={() => setUi({ shortcutsOpen: false })}
      />

      <CandyJarModal
        open={doc.ui.candyJarOpen}
        onClose={() => setUi({ candyJarOpen: false })}
        assets={assets}
        onShuffle={handleShuffle}
      />
    </div>
  );
}

export default App;
