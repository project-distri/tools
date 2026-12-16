/**
 * Tactile Studio UI Controls
 *
 * Architectural Role:
 * Shared primitive controls (`Segmented`, `CandySlider`, `SectionTray`) consumed across all
 * left-rail inspector panels, style pickers, and annotation controls in DistriDash Screenshot Beautifier.
 *
 * Design & Interaction Invariants:
 * - `Segmented` measures the active tab button via `useLayoutEffect` + `ResizeObserver` so the
 *   sliding `.pill` tracks width and offset smoothly across font loads and responsive breakpoint changes.
 * - `CandySlider` supports pointer-capture drag scrubbing, keyboard arrow nudging, and click-to-type
 *   inline numeric entry (`Enter` commits, `Escape` cancels), clamping and snapping cleanly to `step`.
 * - `SectionTray` provides collapsible inspector cards with accessible `aria-expanded` state.
 *
 * Primary Exports:
 * - `SegmentedOption`, `Segmented`, `CandySlider`, `SectionTray`
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useStudioStore } from "../../state/store";

/**
 * Option descriptor rendered inside a `Segmented` tab/pill selector.
 */
export interface SegmentedOption<T extends string> {
  /** Strongly-typed identifier passed to `onChange` when selected. */
  id: T;
  /** Visible option label. */
  label: string;
  /** Optional leading icon rendered beside `label`. */
  icon?: ReactNode;
}

/**
 * Animated sliding-pill segmented control backed by `role="tablist"`.
 * Measures the active `button.on` DOM geometry so the background indicator slides smoothly.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = "",
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const btn = root.querySelector<HTMLButtonElement>("button.on");
      if (btn) {
        setPill({ left: btn.offsetLeft, width: btn.offsetWidth });
      }
    };
    // Re-measure whenever the active option or tab count changes, plus container resizes.
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(root);
    return () => ro?.disconnect();
  }, [value, options.length]);

  return (
    <div
      ref={rootRef}
      className={`seg ${className}`}
      role="tablist"
      aria-label={ariaLabel}
    >
      {pill && (
        <span
          className="pill"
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
 * Tactile horizontal slider paired with a click-to-edit numeric readout pill.
 * Supports pointer-capture drag scrubbing, keyboard arrow adjustments, and exact manual typing.
 */
export function CandySlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (next: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const pendingXRef = useRef<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));

  // Sync external store updates into the draft text only while the inline input is closed.
  useEffect(() => {
    if (!editing) setDraft(String(value));
  }, [value, editing]);

  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min || 1)) * 100));

  /** Convert horizontal client pointer coordinate to a clamped, step-snapped value. */
  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / (rect.width || 1)));
    const raw = min + ratio * (max - min);
    const snapped = Math.round(raw / step) * step;
    // Limit floating-point noise on fractional steps (e.g. 0.05 / 0.1).
    const fixed = Number(Math.max(min, Math.min(max, snapped)).toFixed(4));
    onChange(fixed);
  };
  const updateFromClientXRef = useRef(updateFromClientX);
  updateFromClientXRef.current = updateFromClientX;

  /** Cancel any queued rAF, flush final drag coordinate, and settle interactive draft mode. */
  const endDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const x = pendingXRef.current;
    pendingXRef.current = null;
    if (x !== null) updateFromClientXRef.current(x);
    useStudioStore.getState().setInteracting(false);
  };

  // Ensure unmount during an active drag cleans up pending animation frames and draft flag.
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (draggingRef.current) {
        draggingRef.current = false;
        useStudioStore.getState().setInteracting(false);
      }
    };
  }, []);

  return (
    <div className="field">
      <label>{label}</label>
      <div
        ref={trackRef}
        className="slider"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          draggingRef.current = true;
          useStudioStore.getState().setInteracting(true);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          if (e.pointerType === "mouse" && e.buttons === 0) {
            endDrag();
            return;
          }
          pendingXRef.current = e.clientX;
          if (rafIdRef.current === null) {
            rafIdRef.current = requestAnimationFrame(() => {
              rafIdRef.current = null;
              const x = pendingXRef.current;
              pendingXRef.current = null;
              if (x !== null) updateFromClientXRef.current(x);
            });
          }
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            onChange(Math.max(min, value - step));
          } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            onChange(Math.min(max, value + step));
          }
        }}
      >
        <div className="track" />
        <div className="fill" style={{ width: `${pct}%` }} />
        <div className="knob" style={{ left: `${pct}%` }} />
      </div>
      {editing ? (
        <input
          type="number"
          className="val text-center"
          style={{
            background: "var(--sc-well)",
            boxShadow: "var(--sc-focus-ring)",
            width: "100%",
          }}
          value={draft}
          min={min}
          max={max}
          step={step}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            const parsed = Number(draft);
            if (Number.isFinite(parsed)) {
              onChange(Math.max(min, Math.min(max, parsed)));
            }
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              setDraft(String(value));
              setEditing(false);
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="val"
          title="Click to enter exact value"
          onClick={() => setEditing(true)}
        >
          {Math.round(value * 10) / 10}
          {unit}
        </button>
      )}
    </div>
  );
}

/**
 * Collapsible elevated surface tray used to organize inspector controls in the left rail.
 */
export function SectionTray({
  title,
  defaultOpen = true,
  right,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  right?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="tray">
      <div className="tray-head" style={{ marginBottom: open ? 10 : 0 }}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 text-left flex-1 min-w-0"
          aria-expanded={open}
        >
          <ChevronDown
            size={14}
            className="transition-transform duration-150 shrink-0"
            style={{
              color: "var(--sc-ink-3)",
              transform: open ? "rotate(0deg)" : "rotate(-90deg)",
            }}
          />
          <h3 className="truncate">{title}</h3>
        </button>
        {right}
      </div>
      {open && <div>{children}</div>}
    </section>
  );
}
