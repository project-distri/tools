import { findPlatformPreset } from '../state/presets/platforms';

interface SafeZoneOverlayProps {
  visible: boolean;
  presetId: string;
  canvasWidth: number;
  canvasHeight: number;
}

export function SafeZoneOverlay({
  visible,
  presetId,
  canvasWidth,
  canvasHeight,
}: SafeZoneOverlayProps) {
  if (!visible) return null;
  const preset = findPlatformPreset(presetId);
  const zones = preset.safeZones;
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
        const x = z.xPct * canvasWidth;
        const y = z.yPct * canvasHeight;
        const w = z.wPct * canvasWidth;
        const h = z.hPct * canvasHeight;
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
