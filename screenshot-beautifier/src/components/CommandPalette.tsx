/**
 * @module CommandPalette
 * Keyboard-driven `⌘K / Ctrl+K` quick launcher for modes, tools, presets, frames, and exports.
 *
 * Role in app pipeline:
 * - Aggregates static Studio actions (`Copy`, `Download`, `Auto-Balance`, `Auto-Vibe`,
 *   `Auto-Redact`, mode switches, annotation tools, frames) together with every entry from
 *   `PLATFORM_PRESETS` and `ALL_STYLE_PRESETS` into a single searchable command index.
 * - Toggled by `Cmd/Ctrl+K` in `App.tsx` or the Command button in `TopActionBar`, and closed
 *   on backdrop click, item selection, or global `Escape`.
 *
 * Critical Invariants & Gotchas:
 * - Resets `query` and `activeIdx` whenever `open` transitions to `true` so reopening never
 *   leaves stale filter text or an out-of-bounds highlighted index.
 * - Caps visible results (`14` unfiltered, `18` filtered) to keep DOM height compact and fast.
 * - Arrow navigation (`ArrowDown` / `ArrowUp`) stays local inside the search `<input>`'s
 *   `onKeyDown` handler, while `App.tsx`'s global `onKeyDown` skips arrow nudges whenever an
 *   `<input>` is focused (`isEditableOrSelectionActive`).
 */
import { useEffect, useMemo, useState } from 'react';
import { Command, Search } from 'lucide-react';
import { PLATFORM_PRESETS } from '../state/presets/platforms';
import { LOOK_RECIPES } from '../state/presets/looks';
import { ALL_STYLE_PRESETS } from '../state/presets/styles';
import type { AnnotationToolId, AppMode, FrameStyle } from '../types/studio';

/** Single executable command entry indexed inside {@link CommandPalette}. */
export interface CommandPaletteAction {
  /** Unique React key & command identifier. */
  id: string;
  /** Human-readable action name matched against search queries. */
  label: string;
  /** Category pill label (`Export`, `Modes`, `Annotate`, `Platform Presets`, `Backdrops`, etc.). */
  group: string;
  /** Optional shortcut hint badge rendered right-aligned. */
  shortcut?: string;
  /** Side effect invoked on click or Enter key press. */
  run: () => void;
}

/** Props for {@link CommandPalette}. */
interface CommandPaletteProps {
  /** Controls dialog mount state (`doc.ui.commandPaletteOpen`). */
  open: boolean;
  /** Closes the palette without running an action. */
  onClose: () => void;
  /** Switches active Studio workspace mode. */
  onSwitchMode: (mode: AppMode) => void;
  /** Arms an annotation tool on `AnnotationOverlay`. */
  onSelectTool: (tool: AnnotationToolId) => void;
  /** Applies a curated backdrop preset ID (`ALL_STYLE_PRESETS`). */
  onApplyStylePreset: (presetId: string) => void;
  /** Applies a full-composition curated Look Recipe ID (`LOOK_RECIPES`). */
  onApplyLookRecipe: (recipeId: string) => void;
  /** Applies a canvas platform dimension preset (`PLATFORM_PRESETS`). */
  onApplyPlatformPreset: (presetId: string) => void;
  /** Changes active subject's window/device frame style. */
  onSetFrameStyle: (style: FrameStyle) => void;
  /** Toggles uneven-margin auto-balancing on active subject. */
  onRunAutoBalance: () => void;
  /** Extracts dominant swatches from the subject and applies matching mesh + autotint. */
  onRunAutoVibe: () => void;
  /** Triggers local Tesseract OCR secret scanning and redaction. */
  onRunAutoRedact: () => void;
  /** Randomizes backdrop preset (excluding the currently active preset). */
  onShuffle: () => void;
  /** Opens Candy Jar live style gallery modal (`G`). */
  onOpenCandyJar?: () => void;
  /** Exports portable `.studio.json` launch project. */
  onExportProject?: () => void;
  /** Renders and copies PNG to clipboard. */
  onCopy: () => void;
  /** Renders and downloads active export format. */
  onDownload: () => void;
}

/**
 * Searchable modal command palette for rapid keyboard navigation across Studio features.
 */
