/**
 * @module engine/postTemplates
 * Companion Zero-AI Milestone Post Writer + Mini SaaS Metric Calculators.
 *
 * Architectural Role:
 * - Generates 3 proven social post frameworks (*The Timeline*, *The Channel Breakdown*,
 *   and *The Lesson Learned*) populated straight from the active card's metric, timeframe,
 *   highlights, and channel breakdown—giving founders high-context X / LinkedIn posts
 *   without paying for LLM APIs.
 * - Includes 3 bookmarkable indie SaaS calculators (ARR run-rate, Customers Needed for Target MRR,
 *   and Churn-Implied Customer Lifetime / Max LTV).
 */
import type { MilestoneCardState } from '../types/card';
import { computeNormalizedChannels } from './attributionMath';

export interface PostFrameworkDraft {
  id: 'timeline' | 'channel-breakdown' | 'lesson';
  title: string;
  subtitle: string;
  text: string;
}

/**
 * Dynamically compiles 3 ready-to-post social copy variants from current `MilestoneCardState`.
 * Safely uses neutral clean placeholders if the founder hasn't typed card numbers yet.
 */
export function buildCompanionPosts(state: MilestoneCardState): PostFrameworkDraft[] {
  const product = state.productName.trim() || 'our SaaS';
  const handleOrDomain = state.productHandle.trim() || 'our landing page';
  const metric = state.heroMetric.trim() || '$1,000 MRR';
  const badge = state.milestoneBadge.trim() || metric;
  const delta = state.heroDelta.trim();
  const windowLabel = state.timeWindow.trim() || 'the past few months';

  const normalizedChannels = computeNormalizedChannels(state.channels);
  const channelSummaryLines =
    normalizedChannels.length > 0
      ? normalizedChannels.map((c) => `• ${c.label}: ${c.pct}%`).join('\n')
      : '• X Threads: 48%\n• Reddit Communities: 34%\n• Organic Search: 18%';

  const statBits = state.statPills
    .filter((p) => p.label.trim() && p.value.trim())
    .slice(0, 3)
    .map((p) => `• ${p.label}: ${p.value}${p.delta ? ` (${p.delta})` : ''}`)
    .join('\n');

  const highlightsBlock =
    state.launchHighlights.filter((h) => h.trim()).length > 0
      ? state.launchHighlights
          .filter((h) => h.trim())
          .slice(0, 3)
          .map((h) => `✓ ${h.trim()}`)
          .join('\n')
      : '✓ Shipped what users asked for most\n✓ Cut onboarding friction in half\n✓ Doubled down on channels that convert';

  const timelineText = `${product} just crossed ${metric}${delta ? ` (${delta})` : ''} 🎉

${windowLabel} — here is where the numbers stand:
${statBits || `• Milestone: ${badge}\n• Stage: Bootstrapped`}

Not overnight, just steady weekly shipping + listening to paying customers.

Checking out ${handleOrDomain}? Drop any questions below 👇`;

  const breakdownText = `Crossed ${metric} with ${product} — here is the exact channel breakdown (no fluff):

${channelSummaryLines}

Most founders optimize for impressions, but tracking which posts actually convert into Stripe customers changed how we spend every hour.

More builds ahead at ${handleOrDomain} →`;

  const lessonText = `${badge}: hit ${metric} on ${product} (${windowLabel}).

Biggest lessons from getting here:
${highlightsBlock}

If you are building right now—keep going. One helpful post in the right community beats ten empty viral impressions.`;

  return [
    {
      id: 'timeline',
      title: 'The Timeline',
      subtitle: 'Milestone + real numbers + open Q&A CTA',
      text: timelineText,
    },
    {
      id: 'channel-breakdown',
      title: 'The Channel Breakdown',
      subtitle: 'Highest-engagement format on r/SaaS & X',
      text: breakdownText,
    },
    {
      id: 'lesson',
      title: 'The Lesson Learned',
      subtitle: 'Short reflection paired with changelog highlights',
      text: lessonText,
    },
  ];
}

/** Outputs derived SaaS financial metrics for the bookmarkable mini-calculator strip. */
export interface SaasCalcResult {
  arr: number;
  customersNeeded: number;
  avgLifespanMonths: number | null;
  impliedLtv: number | null;
}

/**
 * Computes ARR, customer count required to hit a target MRR goal, and average customer LTV
 * given monthly MRR, target MRR, ARPU, and monthly logo churn percentage (`0..100`).
 */
export function computeMiniSaasCalcs(params: {
  currentMrr: number;
  targetMrr: number;
  arpu: number;
  monthlyChurnPct: number;
}): SaasCalcResult {
  const mrr = Math.max(0, Number.isFinite(params.currentMrr) ? params.currentMrr : 0);
  const target = Math.max(0, Number.isFinite(params.targetMrr) ? params.targetMrr : 0);
  const arpu = Math.max(1, Number.isFinite(params.arpu) ? params.arpu : 1);
  const churn = Math.max(0, Math.min(100, Number.isFinite(params.monthlyChurnPct) ? params.monthlyChurnPct : 0));

  const arr = mrr * 12;
  const remaining = Math.max(0, target - mrr);
  const customersNeeded = Math.ceil(remaining / arpu);
  const avgLifespanMonths = churn > 0 ? Number((100 / churn).toFixed(1)) : null;
  const impliedLtv = avgLifespanMonths !== null ? Math.round(arpu * avgLifespanMonths) : null;

  return { arr, customersNeeded, avgLifespanMonths, impliedLtv };
}
