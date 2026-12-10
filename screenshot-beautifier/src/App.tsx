import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CanvasStage } from './components/CanvasStage';
import { RightInspector, type InspectorTab } from './components/RightInspector';
import { ShortcutsModal } from './components/ShortcutsModal';
import { TopUtilityBar } from './components/TopUtilityBar';
import {
  STYLE_PRESETS,
  createExampleLaunchState,
  createInitialStudioState,
} from './data/presets';
import { analyzeImageElement, buildPresetFromPalette } from './lib/colorAnalysis';
import { isEmbedMode, observeEmbedHeight, subscribeToParentTheme } from '../../shared/embed';
import {
  buildExportFilename,
  canvasToBlob,
  copyPngPromiseToClipboard,
  detectWebpExportSupport,
  renderOffscreenExportCanvas,
  triggerBlobDownload,
} from './lib/exportEngine';
import { clampCropRect, computeRenderLayout } from './lib/geometry';
import { createProceduralSampleScreenshot } from './lib/sampleGenerator';
import { isEditableElement } from './lib/shortcuts';
import {
  loadInitialStudioState,
  loadInitialTheme,
  loadPersistedScreenshotDataUrl,
  persistStudioState,
  savePersistedScreenshotDataUrl,
  saveTheme,
} from './lib/storage';
import type {
  AnnotationItem,
  CropRect,
  ExportFormat,
  ExportScale,
  ImageAnalysis,
  StudioState,
  ThemeMode,
  ToolMode,
} from './types/studio';

const MAX_HISTORY = 32;

function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = dataUrl;
  });
}

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Invalid image file'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

