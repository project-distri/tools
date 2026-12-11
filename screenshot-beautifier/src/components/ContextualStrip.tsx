/**
 * @module ContextualStrip
 * Contextual secondary toolbar shown exclusively in `'screenshot'` mode below `TopActionBar`.
 *
 * Role in app pipeline:
 * - Surfaces screenshot-specific framing, privacy, capture, and reset workflows without
 *   cluttering the persistent top action bar or right-hand inspector tabs.
 * - Alternates between two mutually exclusive tool rows depending on `isCropping`:
 *   1. Crop HUD controls (`Reset Crop` / `Done Cropping`) while `AnnotationOverlay` renders
 *      the rule-of-thirds non-destructive crop handles.
 *   2. Standard screenshot utilities (`Crop`, `Auto-Balance`, local OCR `Auto-Redact Secrets`
 *      and `Copy Text`, `Capture Screen`, `Safe Zones`, `Replace`, and full document `Reset`).
 *
 * Critical Invariants & Gotchas:
 * - `onRunAutoRedactOcr` and `onCopyTextOcr` share the `isOcrRunning` lock flag because the
 *   local Tesseract worker runs one scan at a time and updates `ocrStatusText` ephemerally.
 * - `Capture Screen` is hidden when `displayCaptureSupported` is false (e.g., restricted
 *   cross-origin embeds or browsers without `navigator.mediaDevices.getDisplayMedia`).
 */
import {
  Camera,
  Check,
  Crop,
  FileText,
  ImagePlus,
  LayoutTemplate,
  RotateCcw,
  ScanEye,
  Sparkles,
} from 'lucide-react';

/** Props for {@link ContextualStrip}. */
interface ContextualStripProps {
  /** Whether non-destructive crop mode (`doc.ui.isCropping`) is currently active on the stage. */
  isCropping: boolean;
  /** Whether `activeSubject.autoBalance` border normalization is currently enabled. */
  autoBalance: boolean;
  /** Whether `doc.canvas.showSafeZones` platform guide overlays are visible. */
  showSafeZones: boolean;
  /** Disables OCR triggers while local Tesseract recognition is executing. */
  isOcrRunning: boolean;
  /** Ephemeral status readout (e.g. `"Redacted 2 secret(s)"`) auto-cleared by `App.tsx`. */
  ocrStatusText: string | null;
  /** True when `navigator.mediaDevices.getDisplayMedia` is available in the current context. */
  displayCaptureSupported: boolean;
  /** Toggles `ui.isCropping` on/off. */
  onToggleCrop: () => void;
  /** Resets active subject's normalized crop rectangle back to `{ x: 0, y: 0, w: 1, h: 1 }`. */
  onResetCrop: () => void;
  /** Computes uneven-border insets via `analyzeImageSource` or clears them back to zero. */
  onToggleAutoBalance: () => void;
  /** Runs local OCR + secret regex scanning and inserts frosted redaction boxes. */
  onRunAutoRedactOcr: () => void;
  /** Runs local OCR and copies recognized plain text to the system clipboard. */
  onCopyTextOcr: () => void;
  /** Prompts `getDisplayMedia` to grab a single video frame onto the stage. */
  onCaptureScreen: () => void;
  /** Toggles `doc.canvas.showSafeZones`. */
  onToggleSafeZones: () => void;
  /** Opens the hidden main image `<input type="file">` picker in `App.tsx`. */
  onReplaceClick: () => void;
  /** Clears custom wallpaper and resets `useStudioStore` back to initial defaults. */
  onClearAll: () => void;
}

/**
 * Screenshot-mode contextual action bar mounted beneath `TopActionBar`.
 */
