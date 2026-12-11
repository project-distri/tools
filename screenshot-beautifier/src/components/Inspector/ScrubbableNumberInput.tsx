/**
 * @module ScrubbableNumberInput
 * Reusable multi-modal numeric parameter control for `RightInspector`.
 *
 * Role in app pipeline:
 * - Standardizes numeric editing across Backdrop, Frame, Shadow, Layout, and 3D Tilt controls
 *   while isolating continuous drag gestures into a single atomic `zundo` Undo step.
 *
 * Critical Invariants & Gotchas:
 * - Zundo gesture coalescing: Both label scrubbing (`labelScrubRef`) and slider thumb dragging
 *   (`rangeDragRef`) allow the *first* `onChange` mutation to push a snapshot onto the undo
 *   stack, then immediately call `useStudioStore.temporal.getState().pause()`. Subsequent
 *   `pointermove` / `onChange` ticks mutate live state without spamming the 100-step undo buffer,
 *   and `window` `pointerup`/`pointercancel` (or component unmount) calls `resume()`.
 * - `onChangeRef` stabilization: Parent components frequently pass inline `onChange={(v) => ...}`
 *   closures. Storing `onChange` in a ref keeps it out of the global pointer listener `useEffect`
 *   dependency array so parent re-renders during a drag never run cleanup and prematurely resume
 *   temporal tracking mid-scrub.
 */
import { useEffect, useRef, useState } from 'react';
import { useStudioStore } from '../../state/store';

/** Props for {@link ScrubbableNumberInput}. */
interface ScrubbableNumberInputProps {
  /** Human-readable control label; doubles as horizontal scrub surface (`cursor: ew-resize`). */
  label: string;
  /** Current numeric value in display units (e.g., `px`, `%`, `°`). */
  value: number;
  /** Inclusive lower bound enforced when scrubbing or typing. */
  min: number;
  /** Inclusive upper bound enforced when scrubbing or typing. */
  max: number;
  /** Increment granularity (`1` default; decimals `< 1` snap to 1 or 2 decimal places). */
  step?: number;
  /** Unit suffix shown inside the numeric readout pill (e.g. `'px'`, `'%'`, `'°'`, `''`). */
  unit?: string;
  /** Value restored on double-clicking the label or range slider. */
  defaultValue: number;
  /** Disables all four input modalities and lowers opacity to `0.45`. */
  disabled?: boolean;
  /** Tooltip explaining why the control is disabled (e.g., hardware bezel lock). */
  disabledHint?: string;
  /** Optional inline accessory rendered next to the label (e.g., color picker swatch). */
  extraRight?: React.ReactNode;
  /** Value change callback invoked on scrub, slide, typed commit, or double-click reset. */
  onChange: (value: number) => void;
}

/**
 * Combines 4 precision interactions with guaranteed Undo gesture grouping:
 * 1. Drag thumb slider (with visual track progress + window-level pointerup cleanup)
 * 2. Horizontal scrub directly on label (ew-resize; Shift = 10x, Alt = 0.1x)
 * 3. Click monospace pill to type exact value
 * 4. Double-click label or slider to reset to default
 */