export function App() {
  const embed = isEmbedMode();
  const shellRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [state, setState] = useState<StudioState>(() => loadInitialStudioState());
  const stateRef = useRef(state);
  stateRef.current = state;

  const historyRef = useRef<StudioState[]>([state]);
  const [historyMeta, setHistoryMeta] = useState({ index: 0, length: 1 });

  const initialSample = useMemo(() => createProceduralSampleScreenshot(), []);
  const initialSampleAnalysis = useMemo(
    () => analyzeImageElement(initialSample, initialSample.width, initialSample.height),
    [initialSample]
  );

  const [sourceImage, setSourceImage] = useState<CanvasImageSource>(initialSample);
  const [sourceSize, setSourceSize] = useState({
    width: initialSample.width,
    height: initialSample.height,
  });
  const [isSample, setIsSample] = useState(true);
  const [analysis, setAnalysis] = useState<ImageAnalysis>(initialSampleAnalysis);

  const [activeTab, setActiveTab] = useState<InspectorTab>('style');
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCropping, setIsCropping] = useState(false);
  const [draftCrop, setDraftCrop] = useState<CropRect>(state.crop);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [pastePulse, setPastePulse] = useState(false);

  const [exportScale, setExportScale] = useState<ExportScale>(2);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('png');
  const [webpSupported, setWebpSupported] = useState(true);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'fallback'>('idle');

  const peakToastShownRef = useRef(false);
  const [toastInfo, setToastInfo] = useState({ visible: false, headline: '' });

  // Sync theme to documentElement (data-theme + dark class) & parent embed
  useEffect(() => subscribeToParentTheme(setTheme), []);
  useEffect(() => observeEmbedHeight(shellRef.current), []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  // Feature-detect native canvas image/webp encoding (handles Safari silent PNG fallback)
  useEffect(() => {
    void detectWebpExportSupport().then((supported) => {
      setWebpSupported(supported);
      if (!supported) {
        setExportFormat('png');
      }
    });
  }, []);

  // Restore last pasted/dropped screenshot from IndexedDB across reloads
  useEffect(() => {
    let active = true;
    void loadPersistedScreenshotDataUrl().then(async (savedUrl) => {
      if (!active || !savedUrl) return;
      try {
        const img = await loadImageFromDataUrl(savedUrl);
        if (!active) return;
        const nextAnalysis = analyzeImageElement(img, img.naturalWidth, img.naturalHeight);
        setSourceImage(img);
        setSourceSize({ width: img.naturalWidth, height: img.naturalHeight });
        setAnalysis(nextAnalysis);
        setIsSample(false);
      } catch {
        // Corrupted saved entry; keep sample safely
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist StudioState to localStorage smoothly
  useEffect(() => {
    const timer = window.setTimeout(() => {
      persistStudioState(state);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [state]);

  const commitState = useCallback((next: StudioState, pushHistory = true) => {
    setState(next);
    stateRef.current = next;
    if (!pushHistory) return;

    const currentHistory = historyRef.current.slice(0, historyMeta.index + 1);
    currentHistory.push(next);
    if (currentHistory.length > MAX_HISTORY) {
      currentHistory.shift();
    }
    historyRef.current = currentHistory;
    setHistoryMeta({
      index: currentHistory.length - 1,
      length: currentHistory.length,
    });
  }, [historyMeta.index]);

  const patchState = useCallback(
    (patch: Partial<StudioState>, pushHistory = true) => {
      commitState({ ...stateRef.current, ...patch }, pushHistory);
    },
    [commitState]
  );

  const handleUndo = useCallback(() => {
    if (historyMeta.index <= 0) return;
    const nextIdx = historyMeta.index - 1;
    const snapshot = historyRef.current[nextIdx];
    if (!snapshot) return;
    setState(snapshot);
    stateRef.current = snapshot;
    setHistoryMeta({ index: nextIdx, length: historyRef.current.length });
    setSelectedId(null);
  }, [historyMeta.index]);

  const handleRedo = useCallback(() => {
    if (historyMeta.index >= historyRef.current.length - 1) return;
    const nextIdx = historyMeta.index + 1;
    const snapshot = historyRef.current[nextIdx];
    if (!snapshot) return;
    setState(snapshot);
    stateRef.current = snapshot;
    setHistoryMeta({ index: nextIdx, length: historyRef.current.length });
    setSelectedId(null);
  }, [historyMeta.index]);

  const applyIncomingScreenshotBlob = useCallback(
    async (blob: Blob) => {
      try {
        const dataUrl = await fileToDataUrl(blob);
        const img = await loadImageFromDataUrl(dataUrl);
        const nextAnalysis = analyzeImageElement(img, img.naturalWidth, img.naturalHeight);
        const wasSample = isSample;

        setSourceImage(img);
        setSourceSize({ width: img.naturalWidth, height: img.naturalHeight });
        setAnalysis(nextAnalysis);
        setIsSample(false);
        setIsCropping(false);
        setSelectedId(null);

        // Preserve user's active framing/background/padding, reset crop for fresh dimensions
        commitState({
          ...stateRef.current,
          crop: { x: 0, y: 0, width: 1, height: 1 },
          annotations: wasSample ? [] : stateRef.current.annotations,
        });

        setPastePulse(true);
        window.setTimeout(() => setPastePulse(false), 550);
        void savePersistedScreenshotDataUrl(dataUrl);
      } catch {
        // Ignore non-image or unreadable drops quietly
      }
    },
    [commitState, isSample]
  );

  // Window-wide Ctrl/Cmd+V paste & full-viewport drag-drop
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void applyIncomingScreenshotBlob(blob);
            break;
          }
        }
      }
    };

    let dragCounter = 0;
    const handleDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        dragCounter++;
        setIsDraggingFile(true);
      }
    };
    const handleDragLeave = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        dragCounter = Math.max(0, dragCounter - 1);
        if (dragCounter === 0) setIsDraggingFile(false);
      }
    };
    const handleDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
      }
    };
    const handleDrop = (e: DragEvent) => {
      dragCounter = 0;
      setIsDraggingFile(false);
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      for (const file of files) {
        if (file.type.startsWith('image/')) {
          e.preventDefault();
          void applyIncomingScreenshotBlob(file);
          break;
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('paste', handlePaste);
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, [applyIncomingScreenshotBlob]);

  const maybeShowPeakToast = useCallback((headline: string, forceShow = false) => {
    if (!forceShow && peakToastShownRef.current) {
      return;
    }
    peakToastShownRef.current = true;
    setToastInfo({ visible: true, headline });
    window.setTimeout(() => {
      setToastInfo((prev) => (prev.headline === headline ? { ...prev, visible: false } : prev));
    }, 8500);
  }, []);

  const handleCopy = useCallback(() => {
    const current = stateRef.current;
    const fallbackName = buildExportFilename('png', exportScale);

    const blobPromiseFactory = async () => {
      const { canvas } = renderOffscreenExportCanvas(
        current,
        analysis,
        sourceImage,
        sourceSize.width,
        sourceSize.height,
        exportScale
      );
      return canvasToBlob(canvas, 'png');
    };

    void copyPngPromiseToClipboard(blobPromiseFactory, fallbackName).then((outcome) => {
      if (outcome === 'copied') {
        setCopyState('copied');
        maybeShowPeakToast(`Copied ${exportScale}× PNG · Zero watermark`);
        window.setTimeout(() => setCopyState('idle'), 1800);
      } else {
        setCopyState('fallback');
        maybeShowPeakToast('Clipboard blocked — downloaded PNG instead', true);
        window.setTimeout(() => setCopyState('idle'), 1800);
      }
    });
  }, [analysis, exportScale, maybeShowPeakToast, sourceImage, sourceSize]);

  const handleDownload = useCallback(async () => {
    const safeFormat: ExportFormat =
      exportFormat === 'webp' && !webpSupported ? 'png' : exportFormat;
    const { canvas } = renderOffscreenExportCanvas(
      stateRef.current,
      analysis,
      sourceImage,
      sourceSize.width,
      sourceSize.height,
      exportScale
    );
    const blob = await canvasToBlob(canvas, safeFormat);
    const actualFormat: ExportFormat = blob.type === 'image/webp' ? 'webp' : 'png';
    triggerBlobDownload(blob, buildExportFilename(actualFormat, exportScale));
    maybeShowPeakToast(`Saved ${exportScale}× ${actualFormat.toUpperCase()} · Zero watermark`);
  }, [
    analysis,
    exportFormat,
    exportScale,
    maybeShowPeakToast,
    sourceImage,
    sourceSize,
    webpSupported,
  ]);

  const handleShufflePreset = useCallback(() => {
    const currentIdx = STYLE_PRESETS.findIndex((p) => p.id === stateRef.current.presetId);
    const nextPreset = STYLE_PRESETS[(currentIdx + 1) % STYLE_PRESETS.length] ?? STYLE_PRESETS[0]!;
    patchState({
      presetId: nextPreset.id,
      customPreset: null,
      backgroundMode:
        stateRef.current.backgroundMode === 'transparent' ? 'mesh' : stateRef.current.backgroundMode,
    });
  }, [patchState]);

  const handleMatchShot = useCallback(() => {
    const matched = buildPresetFromPalette(analysis);
    patchState({
      customPreset: matched,
      presetId: matched.id,
      backgroundMode: 'mesh',
    });
  }, [analysis, patchState]);

  // Keyboard shortcut dispatcher with editable-element guardrails
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const inInput = isEditableElement(e.target);
      const key = e.key.toLowerCase();
      const mod = e.metaKey || e.ctrlKey;

      if (mod && key === 's') {
        e.preventDefault();
        void handleDownload();
        return;
      }

      if (inInput) return;

      if (mod && key === 'c') {
        e.preventDefault();
        handleCopy();
        return;
      }

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (mod && key === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (mod || e.altKey) return;

      if (key === '?') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else if (isCropping) {
          setIsCropping(false);
          setDraftCrop(stateRef.current.crop);
        } else if (selectedId) {
          setSelectedId(null);
        } else {
          setToolMode('select');
        }
        return;
      }

      if (key === 'v') {
        setToolMode('select');
      } else if (key === 'a') {
        setIsCropping(false);
        setToolMode('arrow');
      } else if (key === 'b') {
        setIsCropping(false);
        setToolMode('blur');
      } else if (key === 's') {
        handleShufflePreset();
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && selectedId) {
        e.preventDefault();
        const next = stateRef.current.annotations.filter((item) => item.id !== selectedId);
        patchState({ annotations: next });
        setSelectedId(null);
      } else if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        const step = e.shiftKey ? 0.02 : 0.004;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;

        if (selectedId) {
          e.preventDefault();
          const next = stateRef.current.annotations.map((item) => {
            if (item.id !== selectedId) return item;
            if (item.kind === 'arrow') {
              return {
                ...item,
                startX: item.startX + dx,
                startY: item.startY + dy,
                controlX: item.controlX + dx,
                controlY: item.controlY + dy,
                endX: item.endX + dx,
                endY: item.endY + dy,
              };
            }
            return {
              ...item,
              x: Math.max(0, Math.min(1 - item.width, item.x + dx)),
              y: Math.max(0, Math.min(1 - item.height, item.y + dy)),
            };
          });
          patchState({ annotations: next });
        } else if (toolMode === 'select') {
          e.preventDefault();
          const posStep = e.shiftKey ? 0.08 : 0.02;
          const pdx = e.key === 'ArrowLeft' ? -posStep : e.key === 'ArrowRight' ? posStep : 0;
          const pdy = e.key === 'ArrowUp' ? -posStep : e.key === 'ArrowDown' ? posStep : 0;
          patchState({
            offsetX: Math.max(-1, Math.min(1, stateRef.current.offsetX + pdx)),
            offsetY: Math.max(-1, Math.min(1, stateRef.current.offsetY + pdy)),
          });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleCopy,
    handleDownload,
    handleRedo,
    handleShufflePreset,
    handleUndo,
    isCropping,
    patchState,
    selectedId,
    shortcutsOpen,
    toolMode,
  ]);

  const currentLayout = useMemo(
    () => computeRenderLayout(sourceSize.width, sourceSize.height, state),
    [sourceSize.width, sourceSize.height, state]
  );

  const exportPixelWidth = Math.round(currentLayout.canvasWidth * exportScale);
  const exportPixelHeight = Math.round(currentLayout.canvasHeight * exportScale);

  const hasCustomCrop =
    state.crop.x > 0.005 ||
    state.crop.y > 0.005 ||
    state.crop.width < 0.995 ||
    state.crop.height < 0.995;

  return (
    <div
      ref={shellRef}
      className={
        embed
          ? 'flex w-full flex-col overflow-hidden rounded-xl lg:h-[700px]'
          : 'flex h-screen w-screen flex-col overflow-hidden'
      }
      style={{
        backgroundColor: 'var(--bg-stage)',
        color: 'var(--text-primary)',
        border: embed ? '1px solid var(--border-hairline)' : undefined,
      }}
    >
      {/* Hidden File Upload Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void applyIncomingScreenshotBlob(file);
          }
          e.target.value = '';
        }}
      />

      {/* Zone 1: Top Utility Bar */}
      <TopUtilityBar
        isEmbed={embed}
        theme={theme}
        canUndo={historyMeta.index > 0}
        canRedo={historyMeta.index < historyMeta.length - 1}
        isCropping={isCropping}
        hasCustomCrop={hasCustomCrop}
        canvasPresetId={state.canvasPresetId}
        exportLabel={`${exportPixelWidth}×${exportPixelHeight}`}
        onReplaceClick={() => fileInputRef.current?.click()}
        onToggleCrop={() => {
          if (!isCropping) {
            setDraftCrop(state.crop);
            setIsCropping(true);
            setSelectedId(null);
            setToolMode('select');
          } else {
            setIsCropping(false);
            setDraftCrop(state.crop);
          }
        }}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onReset={() => {
          commitState(createInitialStudioState());
          setIsCropping(false);
          setSelectedId(null);
        }}
        onLoadExample={() => {
          commitState(createExampleLaunchState());
          setIsCropping(false);
          setSelectedId(null);
        }}
        onOpenCanvasTab={() => setActiveTab('canvas')}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {/* Main Split Workspace: Zone 2 (Stage) + Zone 3/4 (Right Inspector + Export Dock) */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <CanvasStage
          sourceImage={sourceImage}
          sourceWidth={sourceSize.width}
          sourceHeight={sourceSize.height}
          isSample={isSample}
          pastePulse={pastePulse}
          state={state}
          analysis={analysis}
          toolMode={toolMode}
          selectedId={selectedId}
          isCropping={isCropping}
          draftCrop={draftCrop}
          exportScale={exportScale}
          exportFormat={exportFormat}
          toastInfo={toastInfo}
          onSelectAnnotation={setSelectedId}
          onChangeMode={setToolMode}
          onChangeAnnotations={(next: AnnotationItem[], commit = true) =>
            patchState({ annotations: next }, commit)
          }
          onChangeCrop={setDraftCrop}
          onApplyCrop={() => {
            patchState({ crop: clampCropRect(draftCrop) });
            setIsCropping(false);
          }}
          onResetCrop={() => {
            const full = { x: 0, y: 0, width: 1, height: 1 };
            setDraftCrop(full);
            patchState({ crop: full });
            setIsCropping(false);
          }}
          onCancelCrop={() => {
            setDraftCrop(state.crop);
            setIsCropping(false);
          }}
          onUpdatePosition={(offsetX, offsetY, commit) =>
            patchState({ offsetX, offsetY }, commit)
          }
          onUploadClick={() => fileInputRef.current?.click()}
          onDismissToast={() => setToastInfo((prev) => ({ ...prev, visible: false }))}
        />

        <RightInspector
          activeTab={activeTab}
          state={state}
          analysis={analysis}
          exportScale={exportScale}
          exportFormat={exportFormat}
          webpSupported={webpSupported}
          exportPixelWidth={exportPixelWidth}
          exportPixelHeight={exportPixelHeight}
          copyState={copyState}
          onTabChange={setActiveTab}
          onPatchState={patchState}
          onMatchShot={handleMatchShot}
          onShufflePreset={handleShufflePreset}
          onChangeScale={setExportScale}
          onChangeFormat={(fmt) => {
            if (fmt === 'webp' && !webpSupported) return;
            setExportFormat(fmt);
          }}
          onCopy={handleCopy}
          onDownload={() => void handleDownload()}
        />
      </div>

      {/* Full-Viewport Drag-and-Drop Overlay */}
      {isDraggingFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6"
          style={{
            backgroundColor: 'rgba(18, 18, 20, 0.78)',
            backdropFilter: 'blur(6px)',
          }}
        >
          <div
            className="flex max-w-md flex-col items-center rounded-2xl border-2 border-dashed px-10 py-10 text-center"
            style={{
              borderColor: 'var(--accent-primary)',
              backgroundColor: 'var(--bg-panel)',
              color: 'var(--text-primary)',
            }}
          >
            <p className="text-base font-semibold">Drop screenshot to beautify</p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Active background, frame, and padding carry forward automatically.
            </p>
          </div>
        </div>
      )}

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}

export default App;
