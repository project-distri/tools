import {
  ChevronDown,
  Crop,
  ExternalLink,
  HelpCircle,
  ImagePlus,
  Moon,
  Redo2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Undo2,
} from 'lucide-react';
import { resolveCanvasPreset } from '../data/presets';
import type { CanvasPresetId, ThemeMode } from '../types/studio';

interface TopUtilityBarProps {
  isEmbed: boolean;
  theme: ThemeMode;
  canUndo: boolean;
  canRedo: boolean;
  isCropping: boolean;
  hasCustomCrop: boolean;
  canvasPresetId: CanvasPresetId;
  exportLabel: string;
  onReplaceClick: () => void;
  onToggleCrop: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
  onLoadExample: () => void;
  onOpenCanvasTab: () => void;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
}

export function TopUtilityBar({
  isEmbed,
  theme,
  canUndo,
  canRedo,
  isCropping,
  hasCustomCrop,
  canvasPresetId,
  exportLabel,
  onReplaceClick,
  onToggleCrop,
  onUndo,
  onRedo,
  onReset,
  onLoadExample,
  onOpenCanvasTab,
  onToggleTheme,
  onOpenShortcuts,
}: TopUtilityBarProps) {
  const activeCanvas = resolveCanvasPreset(canvasPresetId);

  return (
    <header
      className="flex min-h-[48px] shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-1.5 sm:px-4"
      style={{
        backgroundColor: 'var(--bg-panel)',
        borderBottom: '1px solid var(--border-hairline)',
      }}
    >
      {/* Left: Brand Signature (standalone) + Trust Pill */}
      <div className="flex items-center gap-2.5">
        {!isEmbed && (
          <div className="flex items-center gap-2">
            <div
              className="flex h-7 w-7 items-center justify-center rounded-lg"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="3.5" stroke="currentColor" strokeWidth="1.8" />
                <circle cx="7.2" cy="8.2" r="1" fill="#ED6A5F" />
                <circle cx="10.2" cy="8.2" r="1" fill="#F6BE50" />
                <circle cx="13.2" cy="8.2" r="1" fill="#61C555" />
              </svg>
            </div>
            <h1 className="text-sm font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Screenshot Studio
            </h1>
            <a
              href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screenshot_beautifier"
              target="_blank"
              rel="noopener noreferrer"
              className="studio-focus hidden items-center gap-1 text-xs transition hover:underline sm:inline-flex"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>by DistriDash</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          </div>
        )}

        <span
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
          title="All rendering happens locally in HTML5 Canvas. Screenshots never leave your device."
        >
          <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--semantic-success)' }} />
          <span>Local · Zero Upload</span>
        </span>
      </div>

      {/* Center: Document Utilities */}
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={onReplaceClick}
          className="studio-focus inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
          title="Upload a screenshot image (or paste anywhere with Ctrl+V / Cmd+V)"
        >
          <ImagePlus className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
          <span>Replace</span>
        </button>

        <button
          type="button"
          onClick={onLoadExample}
          className="studio-focus inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
          title="Load annotated example setup"
        >
          <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent-primary)' }} />
          <span className="hidden sm:inline">Try Example</span>
        </button>

        <button
          type="button"
          onClick={onToggleCrop}
          aria-pressed={isCropping}
          className="studio-focus relative inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition"
          style={{
            backgroundColor: isCropping ? 'var(--accent-primary)' : 'var(--bg-control)',
            border: `1px solid ${isCropping ? 'var(--accent-primary)' : 'var(--border-hairline)'}`,
            color: isCropping ? 'var(--accent-foreground)' : 'var(--text-primary)',
          }}
          title="Non-destructive crop"
        >
          <Crop className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Crop</span>
          {hasCustomCrop && !isCropping && (
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            />
          )}
        </button>

        <div
          className="mx-1 hidden h-4 w-px sm:block"
          style={{ backgroundColor: 'var(--border-hairline)' }}
        />

        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (Cmd/Ctrl+Z)"
          className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-md transition disabled:cursor-not-allowed disabled:opacity-35"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (Cmd/Ctrl+Shift+Z)"
          className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-md transition disabled:cursor-not-allowed disabled:opacity-35"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onReset}
          aria-label="Reset studio settings"
          title="Reset style and annotations to defaults"
          className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-md transition"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Right: Canvas Preset Shortcut + Theme + Shortcuts Help */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenCanvasTab}
          className="studio-focus hidden h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium md:inline-flex"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
          title="Change output canvas ratio and export size"
        >
          <span style={{ color: 'var(--text-primary)' }}>{activeCanvas.shortLabel}</span>
          <span className="font-mono text-[11px]">{exportLabel}</span>
          <ChevronDown className="h-3 w-3 opacity-70" />
        </button>

        {!isEmbed && (
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light chrome' : 'Switch to dark studio'}
            title={theme === 'dark' ? 'Switch to light chrome' : 'Switch to dark studio'}
            className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-md transition"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        )}

        <button
          type="button"
          onClick={onOpenShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-md transition"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
