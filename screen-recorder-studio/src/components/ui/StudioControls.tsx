/**
 * @module components/ui/StudioControls
 *
 * Tactile Inspector Primitives inspired by Screenshot Beautifier (`CandySlider`,
 * `Segmented`, `SectionTray`, `Switch`) adapted for DistriDash Screen Studio:
 * - `TactileSlider`: gradient fill, pointer capture scrubbing, arrow-key precision & click-to-type readout.
 * - `SegmentedPill`: ResizeObserver-measured sliding indicator matching `.rs-seg`.
 * - `TactileSwitch`: Spring-animated switch toggle pill replacing raw checkboxes.
 * - `InspectorCard`: Elevated card tray with clean title header & badge slot.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
}

export function SegmentedPill<T extends string>({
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
    if (!root) return undefined;
    const measure = () => {
      const btn = root.querySelector<HTMLButtonElement>("button.on");
      if (btn) {
        setPill({ left: btn.offsetLeft, width: btn.offsetWidth });
      }
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(root);
    return () => ro?.disconnect();
  }, [value, options.length]);

  return (
    <div ref={rootRef} className={`rs-seg ${className}`} role="tablist" aria-label={ariaLabel}>
      {pill && pill.width > 0 && (
        <span
          className="rs-seg-pill"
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

export function TactileSlider({
  label,
  value,
  min,
  max,
  step = 1,
  formatValue,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  formatValue?: (val: number) => string;
  onChange: (nextValue: number, dragging: boolean) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const safeSpan = Math.max(1e-6, max - min);
  const ratio = Math.max(0, Math.min(1, (value - min) / safeSpan));
  const pct = ratio * 100;

  const snapValue = (raw: number) => {
    const clamped = Math.max(min, Math.min(max, raw));
    const steps = Math.round((clamped - min) / step);
    const snapped = min + steps * step;
    const dec = (String(step).split(".")[1] || "").length;
    return Number(Math.max(min, Math.min(max, snapped)).toFixed(dec));
  };

  const updateFromClientX = (clientX: number, isDragging: boolean) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onChange(snapValue(min + t * safeSpan), isDragging);
  };

  useEffect(() => {
    if (!dragging) return undefined;
    const stop = () => setDragging(false);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [dragging]);

  const readoutText = formatValue
    ? formatValue(value)
    : Number.isInteger(step)
      ? `${Math.round(value)}`
      : value.toFixed(2);

  return (
    <div className="rs-field">
      <span className="rs-field-label" title={label}>
        {label}
      </span>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        className={`rs-slider ${dragging ? "active" : ""}`}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          updateFromClientX(e.clientX, true);
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          updateFromClientX(e.clientX, true);
        }}
        onPointerUp={(e) => {
          if (!dragging) return;
          setDragging(false);
          updateFromClientX(e.clientX, false);
        }}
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
          className="rs-val"
          title="Click to type exact value"
          onClick={() => {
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

export function TactileSwitch({
  label,
  checked,
  onChange,
  subtitle,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  subtitle?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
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
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="rs-switch"
      >
        <span className="knob" />
      </button>
    </div>
  );
}

export function InspectorCard({
  title,
  icon,
  action,
  children,
}: {
  title: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rs-tray space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {icon}
          <h3 className="text-[12px] font-bold tracking-tight" style={{ color: "var(--rs-ink)" }}>
            {title}
          </h3>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
