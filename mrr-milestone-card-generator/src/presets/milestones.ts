/**
 * @module presets/milestones
 * Curated SaaS Milestone Templates (12), Clean Cold-Start State, DistriDash Example & SEO Spokes.
 *
 * Architectural Role:
 * - `createInitialCardState()` deliberately starts with blank text fields (`''`) so founders
 *   never have to delete forced DistriDash branding or fake copy before typing their own numbers.
 * - `MILESTONE_TEMPLATES` provides 12 ready-to-customize SaaS milestone presets across revenue,
 *   user count, product launches, and the signature "MRR + Channel Attribution Breakdown" card.
 * - `createExampleCardState()` powers the Header `Try Example` button (`distridash.com`), matching
 *   the cross-tool convention.
 * - `resolvePresetFromSearch()` reads `?preset=<slug>` for programmatic SEO landing routes
 *   (e.g., `?preset=1k-mrr-card-generator`, `?preset=first-dollar-milestone-card`).
 */
import type { MilestoneCardState, MilestoneTemplatePreset } from '../types/card';

/** Distinct palette colors assigned to stacked attribution bars & legend rows. */
export const DEFAULT_CHANNEL_PALETTE = [
  '#6366F1', // Indigo (X / Social)
  '#10B981', // Emerald (Reddit / Community)
  '#38BDF8', // Sky (Search / SEO)
  '#F59E0B', // Amber (Product Hunt / Direct)
  '#A855F7', // Violet (Newsletter / Partner)
];

/**
 * Clean blank-input initial state (renders helpful canvas wireframe guides while empty).
 * Watermark footer defaults to `false` (ShowMRR/clean goodwill default).
 */
export function createInitialCardState(): MilestoneCardState {
  return {
    layoutMode: 'hero-curve',
    milestoneTemplateId: '',
    milestoneBadge: '',
    heroMetric: '',
    heroSubtitle: '',
    heroDelta: '',
    timeWindow: '',
    statPills: [],
    launchHighlights: [],
    curveMode: 'preset',
    curvePreset: 'steady-climb',
    customSeriesInput: '',
    showCurveAreaFill: true,
    channels: [
      { id: 'ch-1', label: 'X / Twitter', value: 48, color: DEFAULT_CHANNEL_PALETTE[0]! },
      { id: 'ch-2', label: 'Reddit', value: 34, color: DEFAULT_CHANNEL_PALETTE[1]! },
      { id: 'ch-3', label: 'SEO / Search', value: 18, color: DEFAULT_CHANNEL_PALETTE[2]! },
    ],
    channelUnit: 'percent',
    productName: '',
    productHandle: '',
    logoMode: 'monogram',
    uploadedLogoDataUrl: '',
    logoRadius: 'rounded',
    logoBackdrop: false,
    themeId: 'midnight-obsidian',
    customAccentHex: '',
    texture: 'glow',
    cardCorner: 'rounded',
    showMadeWithDistriDash: false,
    ratioId: '16:9-hd',
    exportFilename: 'milestone-card',
  };
}

/**
 * Populated DistriDash showcase card loaded ONLY on explicit "Try Example" click.
 * Showcases our signature MRR + Channel Attribution Breakdown layout with DistriDash branding.
 */
export function createExampleCardState(): MilestoneCardState {
  return {
    ...createInitialCardState(),
    layoutMode: 'attribution',
    milestoneTemplateId: 'channel-attribution',
    milestoneBadge: 'MRR + Channel Attribution',
    heroMetric: '$2,450 MRR',
    heroSubtitle: 'Monthly Recurring Revenue Breakdown',
    heroDelta: '+48% MoM',
    timeWindow: 'Last 30 Days · Stripe Live',
    statPills: [
      { id: 's1', label: 'Paying Teams', value: '64', delta: '+19 this mo' },
      { id: 's2', label: 'Trial → Paid', value: '24.6%', delta: '+3.1%' },
      { id: 's3', label: 'Top Converter', value: 'r/SaaS', delta: '$1,120' },
    ],
    channels: [
      { id: 'ex-x', label: 'X Threads', value: 44, color: DEFAULT_CHANNEL_PALETTE[0]! },
      { id: 'ex-rd', label: 'Reddit (r/SaaS)', value: 36, color: DEFAULT_CHANNEL_PALETTE[1]! },
      { id: 'ex-hn', label: 'Show HN & Search', value: 20, color: DEFAULT_CHANNEL_PALETTE[2]! },
    ],
    channelUnit: 'percent',
    curveMode: 'custom',
    curvePreset: 'hockey-stick',
    customSeriesInput: '180, 420, 760, 1180, 1690, 2450',
    productName: 'DistriDash',
    productHandle: 'distridash.com',
    logoMode: 'sample',
    themeId: 'midnight-obsidian',
    texture: 'glow',
    ratioId: '16:9-hd',
    exportFilename: 'distridash-mrr-attribution',
  };
}

