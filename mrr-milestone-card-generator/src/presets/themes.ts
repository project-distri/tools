/**
 * @module presets/themes
 * Declarative Canvas 2D Visual Theme Registry (WCAG High-Contrast Palettes + Chrome Tokens).
 *
 * Architectural Role:
 * - Decouples card aesthetics (`bgStart/bgEnd`, card `surface`, `surfaceBorder`, `textPrimary`,
 *   `textMuted`, `accent`, positive/negative delta badges, font stacks) from milestone copy & data.
 * - Matches and expands on the 5 recommended aesthetics from research: Midnight Obsidian,
 *   Stripe Blurple, Clean Paper, Terminal Green, Glass Gradient, and Sunset Copper.
 */
import type { CardThemeSpec, ThemeId } from '../types/card';

/** Ordered list of selectable visual themes rendered in the Brand & Style tab. */
export const CARD_THEMES: CardThemeSpec[] = [
  {
    id: 'midnight-obsidian',
    name: 'Midnight Obsidian',
    tagline: 'Deep obsidian canvas · indigo accent',
    isDark: true,
    bgStart: '#07080D',
    bgEnd: '#0F1322',
    surface: '#111420',
    surfaceBorder: 'rgba(148, 163, 184, 0.16)',
    textPrimary: '#F8FAFC',
    textMuted: '#94A3B8',
    accent: '#6366F1',
    accentSecondary: '#10B981',
    positiveBg: 'rgba(16, 185, 129, 0.16)',
    positiveText: '#34D399',
    negativeBg: 'rgba(244, 63, 94, 0.16)',
    negativeText: '#FB7185',
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    monoFontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: 'stripe-blurple',
    name: 'Stripe Blurple',
    tagline: 'Executive slate indigo · violet glow',
    isDark: true,
    bgStart: '#0A0D1C',
    bgEnd: '#1E1B4B',
    surface: '#131733',
    surfaceBorder: 'rgba(165, 180, 252, 0.22)',
    textPrimary: '#FFFFFF',
    textMuted: '#A5B4FC',
    accent: '#818CF8',
    accentSecondary: '#38BDF8',
    positiveBg: 'rgba(52, 211, 153, 0.18)',
    positiveText: '#6EE7B7',
    negativeBg: 'rgba(251, 113, 133, 0.18)',
    negativeText: '#FDA4AF',
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    monoFontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: 'clean-paper',
    name: 'Clean Paper',
    tagline: 'Editorial daylight cream · ink contrast',
    isDark: false,
    bgStart: '#F4F4F0',
    bgEnd: '#EAEAE4',
    surface: '#FFFFFF',
    surfaceBorder: '#D4D4CE',
    textPrimary: '#09090B',
    textMuted: '#52525B',
    accent: '#4F46E5',
    accentSecondary: '#059669',
    positiveBg: 'rgba(16, 185, 129, 0.14)',
    positiveText: '#047857',
    negativeBg: 'rgba(225, 29, 72, 0.12)',
    negativeText: '#BE123C',
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    monoFontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: 'terminal-green',
    name: 'Terminal Green',
    tagline: 'Phosphor matrix · builder telemetry',
    isDark: true,
    bgStart: '#030806',
    bgEnd: '#071912',
    surface: '#0A1611',
    surfaceBorder: 'rgba(52, 211, 153, 0.24)',
    textPrimary: '#ECFDF5',
    textMuted: '#6EE7B7',
    accent: '#10B981',
    accentSecondary: '#34D399',
    positiveBg: 'rgba(16, 185, 129, 0.2)',
    positiveText: '#34D399',
    negativeBg: 'rgba(244, 63, 94, 0.18)',
    negativeText: '#FDA4AF',
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    monoFontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: 'glass-gradient',
    name: 'Glass Gradient',
    tagline: 'Luminous azure gradient · frost card',
    isDark: true,
    bgStart: '#0C1427',
    bgEnd: '#102A43',
    surface: 'rgba(255, 255, 255, 0.08)',
    surfaceBorder: 'rgba(255, 255, 255, 0.22)',
    textPrimary: '#F8FAFC',
    textMuted: '#CBD5E1',
    accent: '#38BDF8',
    accentSecondary: '#818CF8',
    positiveBg: 'rgba(16, 185, 129, 0.22)',
    positiveText: '#6EE7B7',
    negativeBg: 'rgba(244, 63, 94, 0.2)',
    negativeText: '#FDA4AF',
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    monoFontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: 'sunset-copper',
    name: 'Sunset Copper',
    tagline: 'Warm obsidian ember · amber gold',
    isDark: true,
    bgStart: '#140C08',
    bgEnd: '#27150E',
    surface: '#1D120D',
    surfaceBorder: 'rgba(245, 158, 11, 0.24)',
    textPrimary: '#FFFBEB',
    textMuted: '#D6B89C',
    accent: '#F59E0B',
    accentSecondary: '#FB7185',
    positiveBg: 'rgba(16, 185, 129, 0.18)',
    positiveText: '#34D399',
    negativeBg: 'rgba(244, 63, 94, 0.18)',
    negativeText: '#FB7185',
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    monoFontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
];

/** Resolves a theme by ID with a safe fallback to `midnight-obsidian` and optional accent override. */
export function resolveCardTheme(themeId: ThemeId, customAccentHex?: string): CardThemeSpec {
  const base = CARD_THEMES.find((t) => t.id === themeId) ?? CARD_THEMES[0]!;
  if (customAccentHex && /^#[0-9a-f]{6}$/i.test(customAccentHex.trim())) {
    return { ...base, accent: customAccentHex.trim() };
  }
  return base;
}
