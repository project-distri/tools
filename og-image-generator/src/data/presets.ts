import type { CardTemplate, ColorPalettePreset, SocialCardToolState } from '../types/socialCard';

export const TEMPLATE_OPTIONS: Array<{ id: CardTemplate; name: string; hint: string }> = [
  { id: 'minimal', name: 'Minimal', hint: 'Clean SaaS hero' },
  { id: 'split', name: 'Split', hint: 'Copy + visual card' },
  { id: 'framed', name: 'Framed', hint: 'Card inside gradient' },
  { id: 'terminal', name: 'Terminal', hint: 'Dev bar + grid feel' },
  { id: 'editorial', name: 'Editorial', hint: 'Centered bold type' },
];

export const COLOR_PALETTES: ColorPalettePreset[] = [
  {
    id: 'midnight-indigo',
    name: 'Midnight Indigo',
    backgroundMode: 'gradient',
    bgColor1: '#0f172a',
    bgColor2: '#1e1b4b',
    accentColor: '#6366f1',
    textColor: '#f8fafc',
  },
  {
    id: 'clean-paper',
    name: 'Clean Paper',
    backgroundMode: 'gradient',
    bgColor1: '#ffffff',
    bgColor2: '#f1f5f9',
    accentColor: '#4f46e5',
    textColor: '#09090b',
  },
  {
    id: 'emerald-saas',
    name: 'Emerald SaaS',
    backgroundMode: 'gradient',
    bgColor1: '#022c22',
    bgColor2: '#064e3b',
    accentColor: '#10b981',
    textColor: '#ecfdf5',
  },
  {
    id: 'vercel-noir',
    name: 'Noir Slate',
    backgroundMode: 'radial',
    bgColor1: '#09090b',
    bgColor2: '#18181b',
    accentColor: '#3b82f6',
    textColor: '#fafafa',
  },
  {
    id: 'sunset-coral',
    name: 'Sunset Ember',
    backgroundMode: 'gradient',
    bgColor1: '#2e1065',
    bgColor2: '#7c2d12',
    accentColor: '#fb923c',
    textColor: '#fff7ed',
  },
  {
    id: 'mint-cream',
    name: 'Mint Cream',
    backgroundMode: 'gradient',
    bgColor1: '#ecfdf5',
    bgColor2: '#f0fdfa',
    accentColor: '#059669',
    textColor: '#064e3b',
  },
  {
    id: 'linear-violet',
    name: 'Violet Glow',
    backgroundMode: 'radial',
    bgColor1: '#18181b',
    bgColor2: '#312e81',
    accentColor: '#a855f7',
    textColor: '#f4f4f5',
  },
  {
    id: 'warm-editorial',
    name: 'Warm Ivory',
    backgroundMode: 'solid',
    bgColor1: '#fafaf9',
    bgColor2: '#f5f5f4',
    accentColor: '#ea580c',
    textColor: '#1c1917',
  },
];

export function createInitialToolState(): SocialCardToolState {
  return {
    card: {
      badge: 'v2.0 Launch',
      headline: 'Turn organic posts into measurable Stripe MRR.',
      subtext:
        'Connect Reddit, X, and Show HN launches directly to user signups and paying customers.',
      footerBrand: 'distridash.com',
      template: 'minimal',
      backgroundMode: 'gradient',
      bgColor1: '#0f172a',
      bgColor2: '#1e1b4b',
      accentColor: '#6366f1',
      textColor: '#f8fafc',
      pattern: 'dots',
      fontStyle: 'sans',
      logoMode: 'sample',
      uploadedLogoDataUrl: '',
      logoRadius: 'rounded',
      logoSize: 'md',
      logoBackdrop: false,
    },
    meta: {
      pageUrl: 'https://distridash.com',
      siteName: 'DistriDash',
      imageUrl: 'https://distridash.com/og-image.png',
      imageAlt: '',
      twitterHandle: '@distridash',
      downloadFilename: 'og-image',
    },
  };
}

export function createExampleToolState(): SocialCardToolState {
  return {
    card: {
      badge: 'Show HN · Open Beta',
      headline: 'Stop guessing which launch post made money.',
      subtext:
        'Post-level attribution across Reddit, X threads, and Hacker News without messy spreadsheets.',
      footerBrand: 'distridash.com/launch',
      template: 'split',
      backgroundMode: 'gradient',
      bgColor1: '#022c22',
      bgColor2: '#064e3b',
      accentColor: '#10b981',
      textColor: '#ecfdf5',
      pattern: 'grid',
      fontStyle: 'sans',
      logoMode: 'sample',
      uploadedLogoDataUrl: '',
      logoRadius: 'rounded',
      logoSize: 'md',
      logoBackdrop: false,
    },
    meta: {
      pageUrl: 'https://distridash.com/launch',
      siteName: 'DistriDash',
      imageUrl: 'https://distridash.com/og-image.png',
      imageAlt: 'DistriDash post-to-MRR attribution social card',
      twitterHandle: '@distridash',
      downloadFilename: 'distridash-launch-og',
    },
  };
}
