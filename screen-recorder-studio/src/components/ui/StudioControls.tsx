/**
 * @module components/ui/StudioControls
 *
 * Tactile Studio Inspector Primitives matching DistriDash Screenshot Beautifier:
 * - `SegmentedPill`: `ResizeObserver`-measured sliding indicator that suppresses CSS transitions
 *   on initial mount and container resizes so the pill only glides on genuine tab changes.
 * - `TactileSlider`: `CandySlider`-style rAF-coalesced pointer-capture scrubbing, arrow-key
 *   precision nudging, floating-point-safe step snapping, and click-to-type numeric entry.
 * - `TactileSwitch`: Accessible ARIA `switch` toggle pill.
 * - `InspectorCard`: Elevated card tray over `--rs-paper` with title header and optional action slot.
 *
 * Exports: `SegmentedOption`, `SegmentedPill`, `TactileSlider`, `TactileSwitch`, `InspectorCard`.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Option descriptor consumed by {@link SegmentedPill}. */
export interface SegmentedOption<T extends string> {
  /** Stable string identifier emitted to `onChange` when selected. */
  id: T;
  /** Visible tab label text. */
  label: string;
  /** Optional leading icon rendered before the label. */
  icon?: ReactNode;
}

/**
 * Animated segmented tab selector with an elevated sliding pill indicator.
 *
 * Measures the active `button.on` inside `useLayoutEffect` before browser paint and toggles
 * `.no-anim` (`transition: none`) during mount, option-list changes, and `ResizeObserver` events
 * so the indicator never animates from stale `0px` or pre-resize coordinates.
 */