/**
 * 12 curated Build-in-Public SaaS milestone templates spanning revenue, user adoption,
 * product launches, and channel revenue attribution.
 */
export const MILESTONE_TEMPLATES: MilestoneTemplatePreset[] = [
  {
    id: 'channel-attribution',
    seoSlug: 'mrr-channel-attribution-card',
    category: 'attribution',
    name: 'MRR + Channel Attribution',
    shortLabel: 'Revenue + Channels',
    patch: {
      layoutMode: 'attribution',
      milestoneBadge: 'Attribution Milestone',
      heroMetric: '$1,000 MRR',
      heroSubtitle: 'Revenue By Organic Distribution Channel',
      heroDelta: '+42% MoM',
      timeWindow: 'Month 3 Breakdown',
      statPills: [
        { id: 'st-1', label: 'Customers', value: '38', delta: '+14' },
        { id: 'st-2', label: 'Top Channel', value: 'X / Twitter', delta: '48%' },
        { id: 'st-3', label: 'Churn', value: '1.8%', delta: '-0.6%' },
      ],
      channels: [
        { id: 'ch-a', label: 'X / Twitter', value: 48, color: DEFAULT_CHANNEL_PALETTE[0]! },
        { id: 'ch-b', label: 'Reddit', value: 34, color: DEFAULT_CHANNEL_PALETTE[1]! },
        { id: 'ch-c', label: 'SEO / Organic', value: 18, color: DEFAULT_CHANNEL_PALETTE[2]! },
      ],
      channelUnit: 'percent',
      exportFilename: 'mrr-channel-breakdown',
    },
  },
  {
    id: 'first-dollar',
    seoSlug: 'first-dollar-milestone-card',
    category: 'revenue',
    name: 'First $1 Online',
    shortLabel: 'First $1 Online',
    patch: {
      layoutMode: 'hero-curve',
      milestoneBadge: 'First Internet Dollar',
      heroMetric: '$19 MRR',
      heroSubtitle: 'First Paying Customer From Scratch',
      heroDelta: '+100% Day 1',
      timeWindow: 'Week 2 · Live Checkout',
      statPills: [
        { id: 'st-1', label: 'Paying Users', value: '1', delta: '+1' },
        { id: 'st-2', label: 'Days to $1', value: '14d', delta: 'Bootstrapped' },
        { id: 'st-3', label: 'Plan', value: '$19/mo' },
      ],
      curveMode: 'preset',
      curvePreset: 'breakout-spike',
      exportFilename: 'first-dollar-online',
    },
  },
  {
    id: 'first-customer',
    seoSlug: 'first-paying-customer-card',
    category: 'revenue',
    name: 'First Paying User',
    shortLabel: '1st Customer',
    patch: {
      layoutMode: 'hero-curve',
      milestoneBadge: 'Validation Unlocked',
      heroMetric: '1st Paid User',
      heroSubtitle: 'Someone Paid Real Money For What I Built',
      heroDelta: '+1 Paid Account',
      timeWindow: 'Day 11 Post-Launch',
      statPills: [
        { id: 'st-1', label: 'Initial Plan', value: '$29/mo' },
        { id: 'st-2', label: 'Source', value: 'Reddit Reply', delta: 'Zero Ads' },
      ],
      curveMode: 'preset',
      curvePreset: 'hockey-stick',
      exportFilename: 'first-paying-customer',
    },
  },
  {
    id: '1k-mrr',
    seoSlug: '1k-mrr-card-generator',
    category: 'revenue',
    name: '$1K MRR Club',
    shortLabel: '$1K MRR',
    patch: {
      layoutMode: 'hero-curve',
      milestoneBadge: '$1,000 MRR Milestone',
      heroMetric: '$1,040',
      heroSubtitle: 'Monthly Recurring Revenue',
      heroDelta: '+38% MoM',
      timeWindow: 'Month 4 · Bootstrapped',
      statPills: [
        { id: 'st-1', label: 'Customers', value: '36', delta: '+11' },
        { id: 'st-2', label: 'ARPU', value: '$29' },
        { id: 'st-3', label: 'Net Churn', value: '2.1%', delta: '-0.8%' },
      ],
      curveMode: 'custom',
      curvePreset: 'steady-climb',
      customSeriesInput: '45, 160, 310, 520, 740, 1040',
      exportFilename: '1k-mrr-milestone',
    },
  },
  {
    id: 'ramen-profitable',
    seoSlug: 'ramen-profitable-card',
    category: 'revenue',
    name: 'Ramen Profitable',
    shortLabel: 'Ramen Profitable',
    patch: {
      layoutMode: 'hero-curve',
      milestoneBadge: 'Ramen Profitable',
      heroMetric: '$3,200/mo',
      heroSubtitle: 'Covers Living Costs · 100% Profitable',
      heroDelta: '+29% MoM',
      timeWindow: 'Month 7 · Zero Funding',
      statPills: [
        { id: 'st-1', label: 'Margin', value: '94%', delta: '+2%' },
        { id: 'st-2', label: 'Active Subs', value: '92', delta: '+19' },
        { id: 'st-3', label: 'ARR Run Rate', value: '$38.4K' },
      ],
      curveMode: 'preset',
      curvePreset: 'steady-climb',
      exportFilename: 'ramen-profitable-mrr',
    },
  },
  {
    id: '10k-mrr',
    seoSlug: '10k-mrr-card-generator',
    category: 'revenue',
    name: '$10K MRR Milestone',
    shortLabel: '$10K MRR',
    patch: {
      layoutMode: 'hero-curve',
      milestoneBadge: '$10K MRR Reached',
      heroMetric: '$10,280',
      heroSubtitle: 'Monthly Recurring Revenue ($123K ARR)',
      heroDelta: '+24% MoM',
      timeWindow: 'Month 11 · Solo Founder',
      statPills: [
        { id: 'st-1', label: 'Active Teams', value: '218', delta: '+41' },
        { id: 'st-2', label: 'LTV : CAC', value: '8.4×', delta: 'Organic' },
        { id: 'st-3', label: 'Churn', value: '1.6%', delta: '-0.4%' },
      ],
      curveMode: 'custom',
      curvePreset: 'hockey-stick',
      customSeriesInput: '800, 1450, 2600, 4100, 5900, 7950, 10280',
      exportFilename: '10k-mrr-card',
    },
  },
  {
    id: '100k-arr',
    seoSlug: '100k-arr-milestone-card',
    category: 'revenue',
    name: '$100K ARR Run Rate',
    shortLabel: '$100K ARR',
    patch: {
      layoutMode: 'hero-curve',
      milestoneBadge: '$100K ARR Milestone',
      heroMetric: '$104,400',
      heroSubtitle: 'Annual Recurring Revenue Run Rate',
      heroDelta: '+3.1× YoY',
      timeWindow: 'Year 1 · Profitable SaaS',
      statPills: [
        { id: 'st-1', label: 'MRR', value: '$8,700', delta: '+18%' },
        { id: 'st-2', label: 'Customers', value: '195' },
        { id: 'st-3', label: 'Ad Spend', value: '$0' },
      ],
      curveMode: 'preset',
      curvePreset: 'hockey-stick',
      exportFilename: '100k-arr-milestone',
    },
  },
  {
    id: '100-users',
    seoSlug: '100-users-milestone-card',
    category: 'users',
    name: '100 Active Users',
    shortLabel: '100 Users',
    patch: {
      layoutMode: 'hero-curve',
      milestoneBadge: '100 Users Crossed',
      heroMetric: '100 Users',
      heroSubtitle: 'Early Adopters Building Daily Workflows',
      heroDelta: '+64 This Week',
      timeWindow: 'Day 21 Since Launch',
      statPills: [
        { id: 'st-1', label: 'Activation', value: '61%', delta: '+12%' },
        { id: 'st-2', label: 'Weekly Active', value: '74' },
      ],
      curveMode: 'preset',
      curvePreset: 'hockey-stick',
      exportFilename: '100-users-milestone',
    },
  },
  {
    id: '1k-users',
    seoSlug: '1000-users-milestone-card',
    category: 'users',
    name: '1,000+ Users Signed Up',
    shortLabel: '1,000 Users',
    patch: {
      layoutMode: 'hero-curve',
      milestoneBadge: '1K Community Milestone',
      heroMetric: '1,042',
      heroSubtitle: 'Total Registered Founders & Creators',
      heroDelta: '+215 This Mo',
      timeWindow: 'Month 3 · Word of Mouth',
      statPills: [
        { id: 'st-1', label: 'Pro Conv.', value: '8.4%', delta: '+1.9%' },
        { id: 'st-2', label: 'MRR', value: '$2,610', delta: '+34%' },
      ],
      curveMode: 'preset',
      curvePreset: 'steady-climb',
      exportFilename: '1000-users-card',
    },
  },
  {
    id: 'v2-shipped',
    seoSlug: 'saas-launch-card-maker',
    category: 'launch',
    name: 'v2.0 Shipped',
    shortLabel: 'v2.0 Shipped',
    patch: {
      layoutMode: 'launch-update',
      milestoneBadge: 'Major Release',
      heroMetric: 'v2.0 Live Today',
      heroSubtitle: 'Rebuilt From Scratch Around User Feedback',
      heroDelta: '42 Commits',
      timeWindow: 'Public Release Notes',
      launchHighlights: [
        '3x faster dashboard loading & instant filters',
        'One-click CSV export & saved team presets',
        'Zero-downtime migration for all existing accounts',
      ],
      statPills: [
        { id: 'st-1', label: 'Price Change', value: '$0 Extra' },
        { id: 'st-2', label: 'Beta Testers', value: '54', delta: 'Verified' },
      ],
      exportFilename: 'v2-launch-milestone',
    },
  },
  {
    id: 'product-hunt',
    seoSlug: 'product-hunt-launch-card',
    category: 'launch',
    name: 'Product Hunt Launch',
    shortLabel: 'PH Launch',
    patch: {
      layoutMode: 'launch-update',
      milestoneBadge: 'Product Hunt Launch Day',
      heroMetric: '#2 Product of the Day',
      heroSubtitle: '480+ Upvotes · 2,900 Launch Visitors',
      heroDelta: '+89 Signups',
      timeWindow: '24-Hour Launch Window',
      launchHighlights: [
        'Zero ad budget—100% community & build-in-public launch',
        '14 new paying teams joined on launch day',
        'Top referrer: PH Featured Feed + X thread',
      ],
      statPills: [
        { id: 'st-1', label: 'Signups', value: '89', delta: '+410%' },
        { id: 'st-2', label: 'Paid Trials', value: '14', delta: '+$406 MRR' },
      ],
      exportFilename: 'product-hunt-recap',
    },
  },
  {
    id: 'zero-churn',
    seoSlug: 'zero-churn-month-card',
    category: 'revenue',
    name: 'Zero Churn Month',
    shortLabel: 'Zero Churn',
    patch: {
      layoutMode: 'hero-curve',
      milestoneBadge: 'Retention Milestone',
      heroMetric: '0.0% Churn',
      heroSubtitle: 'Zero Cancellations Across All Active Plans',
      heroDelta: '108% NRR',
      timeWindow: '30-Day Retention Streak',
      statPills: [
        { id: 'st-1', label: 'MRR Retained', value: '100%' },
        { id: 'st-2', label: 'Expansions', value: '+$380', delta: '+8% Up' },
      ],
      curveMode: 'preset',
      curvePreset: 'v-recovery',
      exportFilename: 'zero-churn-month',
    },
  },
];

/**
 * Resolves programmatic SEO query spokes (`?preset=1k-mrr-card-generator` or `?preset=1k-mrr`)
 * into a ready `MilestoneTemplatePreset` match when linked from search or landing pages.
 */
export function resolveMilestonePresetQuery(search: string): MilestoneTemplatePreset | null {
  const param = new URLSearchParams(search).get('preset')?.trim().toLowerCase();
  if (!param) return null;
  return (
    MILESTONE_TEMPLATES.find((t) => t.id === param || t.seoSlug === param) ?? null
  );
}
