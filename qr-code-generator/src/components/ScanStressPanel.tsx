/**
 * @module components/ScanStressPanel
 * Pre-Export 6-Axis Scanability Verifier, ISO Matrix Telemetry & One-Click Fix Advisor.
 */
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wand2,
} from 'lucide-react';
import { useState } from 'react';
import type { QrMatrixSnapshot } from '../lib/matrixAnalyzer';
import type { FixActionKind, ScanStressReport } from '../lib/scanVerifier';

interface ScanStressPanelProps {
  matrix: QrMatrixSnapshot;
  report: ScanStressReport | null;
  isVerifying: boolean;
  onRerunCheck: () => void;
  onApplyFix: (fix: FixActionKind) => void;
}

/**
 * Collapsible 6-axis `jsQR` stress-test readout showing ISO/IEC 18004 matrix version/EC stats,
 * letter grade (`A`–`Risk`), one-click automated fixes, and dense-grid print sizing warnings.
 */
export function ScanStressPanel({
  matrix,
  report,
  isVerifying,
  onRerunCheck,
  onApplyFix,
}: ScanStressPanelProps) {
  const [expanded, setExpanded] = useState(false);

  const grade = report?.grade ?? 'A';
  const gradeTone =
    grade === 'A'
      ? 'border-emerald-200/90 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
      : grade === 'B'
        ? 'border-sky-200/90 bg-sky-50/70 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300'
        : grade === 'C'
          ? 'border-amber-200/90 bg-amber-50/80 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
          : 'border-rose-200/90 bg-rose-50/80 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300';

  const densityTone =
    matrix.densityTier === 'crisp'
      ? 'text-emerald-700 dark:text-emerald-400'
      : matrix.densityTier === 'balanced'
        ? 'text-zinc-600 dark:text-zinc-300'
        : 'text-amber-700 dark:text-amber-300';

  return (
    <div className="space-y-2.5">
      {/* Compact ISO Matrix Spec + 6-Axis Grade Bar */}
      <div className={`rounded-xl border px-3 py-2.5 transition ${gradeTone}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {grade === 'A' || grade === 'B' ? (
              <ShieldCheck className="h-4 w-4 shrink-0" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0" />
            )}
            <div className="text-xs font-semibold">
              {isVerifying && !report ? (
                <span>Running 6-axis scan stress test...</span>
              ) : report ? (
                <span>
                  Scan Safety: Grade {report.grade} ({report.score}/100)
                </span>
              ) : (
                <span>Ready for 6-axis scan verification</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRerunCheck}
              disabled={isVerifying}
              className="inline-flex items-center gap-1 rounded-lg border border-current/20 bg-white/75 px-2 py-1 text-[11px] font-medium text-zinc-800 transition hover:bg-white disabled:opacity-60 dark:bg-zinc-900/80 dark:text-zinc-100 dark:hover:bg-zinc-900"
              title="Re-run client-side jsQR multi-axis verification"
            >
              <RefreshCw className={`h-3 w-3 ${isVerifying ? 'animate-spin' : ''}`} />
              <span>Re-check</span>
            </button>

            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1 rounded-lg border border-current/20 bg-white/75 px-2 py-1 text-[11px] font-medium text-zinc-800 transition hover:bg-white dark:bg-zinc-900/80 dark:text-zinc-100 dark:hover:bg-zinc-900"
            >
              <span>Stress Lab</span>
              {expanded ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          </div>
        </div>

        {/* ISO/IEC 18004 Matrix Readout */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] opacity-90">
          <span className="font-mono font-medium">
            Version {matrix.version} ({matrix.moduleCount}×{matrix.moduleCount})
          </span>
          <span>
            EC Level <strong>{matrix.ecLevel}</strong> (~{matrix.recoveryPct}% repair)
          </span>
          <span className={densityTone}>
            Min print ~{matrix.recommendedMinPrintCm} cm
          </span>
        </div>

        {/* One-Click Automated Fixes whenever scan headroom drops */}
        {report && report.fixes.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-current/15 pt-2">
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide">
              <Wand2 className="h-3 w-3" />
              Quick Fix:
            </span>
            {report.fixes.map((fix) => (
              <button
                key={fix.id}
                type="button"
                onClick={() => onApplyFix(fix.id)}
                className="rounded-lg bg-zinc-900 px-2 py-1 text-[11px] font-medium text-white transition hover:bg-zinc-800 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                {fix.label}
              </button>
            ))}
          </div>
        )}

        {/* Expandable 6-Axis Diagnostic Breakdown */}
        {expanded && report && (
          <div className="mt-2.5 space-y-2 border-t border-current/15 pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span>{report.summary}</span>
              <span className="font-mono text-[10px] opacity-75">Verified in {report.durationMs}ms</span>
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {report.axes.map((axis) => (
                <div
                  key={axis.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-black/10 bg-white/80 px-2.5 py-2 text-zinc-900 dark:border-white/10 dark:bg-zinc-900/80 dark:text-zinc-100"
                >
                  <div className="flex min-w-0 items-start gap-1.5">
                    {axis.passed ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                    )}
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold">{axis.label}</div>
                      <div className="text-[10px] text-zinc-500 dark:text-zinc-400">
                        {axis.detail}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
                    {axis.earned}/{axis.weight}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Long-URL / Dense Matrix Print Advisory */}
      {matrix.densityTier === 'dense' && (
        <div className="flex items-start gap-2 rounded-xl border border-zinc-200/90 bg-zinc-50/80 px-3 py-2 text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
          <span>
            Long URL + UTMs pushed grid to <strong>Version {matrix.version}</strong> ({matrix.payloadLength}{' '}
            chars). Print at least <strong>{matrix.recommendedMinPrintCm} cm</strong> wide, or use shorter
            attribution paths via DistriDash to keep modules coarser.
          </span>
        </div>
      )}
    </div>
  );
}