export function SegmentedPill<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = "",
}: {
  /** Ordered list of selectable segments. */
  options: readonly SegmentedOption<T>[];
  /** Currently active option `id`. */
  value: T;
  /** Invoked with the selected option `id` on click. */
  onChange: (value: T) => void;
  /** Accessible label for the `tablist` container. */
  ariaLabel: string;
  /** Optional extra class names appended to `.rs-seg`. */
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const lastValueRef = useRef<T>(value);
  const [pill, setPill] = useState<{ left: number; width: number; anim: boolean } | null>(null);

  // Measure synchronously before paint so initial mount never flashes an unpositioned indicator.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const valueChanged = lastValueRef.current !== value;
    lastValueRef.current = value;

    const measure = (animate: boolean) => {
      const btn = root.querySelector<HTMLButtonElement>("button.on");
      if (btn) {
        setPill({ left: btn.offsetLeft, width: btn.offsetWidth, anim: animate });
      }
    };

    // Animate only when `value` genuinely changes; snap immediately on mount or container resize.
    measure(valueChanged);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => measure(false)) : null;
    ro?.observe(root);
    return () => ro?.disconnect();
  }, [value, options.length]);

  return (
    <div ref={rootRef} className={`rs-seg ${className}`} role="tablist" aria-label={ariaLabel}>
      {/* Guard width > 0 so a hidden/unmeasured tablist doesn't flash a 0px artifact. */}
      {pill && pill.width > 0 && (
        <span
          className={`rs-seg-pill${pill.anim ? "" : " no-anim"}`}
          aria-hidden="true"
          style={{ width: pill.width, transform: `translateX(${pill.left}px)` }}
        />
      )}
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={active ? "on" : undefined}
            onClick={() => onChange(opt.id)}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Tactile horizontal slider with rAF-coalesced pointer-capture dragging, keyboard step nudging
 * (`Shift` multiplies step by 5x), and click-to-type exact numeric readout editing.
 *
 * Passes `dragging: true` while scrubbing and flushes a final `dragging: false` emission on
 * release/blur/Enter so callers can coalesce undo-history entries cleanly across a drag gesture.
 */
export function TactileSlider({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  disabled = false,
  formatValue,
  onChange,
}: {
  /** Human-readable field label shown left of the track and used for ARIA naming. */
  label: string;
  /** Current numeric value (clamped for visual fill/knob positioning). */
  value: number;
  /** Lower bound of the slider range. */
  min: number;
  /** Upper bound of the slider range. */
  max: number;
  /** Quantization step increment (defaults to `1`). */
  step?: number;
  /** Optional resting default restored on double-clicking the label or track. */
  defaultValue?: number;
  /** Disables pointer, keyboard, and numeric input interactions cleanly. */
  disabled?: boolean;
  /** Optional formatter for the resting value readout button. */
  formatValue?: (val: number) => string;
  /** Called with the snapped value and whether a continuous pointer drag is still active. */
  onChange: (nextValue: number, dragging: boolean) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const pendingXRef = useRef<number | null>(null);
  const [activeVisual, setActiveVisual] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  // Guard against degenerate min === max ranges to avoid NaN ratios.
  const safeSpan = Math.max(1e-6, max - min);
  const ratio = Math.max(0, Math.min(1, (value - min) / safeSpan));
  const pct = ratio * 100;

  const snapValue = (raw: number) => {
    const clamped = Math.max(min, Math.min(max, raw));
    const steps = Math.round((clamped - min) / step);
    const snapped = min + steps * step;
    // Match the decimal precision of `step` to prevent IEEE-754 drift (e.g. 0.30000000000000004).
    const dec = (String(step).split(".")[1] || "").length;
    return Number(Math.max(min, Math.min(max, snapped)).toFixed(dec));
  };

  const commitClientX = (clientX: number, isDragging: boolean) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onChange(snapValue(min + t * safeSpan), isDragging);
  };
  // Keep latest callback/bounds accessible to rAF and drag-end handlers without re-binding timers.
  const commitClientXRef = useRef(commitClientX);
  commitClientXRef.current = commitClientX;

  const endDrag = (flushClientX?: number) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setActiveVisual(false);
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    // Always flush the final pointer position with dragging=false so the undo batch closes cleanly.
    const finalX = flushClientX ?? pendingXRef.current;
    pendingXRef.current = null;
    if (finalX !== null && finalX !== undefined) {
      commitClientXRef.current(finalX, false);
    }
  };

  // Cancel any queued rAF on unmount so unmounted sliders never invoke `onChange`.
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      draggingRef.current = false;
    };
  }, []);

  const readoutText = formatValue
    ? formatValue(value)
    : Number.isInteger(step)
      ? `${Math.round(value)}`
      : value.toFixed(2);

  const handleResetDefault = () => {
    if (disabled || defaultValue === undefined) return;
    onChange(snapValue(defaultValue), false);
  };

  return (
    <div className={`rs-field ${disabled ? "opacity-45 pointer-events-none" : ""}`}>
      <span
        className="rs-field-label"
        title={defaultValue !== undefined ? `${label} (double-click to reset)` : label}
        onDoubleClick={handleResetDefault}
      >
        {label}
      </span>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-disabled={disabled || undefined}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        className={`rs-slider ${activeVisual ? "active" : ""}`}
        onDoubleClick={handleResetDefault}
        onPointerDown={(e) => {
          if (disabled) return;
          e.preventDefault();
          // Capture pointer so scrubbing stays continuous if the cursor leaves the thin track.
          e.currentTarget.setPointerCapture?.(e.pointerId);
          draggingRef.current = true;
          setActiveVisual(true);
          commitClientX(e.clientX, true);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          // Recover cleanly if a mouse button was released while capture was lost or outside window.
          if (e.pointerType === "mouse" && e.buttons === 0) {
            endDrag();
            return;
          }
          // Coalesce high-frequency pointermove events to one store/compositor update per frame.
          pendingXRef.current = e.clientX;
          if (rafIdRef.current === null) {
            rafIdRef.current = requestAnimationFrame(() => {
              rafIdRef.current = null;
              const x = pendingXRef.current;
              pendingXRef.current = null;
              if (x !== null) commitClientXRef.current(x, true);
            });
          }
        }}
        onPointerUp={(e) => endDrag(e.clientX)}
        onPointerCancel={() => endDrag()}
        onLostPointerCapture={() => endDrag()}
        onKeyDown={(e) => {
          const mult = e.shiftKey ? 5 : 1;
          if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            onChange(snapValue(value + step * mult), false);
          } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            onChange(snapValue(value - step * mult), false);
          }
        }}
      >
        <div className="track" />
        <div className="fill" style={{ width: `${pct}%` }} />
        <div className="knob" style={{ left: `${pct}%` }} />
      </div>
      {editing ? (
        <input
          type="text"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            const parsed = Number.parseFloat(draft);
            if (Number.isFinite(parsed)) onChange(snapValue(parsed), false);
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const parsed = Number.parseFloat(draft);
              if (Number.isFinite(parsed)) onChange(snapValue(parsed), false);
              setEditing(false);
            } else if (e.key === "Escape") {
              setEditing(false);
            }
          }}
          aria-label={`${label} numeric input`}
          className="rs-val w-full border border-indigo-400 px-1 text-center outline-none"
        />
      ) : (
        <button
          type="button"
          disabled={disabled}
          className="rs-val"
          title={defaultValue !== undefined ? "Click to type exact value · Double-click label to reset" : "Click to type exact value"}
          onClick={() => {
            if (disabled) return;
            setDraft(String(value));
            setEditing(true);
          }}
        >
          {readoutText}
        </button>
      )}
    </div>
  );
}

