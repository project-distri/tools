/**
 * Studio Top Header Bar
 * Synthesizes ShotCandy's animated ModeSwitch & Size Pill (MIT) with
 * Screenshot-Studio's clean action controls (Apache 2.0) and DistriDash nav integration.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import {
  ArrowLeft,
  Check,
  Code2,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  MessageSquareQuote,
  Monitor,
  Redo2,
  Shuffle,
  Smartphone,
  Sparkles,
  Sun,
  Moon,
  SunMoon,
  Trash2,
  Undo2,
} from "lucide-react";
import { formatSizeLabel, SIZE_PRESETS } from "../../engine/scene/defaults";
import type { StudioMode, ThemePreference } from "../../engine/scene/types";
import { isEmbedMode } from "../../lib/embed";
import { useStudioStore } from "../../state/store";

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

export function ModeSwitch() {
  const mode = useStudioStore((s) => s.mode);
  const setMode = useStudioStore((s) => s.setMode);
  const rootRef = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);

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
}

export function Header() {
  const embed = isEmbedMode();
  const scene = useStudioStore((s) => s.scene);
  const theme = useStudioStore((s) => s.theme);
  const setTheme = useStudioStore((s) => s.setTheme);
  const setSceneField = useStudioStore((s) => s.setSceneField);
  const resetSceneToEmpty = useStudioStore((s) => s.resetSceneToEmpty);
  const pushToast = useStudioStore((s) => s.pushToast);

  const canUndo = useStore(useStudioStore.temporal, (t) => t.pastStates.length > 0);
  const canRedo = useStore(useStudioStore.temporal, (t) => t.futureStates.length > 0);

  const [sizeOpen, setSizeOpen] = useState(false);
  const sizeRef = useRef<HTMLDivElement>(null);

  const hasContent = scene.content.kind !== "image" || Boolean(scene.content.assetId);

  useEffect(() => {
    if (!sizeOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (sizeRef.current && !sizeRef.current.contains(e.target as Node)) {
        setSizeOpen(false);
      }
    };
    window.addEventListener("mousedown", onDocDown);
    return () => window.removeEventListener("mousedown", onDocDown);
  }, [sizeOpen]);

  const cycleTheme = () => {
    const order: ThemePreference[] = ["system", "light", "dark"];
    const next = order[(order.indexOf(theme) + 1) % order.length]!;
    setTheme(next);
  };

  const ThemeIcon = theme === "light" ? Sun : theme === "dark" ? Moon : SunMoon;

  return (
    <header className="studio-header">
      {!embed && (
        <a
          href="/tools/"
          className="btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 mr-1"
          title="Back to DistriDash Tools"
        >
          <ArrowLeft size={14} />
          <span className="hidden sm:inline">Tools</span>
        </a>
      )}

      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <Sparkles size={16} strokeWidth={2.4} />
        </div>
        <span className="word hidden lg:inline">Screenshot Studio</span>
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
          <span>{formatSizeLabel(scene.canvas.size)}</span>
          <span className="mono hidden xl:inline">
            {scene.canvas.size.kind === "fixed"
              ? `${scene.canvas.size.width}×${scene.canvas.size.height}`
              : scene.canvas.size.kind === "aspect"
                ? `${scene.canvas.size.ratioW}:${scene.canvas.size.ratioH}`
                : "Auto"}
          </span>
        </button>

        {sizeOpen && (
          <div
            className="sc-popover absolute right-0 mt-2 w-60 p-1.5"
            role="menu"
            aria-label="Canvas aspect presets"
          >
            {SIZE_PRESETS.map((preset) => {
              const selected =
                (preset.size.kind === "auto" && scene.canvas.size.kind === "auto") ||
                ("presetId" in scene.canvas.size && scene.canvas.size.presetId === preset.id);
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

      {/* Quick Style Shuffle / Auto-Beautify trigger */}
      <button
        type="button"
        className="icon-btn hidden md:inline-grid"
        disabled={!hasContent}
        onClick={() => pushToast("Full palette Auto-Beautify activates in Step 4", "info")}
        title="Shuffle style (S)"
        aria-label="Shuffle style"
      >
        <Shuffle size={15} />
      </button>

      {/* Theme Toggle */}
      <button
        type="button"
        className="icon-btn"
        onClick={cycleTheme}
        title={`Theme: ${theme} (click to switch Light / Cocoa Dark / System)`}
        aria-label={`Theme mode: ${theme}`}
      >
        <ThemeIcon size={16} />
      </button>

      {/* Clear workspace when loaded */}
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
      <div className="split">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!hasContent}
          onClick={() => pushToast("High-DPI Canvas 2D export unlocks in Step 2!", "info")}
          title="Copy or Export high-res PNG"
        >
          <Copy size={14} />
          <span className="hidden sm:inline">Copy</span>
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!hasContent}
          onClick={() => pushToast("Export menu (PNG / WebP / SVG / Video) activates in Step 2–7", "info")}
          aria-label="Export options"
        >
          <Download size={14} />
        </button>
      </div>
    </header>
  );
}
