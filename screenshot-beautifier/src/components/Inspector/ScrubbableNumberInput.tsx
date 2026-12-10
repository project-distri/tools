import { useEffect, useRef, useState } from 'react';
import { useStudioStore } from '../../state/store';

interface ScrubbableNumberInputProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  defaultValue: number;
  extraRight?: React.ReactNode;
  onChange: (value: number) => void;
}

/**
 * Combines 4 precision interactions (Section 3.3):
 * 1. Drag thumb slider
 * 2. Horizontal scrub directly on label (ew-resize; Shift = 10x, Alt = 0.1x)
 * 3. Click monospace pill to type exact value
 * 4. Double-click label or thumb to reset to default
 */
export function ScrubbableNumberInput({
  label,
  value,
  min,
  max,
  step = 1,
  unit = 'px',
  defaultValue,
  extraRight,
  onChange,
}: ScrubbableNumberInputProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const scrubRef = useRef<{ startX: number; startVal: number } | null>(null);

  useEffect(() => {
    if (!editing) {
      setDraft(String(Number(value.toFixed(2))));
    }
  }, [value, editing]);

  const clampAndSnap = (raw: number) => {
    const clamped = Math.max(min, Math.min(max, raw));
    const precision = step < 1 ? 10 : 1;
    return Math.round(clamped * precision) / precision;
  };

  const commitTyped = () => {
    const parsed = Number(draft);
    if (!Number.isNaN(parsed)) {
      onChange(clampAndSnap(parsed));
    }
    setEditing(false);
  };

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      if (!scrubRef.current) return;
      const dx = e.clientX - scrubRef.current.startX;
      const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      const delta = (dx / 2.5) * step * mult;
      onChange(clampAndSnap(scrubRef.current.startVal + delta));
    };
    const handleUp = () => {
      if (!scrubRef.current) return;
      scrubRef.current = null;
      useStudioStore.temporal.getState().resume();
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [min, max, step, onChange]);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              useStudioStore.temporal.getState().pause();
              scrubRef.current = { startX: e.clientX, startVal: value };
            }}
            onDoubleClick={() => onChange(defaultValue)}
            title="Drag horizontally to scrub (Shift 10×, Alt 0.1×) · Double-click to reset"
            className="select-none text-xs font-medium"
            style={{ color: 'var(--text-primary)', cursor: 'ew-resize' }}
          >
            {label}
          </span>
          {extraRight}
        </div>

        {editing ? (
          <input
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
            onClick={() => setEditing(true)}
            title="Click to enter exact numeric value"
            className="font-mono studio-focus min-h-[24px] rounded px-1.5 py-0.5 text-[11px] transition hover:opacity-90"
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

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onPointerDown={() => useStudioStore.temporal.getState().pause()}
        onPointerUp={() => useStudioStore.temporal.getState().resume()}
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => onChange(defaultValue)}
        className="studio-slider"
      />
    </div>
  );
}
