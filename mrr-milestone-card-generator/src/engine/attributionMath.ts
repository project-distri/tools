/**
 * @module engine/attributionMath
 * Channel Revenue Normalization (Largest-Remainder Exact 100%) & Delta Classification.
 *
 * Architectural Role:
 * - Powers the signature DistriDash "Revenue + Channel Attribution Breakdown" card and
 *   Supporting Stat Delta badges (`+42% MoM` green vs `-12% churn` red).
 * - Uses Hamilton's Largest Remainder rounding so displayed whole-number channel percentages
 *   always add up cleanly to `100%` without `99%` / `101%` rounding drift.
 */
import type { ChannelSlice } from '../types/card';

export type DeltaPolarity = 'positive' | 'negative' | 'neutral';

/**
 * Classifies a user-typed delta tag (`"+42% MoM"`, `"-1.4% churn"`, `"↑ 3x"`, `"Flat"`).
 * Automatically determines whether the Canvas badge uses emerald positive or rose negative contrast.
 */
export function classifyDelta(rawDelta: string | undefined): DeltaPolarity {
  if (!rawDelta) return 'neutral';
  const trimmed = rawDelta.trim();
  if (!trimmed) return 'neutral';
  if (/^[+\u2191\u25b2]/.test(trimmed) || /\b(?:up|gain|growth)\b/i.test(trimmed)) {
    return 'positive';
  }
  if (/^[-\u2212\u2193\u25bc]/.test(trimmed) || /\b(?:down|drop|loss|decrease)\b/i.test(trimmed)) {
    return 'negative';
  }
  return 'neutral';
}

/** Normalized channel row ready for bar width drawing and legend labeling. */
export interface NormalizedChannelSlice extends ChannelSlice {
  /** Whole integer percentage guaranteed to sum across non-zero rows to 100. */
  pct: number;
  /** Exact unrounded fraction (`0..1`) used for sub-pixel-accurate Canvas stacked bar segments. */
  ratio: number;
}

/**
 * Normalizes active revenue/traffic channels into exact segment ratios (`0..1`) and integer `%` labels
 * using the Largest Remainder (Hamilton) method so rows strictly sum to `100%`.
 */
export function computeNormalizedChannels(channels: ChannelSlice[]): NormalizedChannelSlice[] {
  const valid = channels.filter((c) => c.label.trim().length > 0 && Number.isFinite(c.value) && c.value > 0);
  if (valid.length === 0) return [];

  const total = valid.reduce((sum, c) => sum + c.value, 0);
  if (total <= 0) return [];

  const provisional = valid.map((c, index) => {
    const exactPct = (c.value / total) * 100;
    const floored = Math.floor(exactPct);
    return {
      ...c,
      index,
      ratio: c.value / total,
      floored,
      remainder: exactPct - floored,
    };
  });

  let remaining = 100 - provisional.reduce((acc, p) => acc + p.floored, 0);
  const byRemainder = [...provisional].sort((a, b) => b.remainder - a.remainder);
  const bumpSet = new Set<number>();
  for (let i = 0; i < remaining && i < byRemainder.length; i++) {
    bumpSet.add(byRemainder[i]!.index);
  }

  return provisional.map((p) => ({
    id: p.id,
    label: p.label,
    value: p.value,
    color: p.color,
    ratio: p.ratio,
    pct: p.floored + (bumpSet.has(p.index) ? 1 : 0),
  }));
}

/**
 * Formats a channel value neatly according to `channelUnit` (`"$480"` vs `"48%"`).
 */
export function formatChannelValueLabel(
  slice: NormalizedChannelSlice,
  unit: 'percent' | 'currency'
): string {
  if (unit === 'currency') {
    const rounded = Math.round(slice.value);
    return `$${rounded.toLocaleString('en-US')} (${slice.pct}%)`;
  }
  return `${slice.pct}%`;
}
