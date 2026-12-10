import { X } from 'lucide-react';
import { KEYBOARD_SHORTCUTS } from '../lib/shortcuts';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
    >
      <div
        className="w-full max-w-md rounded-xl p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-strong)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">Keyboard Shortcuts</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Built for fast pre-launch polish
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="studio-focus inline-flex h-7 w-7 items-center justify-center rounded-md"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          {KEYBOARD_SHORTCUTS.map((item) => (
            <div
              key={item.keys}
              className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-xs"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <span style={{ color: 'var(--text-secondary)' }}>{item.description}</span>
              <kbd
                className="font-mono shrink-0 rounded px-1.5 py-0.5 text-[11px]"
                style={{
                  backgroundColor: 'var(--bg-panel)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
