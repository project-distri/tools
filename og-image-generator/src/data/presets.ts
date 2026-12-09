import type { CardTemplate, ColorPalettePreset, SocialCardToolState } from '../types/socialCard';

export const TEMPLATE_OPTIONS: Array<{ id: CardTemplate; name: string; hint: string }> = [
  { id: 'minimal', name: 'Minimal', hint: 'Clean hero' },
  { id: 'split', name: 'Split', hint: 'Two-column' },
  { id: 'framed', name: 'Framed', hint: 'Card frame' },
  { id: 'terminal', name: 'Terminal', hint: 'Accent rail' },
  { id: 'editorial', name: 'Editorial', hint: 'Centered' },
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
    name: 'Emerald Forest',
    backgroundMode: 'gradient',
    bgColor1: '#022c22',
    bgColor2: '#064e3b',
    accentColor: '#10b981',
    textColor: '#ecfdf5',
  },
  {
    id: 'vercel-noir',
    name: 'Obsidian Blue',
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
    name: 'Mint Breeze',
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
      badge: '',
      headline: '',
      subtext: '',
      footerBrand: '',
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
      pageUrl: '',
      siteName: '',
      imageUrl: '',
      imageAlt: '',
      twitterHandle: '',
      downloadFilename: 'og-image',
    },
  };
}

export function createExampleToolState(): SocialCardToolState {
  return {
    card: {
      badge: 'v2.0 Launch',
      headline: 'Ship customer updates in minutes, not Fridays.',
      subtext:
        'Turn pull requests into clean changelogs, release notes, and social announcements automatically.',
      footerBrand: 'launchflow.dev',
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
      pageUrl: 'https://launchflow.dev',
      siteName: 'LaunchFlow',
      imageUrl: 'https://launchflow.dev/og-image.png',
      imageAlt: 'LaunchFlow v2.0 product update social card',
      twitterHandle: '@launchflow',
      downloadFilename: 'launchflow-og-image',
    },
  };
}