export function ContextualStrip({
  isCropping,
  autoBalance,
  showSafeZones,
  isOcrRunning,
  ocrStatusText,
  displayCaptureSupported,
  onToggleCrop,
  onResetCrop,
  onToggleAutoBalance,
  onRunAutoRedactOcr,
  onCopyTextOcr,
  onCaptureScreen,
  onToggleSafeZones,
  onReplaceClick,
  onClearAll,
}: ContextualStripProps) {
  return (
    <div
      className="flex min-h-[38px] shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-1"
      style={{
        backgroundColor: 'var(--surface-panel)',
        borderBottom: '1px solid var(--border-hairline)',
      }}
    >
      {/* Left utility cluster: swaps to dedicated Crop controls while `isCropping` is active */}
      <div className="flex flex-wrap items-center gap-1.5">
        {isCropping ? (
          <>
            <span className="px-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Drag crop handles ·
            </span>
            <button
              type="button"
              onClick={onResetCrop}
              className="studio-focus h-7 rounded px-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              Reset Crop
            </button>
            <button
              type="button"
              onClick={onToggleCrop}
              className="studio-focus inline-flex h-7 items-center gap-1 rounded px-2.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-foreground)' }}
            >
              <Check className="h-3.5 w-3.5" />
              <span>Done Cropping</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={onToggleCrop}
              className="studio-focus inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium transition hover:opacity-90"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
              title="Non-destructive crop (or double-click frame / press Enter)"
            >
              <Crop className="h-3 w-3" />
              <span>Crop</span>
            </button>

            <button
              type="button"
              onClick={onToggleAutoBalance}
              aria-pressed={autoBalance}
              className="studio-focus inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium transition"
              style={{
                backgroundColor: autoBalance ? 'var(--accent-primary)' : 'var(--surface-raised)',
                border: `1px solid ${autoBalance ? 'var(--accent-primary)' : 'var(--border-hairline)'}`,
                color: autoBalance ? 'var(--accent-foreground)' : 'var(--text-primary)',
              }}
              title="Auto-Balance uneven margins using corner/scanline border detection"
            >
              <Sparkles className="h-3 w-3" />
              <span>Auto-Balance</span>
            </button>

            <button
              type="button"
              disabled={isOcrRunning}
              onClick={onRunAutoRedactOcr}
              className="studio-focus inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium transition disabled:opacity-50"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
              title="Lazy-load local Tesseract OCR + regex scanner to redact API keys, emails & cards"
            >
              <ScanEye className="h-3 w-3" style={{ color: 'var(--status-danger)' }} />
              <span>{isOcrRunning ? 'Scanning…' : 'Auto-Redact Secrets'}</span>
            </button>

            <button
              type="button"
              disabled={isOcrRunning}
              onClick={onCopyTextOcr}
              className="studio-focus hidden h-7 items-center gap-1 rounded px-2 text-xs font-medium sm:inline-flex"
              style={{
                backgroundColor: 'var(--surface-raised)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
              title="Extract all visible text cleanly on-device via OCR"
            >
              <FileText className="h-3 w-3" />
              <span>Copy Text</span>
            </button>

            {/* Capability-gated live screen/window/tab capture button */}
            {displayCaptureSupported && (
              <button
                type="button"
                onClick={onCaptureScreen}
                className="studio-focus hidden h-7 items-center gap-1 rounded px-2 text-xs font-medium md:inline-flex"
                style={{
                  backgroundColor: 'var(--surface-raised)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
                title="Capture live Screen / Window / Browser Tab (Zero Server)"
              >
                <Camera className="h-3 w-3" style={{ color: 'var(--accent-primary)' }} />
                <span>Capture Screen</span>
              </button>
            )}
          </>
        )}
      </div>

      {/* Right utility cluster: ephemeral OCR status, Safe Zone toggle, image replacement, reset */}
      <div className="flex items-center gap-1.5">
        {ocrStatusText && (
          <span
            className="font-mono rounded px-2 py-0.5 text-[11px]"
            style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--status-success)' }}
          >
            {ocrStatusText}
          </span>
        )}

        <button
          type="button"
          onClick={onToggleSafeZones}
          aria-pressed={showSafeZones}
          className="studio-focus inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium"
          style={{
            backgroundColor: showSafeZones ? 'var(--accent-primary)' : 'var(--surface-raised)',
            border: `1px solid ${showSafeZones ? 'var(--accent-primary)' : 'var(--border-hairline)'}`,
            color: showSafeZones ? 'var(--accent-foreground)' : 'var(--text-secondary)',
          }}
          title="Toggle platform crop & UI danger zone overlays"
        >
          <LayoutTemplate className="h-3 w-3" />
          <span className="hidden sm:inline">Safe Zones</span>
        </button>

        <button
          type="button"
          onClick={onReplaceClick}
          className="studio-focus inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          <ImagePlus className="h-3 w-3" />
          <span>Replace</span>
        </button>

        <button
          type="button"
          onClick={onClearAll}
          title="Reset studio layers & framing"
          aria-label="Reset studio"
          className="studio-focus inline-flex h-7 w-7 items-center justify-center rounded"
          style={{
            backgroundColor: 'var(--surface-raised)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
