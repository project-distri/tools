/**
 * @file Studio Top Header Bar & Export Split Menu (`Header.tsx`)
 *
 * Role in DistriDash Screenshot Beautifier:
 *   Persistent top application header providing navigation back to DistriDash Tools
 *   (suppressed in embed mode), the workspace `ModeSwitch` tab strip, canvas aspect/size
 *   presets, temporal undo/redo triggers, style gallery/shuffle/command-palette launchers,
 *   theme cycling, scene clearing, and 1×–3× PNG/WebP/JPEG/SVG export + clipboard copy.
 *
 * Architectural Pipeline Position:
 *   Reads/mutates `useStudioStore` and `useStudioStore.temporal` (Zundo undo stack).
 *   For raster clipboard copy (`copySceneToClipboard`) and file download (`exportSceneBlob`),
 *   resolves the target scene (substituting the active App Store slide via `slideScene`
 *   when `mode === "appstore"`) and invokes the deterministic `engine/export/export` pipeline.
 *
 * Primary Exports:
 *   - `ModeSwitch`: Animated pill-indicator tab switcher across all 9 studio modes.
 *   - `Header`: Top toolbar component with canvas ratio selector and export menu.
 */
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import {
  ArrowLeft,
  Check,
  Code2,
  Command,
  Copy,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  MessageSquareQuote,
  Monitor,
  Moon,
  Redo2,
  Shuffle,
  Smartphone,
  Sparkles,
  Sun,
  SunMoon,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  type ExportFormat,
  copySceneToClipboard,
  exportSceneBlob,
  triggerBlobDownload,
} from "../../engine/export/export";
import { exportCodeSvg } from "../../engine/code/svg";
import { slideScene } from "../../engine/appstore/set";
import { activeLayout } from "../../engine/scene/layouts";
import { shownScreens } from "../../engine/scene/slots";
import { formatSizeLabel, SIZE_PRESETS } from "../../engine/scene/defaults";
import type { StudioMode, ThemePreference } from "../../engine/scene/types";
import { isEmbedMode } from "../../lib/embed";
import { getEngineAssetResolver } from "../../state/assets";
import { useStudioStore } from "../../state/store";

/** Ordered workspace mode definitions rendered inside `ModeSwitch`. */
const MODES: readonly { id: StudioMode; label: string; icon: typeof ImageIcon }[] = [
  { id: "screenshot", label: "Screenshot", icon: ImageIcon },
  { id: "browser", label: "Browser", icon: Monitor },
  { id: "device", label: "Device", icon: Smartphone },
  { id: "multi", label: "Multi", icon: LayoutGrid },
  { id: "post", label: "Post", icon: MessageSquareQuote },
  { id: "code", label: "Code", icon: Code2 },
  { id: "appstore", label: "App Store", icon: Smartphone },
  { id: "batch", label: "Batch", icon: Layers },
  { id: "motion", label: "Motion", icon: Film },
];

/**
 * Animated segmented mode switcher across all nine studio workflows.
 *
 * Measures the active `button.on` bounds via `useLayoutEffect` and `ResizeObserver`
 * so the sliding pill tracks responsive label collapsing without layout flicker.
 */
export const ModeSwitch = memo(function ModeSwitch() {
  const mode = useStudioStore((s) => s.mode);
  const setMode = useStudioStore((s) => s.setMode);
  const rootRef = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);

  // Measure active tab dimensions synchronously on mode change and viewport resize
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const btn = root.querySelector<HTMLButtonElement>("button.on");
      if (btn) setPill({ left: btn.offsetLeft, width: btn.offsetWidth });
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(root);
    return () => ro?.disconnect();
  }, [mode]);

  return (
    <div ref={rootRef} className="mode-switch" role="tablist" aria-label="Studio workspace mode">
      {pill && (
        <span
          className="ms-pill"
          aria-hidden="true"
          style={{ width: pill.width, transform: `translateX(${pill.left}px)` }}
        />
      )}
      {MODES.map((m) => {
        const Icon = m.icon;
        const on = mode === m.id;
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={on}
            className={on ? "on" : undefined}
            onClick={() => setMode(m.id)}
            title={m.label}
          >
            <Icon size={14} />
            <span className="lbl">{m.label}</span>
          </button>
        );
      })}
    </div>
  );
});