/**
 * Accessible binary toggle switch (`role="switch"`) with optional title and subtitle rows.
 * Passing an empty `label` renders the compact standalone `.rs-switch` pill inline.
 */
export function TactileSwitch({
  label,
  checked,
  onChange,
  subtitle,
  disabled = false,
}: {
  /** Primary setting label; when empty, only the switch pill is rendered. */
  label: string;
  /** Controlled boolean switch state bound to `aria-checked`. */
  checked: boolean;
  /** Invoked with the toggled boolean value on click. */
  onChange: (next: boolean) => void;
  /** Optional secondary helper text below `label`. */
  subtitle?: string;
  /** Disables interaction and applies muted styling when locked. */
  disabled?: boolean;
}) {
  return (
    <div className={label ? "flex items-center justify-between gap-2" : "inline-flex items-center"}>
      {label && (
        <div className="min-w-0">
          <div className="text-[11.5px] font-medium" style={{ color: "var(--rs-ink-2)" }}>
            {label}
          </div>
          {subtitle && (
            <div className="text-[10px]" style={{ color: "var(--rs-ink-3)" }}>
              {subtitle}
            </div>
          )}
        </div>
      )}
      <button
        type="button"
        role="switch"
        aria-label={label || "Toggle"}
        aria-checked={checked}
        disabled={disabled}
        onClick={() => {
          if (!disabled) onChange(!checked);
        }}
        className="rs-switch disabled:cursor-not-allowed disabled:opacity-45"
      >
        <span className="knob" />
      </button>
    </div>
  );
}

/**
 * Elevated inspector section tray (`.rs-tray`) grouping related studio controls under a
 * bold header with optional leading icon and right-aligned action slot.
 */
export function InspectorCard({
  title,
  icon,
  action,
  children,
}: {
  /** Card heading text. */
  title: string;
  /** Optional icon rendered immediately before `title`. */
  icon?: ReactNode;
  /** Optional right-aligned header control (e.g., reset button or backend badge). */
  action?: ReactNode;
  /** Body controls inside the card tray. */
  children: ReactNode;
}) {
  return (
    <section className="rs-tray space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {icon}
          <h3 className="text-[12.5px] font-bold tracking-tight" style={{ color: "var(--rs-ink)" }}>
            {title}
          </h3>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
