import type { ChannelGroupId, ChannelPreset, SanitizeOptions, ToolState } from '../types/utm';

export const CHANNEL_PRESETS: ChannelPreset[] = [
  // Reddit Subreddits
  {
    id: 'reddit-saas',
    group: 'reddit',
    label: 'r/SaaS',
    utmSource: 'reddit',
    utmMedium: 'social',
    utmContent: 'r_saas',
    defaultSelected: true,
  },
  {
    id: 'reddit-indiehackers',
    group: 'reddit',
    label: 'r/indiehackers',
    utmSource: 'reddit',
    utmMedium: 'social',
    utmContent: 'r_indiehackers',
    defaultSelected: true,
  },
  {
    id: 'reddit-sideproject',
    group: 'reddit',
    label: 'r/SideProject',
    utmSource: 'reddit',
    utmMedium: 'social',
    utmContent: 'r_sideproject',
    defaultSelected: true,
  },
  {
    id: 'reddit-entrepreneur',
    group: 'reddit',
    label: 'r/Entrepreneur',
    utmSource: 'reddit',
    utmMedium: 'social',
    utmContent: 'r_entrepreneur',
  },
  {
    id: 'reddit-startups',
    group: 'reddit',
    label: 'r/startups',
    utmSource: 'reddit',
    utmMedium: 'social',
    utmContent: 'r_startups',
  },
  {
    id: 'reddit-microsaas',
    group: 'reddit',
    label: 'r/microsaas',
    utmSource: 'reddit',
    utmMedium: 'social',
    utmContent: 'r_microsaas',
  },
  {
    id: 'reddit-webdev',
    group: 'reddit',
    label: 'r/webdev',
    utmSource: 'reddit',
    utmMedium: 'social',
    utmContent: 'r_webdev',
  },
  {
    id: 'reddit-marketing',
    group: 'reddit',
    label: 'r/marketing',
    utmSource: 'reddit',
    utmMedium: 'social',
    utmContent: 'r_marketing',
  },

  // X (Twitter)
  {
    id: 'x-thread',
    group: 'x',
    label: 'Thread / Post',
    utmSource: 'x',
    utmMedium: 'social',
    utmContent: 'thread',
    defaultSelected: true,
  },
  {
    id: 'x-reply',
    group: 'x',
    label: 'Reply / Comment',
    utmSource: 'x',
    utmMedium: 'social',
    utmContent: 'reply',
    defaultSelected: true,
  },
  {
    id: 'x-bio',
    group: 'x',
    label: 'Profile Bio',
    utmSource: 'x',
    utmMedium: 'social',
    utmContent: 'bio',
  },
  {
    id: 'x-pinned',
    group: 'x',
    label: 'Pinned Post',
    utmSource: 'x',
    utmMedium: 'social',
    utmContent: 'pinned',
  },

  // Hacker News
  {
    id: 'hn-show',
    group: 'hackernews',
    label: 'Show HN Post',
    utmSource: 'hackernews',
    utmMedium: 'community',
    utmContent: 'show_hn',
    defaultSelected: true,
  },
  {
    id: 'hn-comment',
    group: 'hackernews',
    label: 'HN Comment',
    utmSource: 'hackernews',
    utmMedium: 'community',
    utmContent: 'comment',
  },

  // Email
  {
    id: 'email-newsletter',
    group: 'email',
    label: 'Newsletter',
    utmSource: 'newsletter',
    utmMedium: 'email',
    utmContent: 'cta',
    defaultSelected: true,
  },
  {
    id: 'email-cold',
    group: 'email',
    label: 'Cold Outreach',
    utmSource: 'cold_email',
    utmMedium: 'email',
    utmContent: 'outreach',
  },
  {
    id: 'email-signature',
    group: 'email',
    label: 'Email Signature',
    utmSource: 'signature',
    utmMedium: 'email',
    utmContent: 'footer',
  },
  {
    id: 'email-onboarding',
    group: 'email',
    label: 'Onboarding / Drip',
    utmSource: 'lifecycle',
    utmMedium: 'email',
    utmContent: 'onboarding',
  },

  // More Organic Channels
  {
    id: 'more-linkedin-post',
    group: 'more',
    label: 'LinkedIn Post',
    utmSource: 'linkedin',
    utmMedium: 'social',
    utmContent: 'post',
  },
  {
    id: 'more-linkedin-bio',
    group: 'more',
    label: 'LinkedIn Bio',
    utmSource: 'linkedin',
    utmMedium: 'social',
    utmContent: 'bio',
  },
  {
    id: 'more-producthunt',
    group: 'more',
    label: 'Product Hunt Launch',
    utmSource: 'producthunt',
    utmMedium: 'community',
    utmContent: 'launch',
  },
  {
    id: 'more-indiehackers',
    group: 'more',
    label: 'Indie Hackers Post',
    utmSource: 'indiehackers',
    utmMedium: 'community',
    utmContent: 'post',
  },
];

export const GROUP_META: Record<
  ChannelGroupId,
  {
    title: string;
    shortLabel: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  reddit: {
    title: 'Reddit Subreddits',
    shortLabel: 'Reddit',
    badgeClass:
      'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800/60',
    dotClass: 'bg-orange-500',
  },
  x: {
    title: 'X (Twitter)',
    shortLabel: 'X',
    badgeClass:
      'bg-zinc-100 text-zinc-800 border-zinc-300 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700',
    dotClass: 'bg-zinc-800 dark:bg-zinc-200',
  },
  hackernews: {
    title: 'Hacker News',
    shortLabel: 'HN',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    dotClass: 'bg-amber-500',
  },
  email: {
    title: 'Email',
    shortLabel: 'Email',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    dotClass: 'bg-emerald-500',
  },
  more: {
    title: 'More Organic Channels',
    shortLabel: 'Other',
    badgeClass:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
    dotClass: 'bg-sky-500',
  },
  custom: {
    title: 'Custom Channels',
    shortLabel: 'Custom',
    badgeClass:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60',
    dotClass: 'bg-indigo-500',
  },
};

export const DEFAULT_OPTIONS: SanitizeOptions = {
  separator: '-',
  lowercase: true,
  xSource: 'x',
  redditMedium: 'social',
  existingUtmPolicy: 'overwrite',
  includeRedditCommentVariant: false,
};

export function createInitialToolState(): ToolState {
  return {
    destinationUrl: '',
    campaign: '',
    globalTerm: '',
    selectedPresetIds: CHANNEL_PRESETS.filter((p) => p.defaultSelected).map((p) => p.id),
    customSubreddits: [],
    customXPlacements: [],
    customRows: [],
    rowOverrides: {},
    options: { ...DEFAULT_OPTIONS },
  };
}

export function createExampleToolState(): ToolState {
  return {
    destinationUrl: 'https://launchflow.dev/?ref=launch#pricing',
    campaign: 'V2 Launch Week!',
    globalTerm: '',
    selectedPresetIds: [
      'reddit-saas',
      'reddit-indiehackers',
      'reddit-sideproject',
      'x-thread',
      'x-reply',
      'x-bio',
      'hn-show',
      'email-newsletter',
    ],
    customSubreddits: [
      {
        slug: 'nextjs',
        display: 'r/nextjs',
        selected: true,
      },
    ],
    customXPlacements: [],
    customRows: [],
    rowOverrides: {},
    options: { ...DEFAULT_OPTIONS },
  };
}
