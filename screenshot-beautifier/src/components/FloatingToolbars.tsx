import { ArrowRight, Check, EyeOff, MousePointer, MoveUpRight, Upload, X } from 'lucide-react';
import type { ExportFormat, ExportScale, ToolMode } from '../types/studio';

interface FloatingModePillProps {
  toolMode: ToolMode;
  isCropping: boolean;
  onChangeMode: (mode: ToolMode) => void;
  onApplyCrop: () => void;
  onResetCrop: () => void;
  onCancelCrop: () => void;
}

export function FloatingModePill({
  toolMode,
  isCropping,
  onChangeMode,
  onApplyCrop,
  onResetCrop,
  onCancelCrop,
}: FloatingModePillProps) {
  if (isCropping) {
    return (
      <div
        className="flex items-center gap-2 rounded-xl px-2.5 py-1.5 shadow-lg"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-strong)',
        }}
      >
        <span className="px-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          Drag edges to crop
        </span>
        <button
          type="button"
          onClick={onResetCrop}
          className="studio-focus rounded-md px-2 py-1 text-xs font-medium transition hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          Full Shot
        </button>
        <button
          type="button"
          onClick={onCancelCrop}
          className="studio-focus rounded-md px-2 py-1 text-xs font-medium transition hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onApplyCrop}
          className="studio-focus inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--accent-primary)',
            color: 'var(--accent-foreground)',
          }}
        >
          <Check className="h-3.5 w-3.5" />
          <span>Apply Crop</span>
        </button>
      </div>
    );
  }

  const tools: Array<{ id: ToolMode; label: string; keycap: string; Icon: typeof MousePointer }> = [
    { id: 'select', label: 'Select', keycap: 'V', Icon: MousePointer },
    { id: 'arrow', label: 'Arrow', keycap: 'A', Icon: MoveUpRight },
    { id: 'blur', label: 'Blur', keycap: 'B', Icon: EyeOff },
  ];

  return (
    <div
      className="inline-flex items-center gap-1 rounded-xl p-1 shadow-lg"
      style={{
        backgroundColor: 'var(--bg-popover)',
        border: '1px solid var(--border-strong)',
      }}
      role="toolbar"
      aria-label="Canvas annotation tools"
    >
      {tools.map(({ id, label, keycap, Icon }) => {
        const active = toolMode === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChangeMode(id)}
            aria-pressed={active}
            className="studio-focus inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition"
            style={{
              backgroundColor: active ? 'var(--bg-control)' : 'transparent',
              border: active ? '1px solid var(--border-strong)' : '1px solid transparent',
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            <Icon
              className="h-3.5 w-3.5"
              style={{ color: active ? 'var(--accent-primary)' : 'currentColor' }}
            />
            <span>{label}</span>
            <kbd
              className="font-mono hidden rounded px-1 text-[10px] sm:inline"
              style={{
                backgroundColor: 'var(--bg-panel)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-muted)',
              }}
            >
              {keycap}
            </kbd>
          </button>
        );
      })}
    </div>
  );
}

interface SampleHintPillProps {
  onUploadClick: () => void;
}

export function SampleHintPill({ onUploadClick }: SampleHintPillProps) {
  return (
    <div
      className="inline-flex flex-wrap items-center gap-2 rounded-full px-3 py-1.5 text-xs shadow-lg"
      style={{
        backgroundColor: 'var(--bg-popover)',
        border: '1px solid var(--border-strong)',
        color: 'var(--text-secondary)',
      }}
    >
      <span>
        Sample preview · Press{' '}
        <kbd
          className="font-mono rounded px-1 py-0.5 text-[10px]"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          ⌘V
        </kbd>{' '}
        / Ctrl+V or drop an image to replace
      </span>
      <button
        type="button"
        onClick={onUploadClick}
        className="studio-focus inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition hover:opacity-90"
        style={{
          backgroundColor: 'var(--accent-primary)',
          color: 'var(--accent-foreground)',
        }}
      >
        <Upload className="h-3 w-3" />
        <span>Upload</span>
      </button>
    </div>
  );
}

interface PeakEndToastProps {
  visible: boolean;
  headline: string;
  scale: ExportScale;
  format: ExportFormat;
  onDismiss: () => void;
}

export function PeakEndToast({ visible, headline, onDismiss }: PeakEndToastProps) {
  if (!visible) return null;

  return (
    <div
      className="w-[300px] max-w-[calc(100vw-2rem)] rounded-xl p-3 shadow-2xl"
      style={{
        backgroundColor: 'var(--bg-popover)',
        border: '1px solid var(--border-strong)',
        color: 'var(--text-primary)',
      }}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--semantic-success)' }}>
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span>{headline}</span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="studio-focus inline-flex h-5 w-5 items-center justify-center rounded transition hover:opacity-80"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div
        className="my-2 h-px w-full"
        style={{ backgroundColor: 'var(--border-hairline)' }}
      />

      <a
        href="https://distridash.com/?utm_source=tools&utm_medium=free_tool&utm_campaign=screenshot_beautifier&ref=studio-toast"
        target="_blank"
        rel="noopener noreferrer"
        className="studio-focus group flex items-center justify-between gap-2 rounded-md text-[11px] leading-relaxed transition hover:underline"
        style={{ color: 'var(--text-secondary)' }}
      >
        <span>
          Posting to X or r/SaaS?{' '}
          <strong className="font-medium" style={{ color: 'var(--text-primary)' }}>
            Track signups &amp; MRR on DistriDash
          </strong>
        </span>
        <ArrowRight
          className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5"
          style={{ color: 'var(--accent-primary)' }}
        />
      </a>
    </div>
  );
}