export function ScrubbableNumberInput({
  label,
  value,
  min,
  max,
  step = 1,
  unit = 'px',
  defaultValue,
  disabled = false,
  disabledHint,
  extraRight,
  onChange,
}: ScrubbableNumberInputProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const labelScrubRef = useRef<{ startX: number; startVal: number; committed: boolean } | null>(null);
  const rangeDragRef = useRef<{ active: boolean; committed: boolean }>({ active: false, committed: false });
  // Keep latest inline callback without re-registering window pointer listeners mid-drag.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const inputId = `slider-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  // Sync formatted external value into the draft string only while user is not actively typing.
  useEffect(() => {
    if (!editing) {
      setDraft(String(Number(value.toFixed(2))));
    }
  }, [value, editing]);

  // Clamp to `[min, max]` and round to 0/1/2 decimals based on `step` precision to avoid float noise.
  const clampAndSnap = (raw: number) => {
    const clamped = Math.max(min, Math.min(max, raw));
    const precision = step < 0.1 ? 100 : step < 1 ? 10 : 1;
    return Math.round(clamped * precision) / precision;
  };

  // Validate numeric string entry on blur or Enter, falling back silently if NaN.
  const commitTyped = () => {
    const parsed = Number(draft);
    if (!Number.isNaN(parsed)) {
      onChangeRef.current(clampAndSnap(parsed));
    }
    setEditing(false);
  };

  // Global window pointer cleanup: prevents zundo pause leaks when pointer releases off-track,
  // and keeps onChange out of deps so continuous drags aren't resumed mid-scrub by parent re-renders.
  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      if (!labelScrubRef.current || disabled) return;
      const dx = e.clientX - labelScrubRef.current.startX;
      // Ignore sub-pixel jitter on simple clicks so double-click reset doesn't record a spurious move.
      if (Math.abs(dx) < 1) return;
      const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      // Map every 2.5 CSS pixels of horizontal pointer travel to 1 step unit.
      const delta = (dx / 2.5) * step * mult;
      const next = clampAndSnap(labelScrubRef.current.startVal + delta);
      if (!labelScrubRef.current.committed) {
        onChangeRef.current(next);
        labelScrubRef.current.committed = true;
        useStudioStore.temporal.getState().pause();
      } else {
        onChangeRef.current(next);
      }
    };

    const handleEnd = () => {
      let needsResume = false;
      if (labelScrubRef.current) {
        labelScrubRef.current = null;
        needsResume = true;
      }
      if (rangeDragRef.current.active) {
        rangeDragRef.current = { active: false, committed: false };
        needsResume = true;
      }
      if (needsResume) {
        useStudioStore.temporal.getState().resume();
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleEnd);
    window.addEventListener('pointercancel', handleEnd);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleEnd);
      window.removeEventListener('pointercancel', handleEnd);
      // Guarantee temporal tracking resumes if component unmounts (e.g., inspector tab switch) mid-drag.
      if (labelScrubRef.current || rangeDragRef.current.active) {
        labelScrubRef.current = null;
        rangeDragRef.current = { active: false, committed: false };
        useStudioStore.temporal.getState().resume();
      }
    };
  }, [min, max, step, disabled]);

  // Filled-track percentage for the inline CSS gradient on the range input.
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(0.0001, max - min)) * 100));

  return (
    <div className="space-y-1" style={{ opacity: disabled ? 0.45 : 1 }}>
      {/* Top row: scrubbable label + optional right accessory + inline-editable numeric pill */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            onPointerDown={(e) => {
              if (e.button !== 0 || disabled) return;
              e.preventDefault();
              labelScrubRef.current = { startX: e.clientX, startVal: value, committed: false };
            }}
            onDoubleClick={() => {
              if (!disabled) onChange(defaultValue);
            }}
            title={
              disabled && disabledHint
                ? disabledHint
                : 'Drag horizontally to scrub (Shift 10×, Alt 0.1×) · Double-click to reset'
            }
            className="select-none text-xs font-medium"
            style={{
              color: 'var(--text-primary)',
              cursor: disabled ? 'not-allowed' : 'ew-resize',
            }}
          >
            {label}
          </span>
          {extraRight}
        </div>

        {editing && !disabled ? (
          <input
            id={`${inputId}-num`}
            name={`${inputId}-num`}
            type="number"
            value={draft}
            min={min}
            max={max}
            step={step}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitTyped}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitTyped();
              if (e.key === 'Escape') {
                setDraft(String(value));
                setEditing(false);
              }
            }}
            className="font-mono studio-focus h-6 w-16 rounded px-1.5 text-right text-[11px]"
            style={{
              backgroundColor: 'var(--surface-raised)',
              border: '1px solid var(--accent-primary)',
              color: 'var(--text-primary)',
            }}
          />
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setEditing(true)}
            title={disabled && disabledHint ? disabledHint : 'Click to enter exact numeric value'}
            className="font-mono studio-focus min-h-[24px] rounded px-1.5 py-0.5 text-[11px] transition hover:opacity-90 disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--surface-raised)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            {Number(value.toFixed(2))}
            {unit}
          </button>
        )}
      </div>

      {/* Range slider track with active accent fill and single-undo-step drag grouping */}
      <input
        id={inputId}
        name={inputId}
        type="range"
        disabled={disabled}
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onPointerDown={() => {
          if (!disabled) {
            rangeDragRef.current = { active: true, committed: false };
          }
        }}
        onChange={(e) => {
          const next = Number(e.target.value);
          if (rangeDragRef.current.active && !rangeDragRef.current.committed) {
            onChange(next);
            rangeDragRef.current.committed = true;
            useStudioStore.temporal.getState().pause();
          } else {
            onChange(next);
          }
        }}
        onDoubleClick={() => {
          if (!disabled) onChange(defaultValue);
        }}
        className="studio-slider disabled:cursor-not-allowed"
        style={{
          background: `linear-gradient(to right, var(--accent-primary) ${pct}%, var(--border-strong) ${pct}%)`,
        }}
      />
    </div>
  );
}
