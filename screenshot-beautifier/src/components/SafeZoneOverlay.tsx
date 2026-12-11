/**
 * @module SafeZoneOverlay
 * Non-interactive stage guide overlay visualizing platform feed crops and UI danger zones.
 *
 * Role in app pipeline:
 * - Mounted inside `StageCanvas` directly over the live preview `<canvas>` at `z-10`
 *   (and beneath `AnnotationOverlay` at `z-20`) whenever `doc.canvas.showSafeZones` is enabled.
 * - Reads normalized `safeZones` metadata from `findPlatformPreset(presetId)` (e.g., X feed crop
 *   bounds, LinkedIn overlay danger edges, App Store screenshot headers) and projects them into
 *   canvas design coordinates.
 *
 * Critical Invariants & Gotchas:
 * - Strictly `pointer-events-none` and `aria-hidden="true"` so it never intercepts drawing,
 *   dragging, or crop gestures on `AnnotationOverlay`, and is NEVER drawn onto exported images.
 * - SVG `viewBox="0 0 ${canvasWidth} ${canvasHeight}"` keeps dashed borders and label pills
 *   aligned with the CSS-scaled preview canvas regardless of zoom (`Fit`, `100%`, `200%`).
 */
import { findPlatformPreset } from '../state/presets/platforms';

/** Props for {@link SafeZoneOverlay}. */
interface SafeZoneOverlayProps {
  /** Whether the guide overlay is toggled on via `doc.canvas.showSafeZones`. */
  visible: boolean;
  /** Active platform preset ID looked up via `findPlatformPreset`. */
  presetId: string;
  /** Logical canvas width in 1× design pixels (before CSS preview zoom or export scaling). */
  canvasWidth: number;
  /** Logical canvas height in 1× design pixels (before CSS preview zoom or export scaling). */
  canvasHeight: number;
}

/**
 * Renders dashed safe-margin and red danger-zone guides over the stage preview.
 */
export function SafeZoneOverlay({
  visible,
  presetId,
  canvasWidth,
  canvasHeight,
}: SafeZoneOverlayProps) {
  if (!visible) return null;
  const preset = findPlatformPreset(presetId);
  const zones = preset.safeZones;
  // Fallback inset margin frame when a preset (e.g., 'auto' fit) defines no explicit crop zones.
  if (!zones || zones.length === 0) {
    return (
      <div className="pointer-events-none absolute inset-3 rounded-lg border-2 border-dashed border-sky-400/50">
        <span className="absolute top-2 left-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
          {preset.label} · Safe margin guide
        </span>
      </div>
    );
  }

  return (
    <svg
      viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
      className="pointer-events-none absolute inset-0 z-10 h-full w-full"
      aria-hidden="true"
    >
      {zones.map((z) => {
        // Convert normalized 0..1 preset fractions into 1× canvas-space SVG coordinates.
        const x = z.xPct * canvasWidth;
        const y = z.yPct * canvasHeight;
        const w = z.wPct * canvasWidth;
        const h = z.hPct * canvasHeight;
        // 'danger' zones highlight areas occluded by platform UI chrome (e.g. avatar/like overlays).
        const isDanger = z.kind === 'danger';
        return (
          <g key={z.label}>
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              fill={isDanger ? 'rgba(255, 99, 99, 0.14)' : 'rgba(74, 158, 255, 0.06)'}
              stroke={isDanger ? '#FF6363' : '#4A9EFF'}
              strokeWidth={2}
              strokeDasharray="6 4"
            />
            {/* Auto-size badge pill from character count while clamping inside the zone box. */}
            <rect
              x={x + 6}
              y={y + 6}
              width={Math.min(w - 12, Math.max(120, z.label.length * 7 + 16))}
              height={22}
              rx={5}
              fill={isDanger ? 'rgba(217, 48, 37, 0.92)' : 'rgba(26, 115, 232, 0.9)'}
            />
            <text
              x={x + 14}
              y={y + 20}
              fill="#FFFFFF"
              fontSize="11"
              fontWeight="600"
              fontFamily="JetBrains Mono, ui-monospace, monospace"
            >
              {z.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