/**
 * Top studio header bar hosting mode controls, canvas size menu, history, and export actions.
 */
export const Header = memo(function Header() {
  const embed = isEmbedMode();
  const canvasSize = useStudioStore((s) => s.scene.canvas.size);
  const contentKind = useStudioStore((s) => s.scene.content.kind);
  const hasContent = useStudioStore(
    (s) =>
      s.mode === "appstore" ||
      s.scene.content.kind !== "image" ||
      Boolean(s.scene.content.assetId) ||
      (Boolean(activeLayout(s.scene)) && shownScreens(s.scene).some((sc) => Boolean(sc.assetId))),
  );
  const theme = useStudioStore((s) => s.theme);
  const setTheme = useStudioStore((s) => s.setTheme);
  const setSceneField = useStudioStore((s) => s.setSceneField);
  const setGalleryOpen = useStudioStore((s) => s.setGalleryOpen);
  const setCommandOpen = useStudioStore((s) => s.setCommandOpen);
  const mode = useStudioStore((s) => s.mode);
  const shuffleComposition = useStudioStore((s) => s.shuffleComposition);
  const resetSceneToEmpty = useStudioStore((s) => s.resetSceneToEmpty);
  const pushToast = useStudioStore((s) => s.pushToast);

  const canUndo = useStore(useStudioStore.temporal, (t) => t.pastStates.length > 0);
  const canRedo = useStore(useStudioStore.temporal, (t) => t.futureStates.length > 0);

  const [sizeOpen, setSizeOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportScale, setExportScale] = useState<1 | 2 | 3>(2);
  const [busyExport, setBusyExport] = useState(false);
  const [copied, setCopied] = useState(false);

  const sizeRef = useRef<HTMLDivElement>(null);
  const exportRef = useRef<HTMLDivElement>(null);

  // Close open header popovers on outside click
  useEffect(() => {
    if (!sizeOpen && !exportOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (sizeRef.current && !sizeRef.current.contains(e.target as Node)) setSizeOpen(false);
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) setExportOpen(false);
    };
    window.addEventListener("mousedown", onDocDown);
    return () => window.removeEventListener("mousedown", onDocDown);
  }, [sizeOpen, exportOpen]);

  const cycleTheme = () => {
    const order: ThemePreference[] = ["system", "light", "dark"];
    setTheme(order[(order.indexOf(theme) + 1) % order.length]!);
  };

  const handleQuickShuffle = () => {
    shuffleComposition();
  };

  /** Copies a 2× PNG render of the active scene (or active App Store slide) to the clipboard. */
  const handleCopy = async () => {
    if (!hasContent || busyExport) return;
    setBusyExport(true);
    try {
      const assets = getEngineAssetResolver();
      const { scene, appStore } = useStudioStore.getState();
      const targetScene =
        mode === "appstore" ? slideScene(appStore, scene, appStore.activeIndex, assets) : scene;
      const { width, height } = await copySceneToClipboard(targetScene, assets, 2);
      setCopied(true);
      pushToast(`Copied ${width} × ${height} PNG to clipboard`, "success");
      setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Could not copy image.", "danger");
    } finally {
      setBusyExport(false);
    }
  };

  /** Rasterizes the active scene at `exportScale` (`1×`–`3×`) and downloads the selected format. */
  const handleDownload = async (format: ExportFormat) => {
    if (!hasContent || busyExport) return;
    setBusyExport(true);
    setExportOpen(false);
    try {
      const assets = getEngineAssetResolver();
      const { scene, appStore } = useStudioStore.getState();
      const targetScene =
        mode === "appstore" ? slideScene(appStore, scene, appStore.activeIndex, assets) : scene;
      const { blob, width, height } = await exportSceneBlob(targetScene, assets, {
        format,
        scale: exportScale,
      });
      const safeName = (targetScene.meta.name || "screenshot").replace(/[^a-z0-9-_]+/gi, "-");
      triggerBlobDownload(blob, `${safeName}-${exportScale}x.${format}`);
      pushToast(`Exported ${width} × ${height} ${format.toUpperCase()}`, "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Export failed.", "danger");
    } finally {
      setBusyExport(false);
    }
  };

  /** Downloads a standalone vector SVG when inspecting a `code` card scene. */
  const handleDownloadSvg = () => {
    const currentScene = useStudioStore.getState().scene;
    if (currentScene.content.kind !== "code") return;
    setExportOpen(false);
    const svg = exportCodeSvg(currentScene);
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const base = (currentScene.content.title || "code-snippet").replace(/\.[^.]+$/, "");
    triggerBlobDownload(blob, `${base}.svg`);
    pushToast(`Exported crisp vector SVG (${base}.svg)`, "success");
  };

  const ThemeIcon = theme === "light" ? Sun : theme === "dark" ? Moon : SunMoon;

  return (
    <header className="studio-header">
      {!embed && (
        <a
          href="/tools"
          className="btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 mr-1"
          title="Back to DistriDash Tools"
        >
          <ArrowLeft size={14} />
          <span className="hidden sm:inline">Tools</span>
        </a>
      )}

      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <rect
              x="3.2"
              y="4.2"
              width="14.2"
              height="11.8"
              rx="2.6"
              fill="rgba(255,255,255,0.14)"
              stroke="currentColor"
              strokeWidth="1.9"
            />
            <circle cx="6.2" cy="7.2" r="0.9" fill="currentColor" />
            <circle cx="8.8" cy="7.2" r="0.9" fill="currentColor" />
            <path
              d="M6.2 12.2h6.4"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
            <path
              d="M18.2 13.1l.95 2.45 2.45.95-2.45.95-.95 2.45-.95-2.45-2.45-.95 2.45-.95.95-2.45z"
              fill="#10b981"
              stroke="#ffffff"
              strokeWidth="0.6"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <span className="word hidden lg:inline">Screenshot Beautifier</span>
        <a
          href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screenshot_beautifier"
          target="_blank"
          rel="noopener noreferrer"
          className="hidden sm:inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition hover:opacity-85"
          style={{
            borderColor: "var(--sc-line-strong)",
            background: "var(--sc-well)",
            color: "var(--sc-ink-2)",
          }}
        >
          <span>by DistriDash</span>
          <ExternalLink size={10} />
        </a>
      </div>

      <div className="header-sep" />

      <ModeSwitch />

      <div className="header-spacer" />

      {/* Canvas Ratio Selector Popover */}
      <div className="relative" ref={sizeRef}>
        <button
          type="button"
          className="chip"
          aria-expanded={sizeOpen}
          onClick={() => setSizeOpen((v) => !v)}
          title="Canvas aspect ratio & dimensions"
        >
          <span>{formatSizeLabel(canvasSize)}</span>
          <span className="mono hidden xl:inline">
            {canvasSize.kind === "fixed"
              ? `${canvasSize.width}×${canvasSize.height}`
              : canvasSize.kind === "aspect"
                ? `${canvasSize.ratioW}:${canvasSize.ratioH}`
                : "Auto"}
          </span>
        </button>

        {sizeOpen && (
          <div className="sc-popover absolute right-0 mt-2 w-60 p-1.5" role="menu">
            {SIZE_PRESETS.map((preset) => {
              const selected =
                (preset.size.kind === "auto" && canvasSize.kind === "auto") ||
                ("presetId" in canvasSize && canvasSize.presetId === preset.id);
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    setSceneField(["canvas", "size"], preset.size);
                    setSizeOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-xs transition-colors"
                  style={{
                    background: selected ? "var(--sc-well)" : "transparent",
                    color: selected ? "var(--sc-ink)" : "var(--sc-ink-2)",
                  }}
                >
                  <div>
                    <div className="font-semibold flex items-center gap-1.5">
                      {preset.label}
                      {selected && <Check size={12} style={{ color: "var(--sc-accent-text)" }} />}
                    </div>
                    <div className="text-[11px]" style={{ color: "var(--sc-ink-3)" }}>
                      {preset.hint}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Undo / Redo */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          className="icon-btn sm"
          disabled={!canUndo}
          onClick={() => useStudioStore.temporal.getState().undo()}
          title="Undo (⌘/Ctrl+Z)"
          aria-label="Undo"
        >
          <Undo2 size={15} />
        </button>
        <button
          type="button"
          className="icon-btn sm"
          disabled={!canRedo}
          onClick={() => useStudioStore.temporal.getState().redo()}
          title="Redo (⌘/Ctrl+Shift+Z)"
          aria-label="Redo"
        >
          <Redo2 size={15} />
        </button>
      </div>

      {/* Candy Jar Style Gallery */}
      <button
        type="button"
        className="icon-btn hidden sm:inline-grid"
        onClick={() => setGalleryOpen(true)}
        title="Candy Jar Style Gallery (G)"
        aria-label="Open Style Gallery"
      >
        <Sparkles size={15} />
      </button>

      {/* Art-Directed Smart Shuffle */}
      <button
        type="button"
        className="icon-btn hidden md:inline-grid"
        onClick={handleQuickShuffle}
        title="Smart Shuffle look (S)"
        aria-label="Shuffle look"
      >
        <Shuffle size={15} />
      </button>

      {/* Command Palette & Project Save/Load */}
      <button
        type="button"
        className="icon-btn hidden md:inline-grid"
        onClick={() => setCommandOpen(true)}
        title="Command Palette, Brand Kits & Project (.studio.json) (⌘/Ctrl+K)"
        aria-label="Open Command Palette"
      >
        <Command size={15} />
      </button>

      {/* Theme Toggle */}
      <button
        type="button"
        className="icon-btn"
        onClick={cycleTheme}
        title={`Theme: ${theme}`}
        aria-label={`Theme mode: ${theme}`}
      >
        <ThemeIcon size={16} />
      </button>

      {hasContent && (
        <button
          type="button"
          className="icon-btn"
          onClick={resetSceneToEmpty}
          title="Clear current screenshot"
          aria-label="Clear screenshot"
        >
          <Trash2 size={15} />
        </button>
      )}

      {/* Copy & Export Split Actions */}
      <div className="relative" ref={exportRef}>
        <div className="split">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!hasContent || busyExport}
            onClick={() => void handleCopy()}
            title="Copy crisp 2x PNG to clipboard"
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!hasContent || busyExport}
            aria-expanded={exportOpen}
            onClick={() => setExportOpen((v) => !v)}
            aria-label="Download exported image"
          >
            <Download size={14} />
          </button>
        </div>

        {exportOpen && (
          <div className="sc-popover absolute right-0 mt-2 w-56 p-2.5 space-y-2.5" role="menu">
            <div>
              <div className="text-[11px] font-bold mb-1" style={{ color: "var(--sc-ink-3)" }}>
                Resolution Scale
              </div>
              <div className="grid grid-cols-3 gap-1">
                {([1, 2, 3] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setExportScale(s)}
                    className="py-1 rounded-lg text-xs font-semibold"
                    style={{
                      background: exportScale === s ? "var(--sc-ink)" : "var(--sc-well)",
                      color: exportScale === s ? "var(--sc-on-ink)" : "var(--sc-ink-2)",
                    }}
                  >
                    {s}×
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1 pt-1 border-t" style={{ borderColor: "var(--sc-line)" }}>
              {(["png", "webp", "jpeg"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => void handleDownload(fmt)}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold hover:bg-black/5"
                  style={{ color: "var(--sc-ink)" }}
                >
                  <span>Download {fmt.toUpperCase()}</span>
                  <span className="mono text-[10px]" style={{ color: "var(--sc-ink-3)" }}>
                    {exportScale}×
                  </span>
                </button>
              ))}
              {contentKind === "code" && (
                <button
                  type="button"
                  onClick={handleDownloadSvg}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold hover:bg-black/5"
                  style={{ color: "var(--sc-accent-text)" }}
                >
                  <span>Download SVG</span>
                  <span className="mono text-[10px]">Vector</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
});