export function CommandPalette({
  open,
  onClose,
  onSwitchMode,
  onSelectTool,
  onApplyStylePreset,
  onApplyLookRecipe,
  onApplyPlatformPreset,
  onSetFrameStyle,
  onRunAutoBalance,
  onRunAutoVibe,
  onRunAutoRedact,
  onShuffle,
  onOpenCandyJar,
  onExportProject,
  onCopy,
  onDownload,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  // Clear previous search query and highlight top item every time palette opens.
  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open]);

  // Build unified flat list of core commands + dynamically enumerated platform/style presets.
  const actions = useMemo<CommandPaletteAction[]>(() => {
    const list: CommandPaletteAction[] = [
      { id: 'act-copy', label: 'Copy Beautified PNG to Clipboard', group: 'Export', shortcut: '⌘C', run: onCopy },
      { id: 'act-dl', label: 'Download Active Export', group: 'Export', shortcut: '⌘S', run: onDownload },
      { id: 'act-balance', label: 'Run Auto-Balance Margins', group: 'Smart Actions', run: onRunAutoBalance },
      { id: 'act-vibe', label: 'Run Auto-Vibe (Match Shot Colors)', group: 'Smart Actions', run: onRunAutoVibe },
      { id: 'act-ocr', label: 'Auto-Redact Secrets via Local OCR', group: 'Privacy', run: onRunAutoRedact },
      { id: 'act-shuffle', label: 'Shuffle Full Style Look', group: 'Style', shortcut: 'S', run: onShuffle },
      ...(onOpenCandyJar ? [{ id: 'act-candyjar', label: 'Open Live Style Gallery (Candy Jar)', group: 'Style', shortcut: 'G', run: onOpenCandyJar }] : []),
      ...(onExportProject ? [{ id: 'act-proj', label: 'Save Launch Project (.studio.json)', group: 'Project', run: onExportProject }] : []),
      { id: 'mode-ss', label: 'Switch Mode: Screenshot Studio', group: 'Modes', run: () => onSwitchMode('screenshot') },
      { id: 'mode-post', label: 'Switch Mode: Social Post & 5★ Testimonial Card', group: 'Modes', run: () => onSwitchMode('post') },
      { id: 'mode-appstore', label: 'Switch Mode: App Store & Play Slide Set', group: 'Modes', run: () => onSwitchMode('appstore') },
      { id: 'mode-code', label: 'Switch Mode: Code-to-Image (Shiki)', group: 'Modes', run: () => onSwitchMode('code') },
      { id: 'mode-multi', label: 'Switch Mode: Multi-Screen Layouts', group: 'Modes', run: () => onSwitchMode('multi') },
      { id: 'mode-motion', label: 'Switch Mode: Motion & Screen Video', group: 'Modes', run: () => onSwitchMode('motion') },
      { id: 'mode-batch', label: 'Switch Mode: Batch Queue ZIP', group: 'Modes', run: () => onSwitchMode('batch') },
      { id: 'tool-arrow', label: 'Tool: Curved Arrow', group: 'Annotate', shortcut: 'A', run: () => onSelectTool('arrow') },
      { id: 'tool-highlighter', label: 'Tool: Marker Highlighter', group: 'Annotate', shortcut: 'M', run: () => onSelectTool('highlighter') },
      { id: 'tool-pen', label: 'Tool: Freehand Pen', group: 'Annotate', shortcut: 'D', run: () => onSelectTool('pen') },
      { id: 'tool-callout', label: 'Tool: Speech Bubble Callout', group: 'Annotate', shortcut: 'B', run: () => onSelectTool('callout') },
      { id: 'tool-spotlight', label: 'Tool: Spotlight Dimmer', group: 'Annotate', shortcut: 'H', run: () => onSelectTool('spotlight') },
      { id: 'tool-redact', label: 'Tool: Irreversible Redact', group: 'Annotate', shortcut: 'P', run: () => onSelectTool('redact') },
      { id: 'tool-text', label: 'Tool: Text Label', group: 'Annotate', shortcut: 'T', run: () => onSelectTool('text') },
      { id: 'tool-loupe', label: 'Tool: Zoom Loupe', group: 'Annotate', shortcut: 'Z', run: () => onSelectTool('loupe') },
      { id: 'frame-mac-auto', label: 'Frame: macOS Auto-Tint', group: 'Frames', run: () => onSetFrameStyle('macos-autotint') },
      { id: 'frame-design', label: 'Frame: Design Canvas Artboard', group: 'Frames', run: () => onSetFrameStyle('design-canvas') },
      { id: 'frame-arc-dark', label: 'Frame: Arc Browser Dark', group: 'Frames', run: () => onSetFrameStyle('arc-dark') },
      { id: 'frame-win', label: 'Frame: Windows 11 Fluent', group: 'Frames', run: () => onSetFrameStyle('windows11-dark') },
      { id: 'frame-iphone', label: 'Frame: iPhone 17 Pro', group: 'Frames', run: () => onSetFrameStyle('device-iphone-17-pro') },
      { id: 'frame-macbook', label: 'Frame: MacBook Pro 14"', group: 'Frames', run: () => onSetFrameStyle('device-macbook-pro-14') },
      { id: 'frame-studio', label: 'Frame: Apple Studio Display', group: 'Frames', run: () => onSetFrameStyle('device-studio-display') },
      { id: 'frame-watch', label: 'Frame: Apple Watch Ultra', group: 'Frames', run: () => onSetFrameStyle('device-watch-ultra') },
    ];

    for (const look of LOOK_RECIPES) {
      list.push({
        id: `look-${look.id}`,
        label: `Look Recipe: ${look.name} (${look.subtitle})`,
        group: 'Look Recipes',
        run: () => onApplyLookRecipe(look.id),
      });
    }

    for (const p of PLATFORM_PRESETS) {
      list.push({
        id: `plat-${p.id}`,
        label: `Canvas: ${p.label} (${p.width > 0 ? `${p.width}×${p.height}` : 'Native'})`,
        group: 'Platform Presets',
        run: () => onApplyPlatformPreset(p.id),
      });
    }

    for (const s of ALL_STYLE_PRESETS) {
      list.push({
        id: `style-${s.id}`,
        label: `Backdrop: ${s.name}`,
        group: 'Backdrops',
        run: () => onApplyStylePreset(s.id),
      });
    }

    return list;
  }, [
    onApplyLookRecipe,
    onApplyPlatformPreset,
    onApplyStylePreset,
    onCopy,
    onDownload,
    onRunAutoBalance,
    onRunAutoRedact,
    onRunAutoVibe,
    onSelectTool,
    onSetFrameStyle,
    onShuffle,
    onOpenCandyJar,
    onExportProject,
    onSwitchMode,
  ]);

  // Case-insensitive substring filter across both label and group tag, capped for fast list rendering.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 14);
    return actions
      .filter((a) => a.label.toLowerCase().includes(q) || a.group.toLowerCase().includes(q))
      .slice(0, 18);
  }, [actions, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-20"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
    >
      {/* Prevent clicks inside the palette card from bubbling to the backdrop `onClose` handler. */}
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl shadow-2xl"
        style={{
          backgroundColor: 'var(--surface-popover)',
          border: '1px solid var(--border-strong)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search input header with Arrow/Enter keyboard navigation */}
        <div
          className="flex items-center gap-2.5 px-3.5 py-2.5"
          style={{ borderBottom: '1px solid var(--border-hairline)' }}
        >
          <Search className="h-4 w-4" style={{ color: 'var(--text-secondary)' }} />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const picked = filtered[activeIdx];
                if (picked) {
                  picked.run();
                  onClose();
                }
              }
            }}
            placeholder="Search presets, modes, frames, OCR, export…"
            className="w-full bg-transparent text-xs outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <span
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
            style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--text-muted)' }}
          >
            <Command className="h-3 w-3" />K
          </span>
        </div>

        {/* Filtered action list */}
        <div className="studio-scroll max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No matching commands
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.run();
                  onClose();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition"
                style={{
                  backgroundColor: idx === activeIdx ? 'var(--surface-raised)' : 'transparent',
                  color: 'var(--text-primary)',
                }}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px]"
                    style={{
                      backgroundColor: 'var(--surface-panel)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {item.group}
                  </span>
                  <span>{item.label}</span>
                </div>
                {item.shortcut && (
                  <kbd
                    className="font-mono rounded px-1.5 py-0.5 text-[10px]"
                    style={{
                      backgroundColor: 'var(--surface-panel)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {item.shortcut}
                  </kbd>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
