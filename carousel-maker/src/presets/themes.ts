/**
 * @module presets/themes
 *
 * Curated typography pairings, editorial color/texture themes, and deterministic
 * browser font-hydration helpers for Canvas 2D rendering.
 *
 * Role in app pipeline:
 * - Provides `FONT_PAIRINGS` and `EDITORIAL_THEMES` consumed by Brand Kit editors,
 *   `templates/registry.ts`, `engine/slideRenderer.ts`, and `engine/exporter.ts`.
 * - Ensures Google Fonts and user-uploaded `FontFace` binaries finish loading prior
 *   to `ctx.measureText` / `ctx.fillText` calls via `ensureFontPairingReady`.
 *
 * Inputs / Outputs:
 * - Pure lookup helpers (`getFontPairing`, `getThemePreset`) and async DOM/CSS font
 *   preloader (`ensureFontPairingReady`).
 *
 * Critical invariants & gotchas:
 * - Unlike DOM HTML elements, Canvas 2D does not repaint automatically once a webfont
 *   arrives and will silently measure/draw with fallback fonts if invoked early.
 * - `ensureFontPairingReady` guards against Node/Vitest SSR (`typeof document === 'undefined'`),
 *   deduplicates `<link>` injections via `loadedHrefSet`, and bounds network waits to
 *   1500ms via `Promise.race` so offline exports never hang.
 */

import type {
  EditorialThemePreset,
  FontPairing,
  FontPairingId,
} from '../types/carousel';

/**
 * Curated heading + body font stacks backed by Google Fonts stylesheets and OS fallbacks.
 */
export const FONT_PAIRINGS: FontPairing[] = [
  {
    id: 'jakarta-inter',
    label: 'Plus Jakarta Sans + Inter',
    headingFont: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
    bodyFont: 'Inter, system-ui, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap',
  },
  {
    id: 'dmserif-inter',
    label: 'DM Serif Display + Inter',
    headingFont: '"DM Serif Display", Georgia, serif',
    bodyFont: 'Inter, system-ui, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Inter:wght@400;500;600;700&display=swap',
  },
  {
    id: 'space-inter',
    label: 'Space Grotesk + Inter',
    headingFont: '"Space Grotesk", Inter, system-ui, sans-serif',
    bodyFont: 'Inter, system-ui, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap',
  },
  {
    id: 'outfit-jakarta',
    label: 'Outfit + Plus Jakarta Sans',
    headingFont: 'Outfit, Inter, system-ui, sans-serif',
    bodyFont: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=Outfit:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
  },
  {
    id: 'instrument-inter',
    label: 'Instrument Serif + Inter',
    headingFont: '"Instrument Serif", Georgia, serif',
    bodyFont: 'Inter, system-ui, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=Instrument+Serif&family=Inter:wght@400;500;600;700&display=swap',
  },
  {
    id: 'mono-inter',
    label: 'JetBrains Mono + Inter',
    headingFont: '"JetBrains Mono", ui-monospace, monospace',
    bodyFont: 'Inter, system-ui, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@600;700;800&display=swap',
  },
  {
    id: 'playfair-sourcesans',
    label: 'Playfair Display + Source Sans 3',
    headingFont: '"Playfair Display", Georgia, serif',
    bodyFont: '"Source Sans 3", system-ui, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700;800&family=Source+Sans+3:wght@400;600;700&display=swap',
  },
];

/**
 * Curated palette + texture + typography combinations for Brand Kits.
 * All hex colors are `#RRGGBB` strings compatible with WCAG luminance checks in `engine/contrast.ts`.
 */
export const EDITORIAL_THEMES: EditorialThemePreset[] = [
  {
    id: 'warm-paper',
    name: 'Warm Paper',
    backgroundColor: '#F7F4EE',
    surfaceColor: '#FFFFFF',
    textColor: '#18181B',
    accentColor: '#C2410C',
    texture: 'paper-grain',
    fontPairingId: 'dmserif-inter',
    emphasisStyle: 'accent-text',
  },
  {
    id: 'clean-midnight',
    name: 'Clean Midnight',
    backgroundColor: '#0B1020',
    surfaceColor: '#131A2E',
    textColor: '#F8FAFC',
    accentColor: '#38BDF8',
    texture: 'radial-glow',
    fontPairingId: 'jakarta-inter',
    emphasisStyle: 'accent-text',
  },
  {
    id: 'studio-magazine',
    name: 'Studio Magazine',
    backgroundColor: '#FFFFFF',
    surfaceColor: '#F3F4F6',
    textColor: '#111827',
    accentColor: '#4F46E5',
    texture: 'dots',
    fontPairingId: 'playfair-sourcesans',
    emphasisStyle: 'highlighter-pill',
  },
  {
    id: 'editorial-noir',
    name: 'Editorial Noir',
    backgroundColor: '#09090B',
    surfaceColor: '#18181B',
    textColor: '#FAFAFA',
    accentColor: '#F59E0B',
    texture: 'corner-accent',
    fontPairingId: 'instrument-inter',
    emphasisStyle: 'accent-text',
  },
  {
    id: 'sage-ledger',
    name: 'Sage Ledger',
    backgroundColor: '#F1F5F2',
    surfaceColor: '#FFFFFF',
    textColor: '#14261C',
    accentColor: '#047857',
    texture: 'grid-lines',
    fontPairingId: 'space-inter',
    emphasisStyle: 'highlighter-pill',
  },
  {
    id: 'swiss-grid',
    name: 'Swiss Grid',
    backgroundColor: '#F5F5F4',
    surfaceColor: '#FFFFFF',
    textColor: '#171717',
    accentColor: '#DC2626',
    texture: 'grid-lines',
    fontPairingId: 'outfit-jakarta',
    emphasisStyle: 'accent-text',
  },
  {
    id: 'cobalt-terminal',
    name: 'Cobalt Terminal',
    backgroundColor: '#0A192F',
    surfaceColor: '#112240',
    textColor: '#E6F1FF',
    accentColor: '#22D3EE',
    texture: 'dots',
    fontPairingId: 'mono-inter',
    emphasisStyle: 'accent-text',
  },
  {
    id: 'sandstone',
    name: 'Sandstone',
    backgroundColor: '#F3ECE2',
    surfaceColor: '#FCF9F4',
    textColor: '#292018',
    accentColor: '#9A3412',
    texture: 'paper-grain',
    fontPairingId: 'playfair-sourcesans',
    emphasisStyle: 'accent-text',
  },
  {
    id: 'mint-saas',
    name: 'Mint SaaS',
    backgroundColor: '#06201B',
    surfaceColor: '#0C2D26',
    textColor: '#ECFDF5',
    accentColor: '#34D399',
    texture: 'radial-glow',
    fontPairingId: 'jakarta-inter',
    emphasisStyle: 'accent-text',
  },
  {
    id: 'sepia-ink',
    name: 'Sepia Ink',
    backgroundColor: '#FBF7EC',
    surfaceColor: '#F3EAD5',
    textColor: '#2C2217',
    accentColor: '#7C2D12',
    texture: 'corner-accent',
    fontPairingId: 'dmserif-inter',
    emphasisStyle: 'highlighter-pill',
  },
  {
    id: 'nordic-slate',
    name: 'Nordic Slate',
    backgroundColor: '#111827',
    surfaceColor: '#1F2937',
    textColor: '#F9FAFB',
    accentColor: '#818CF8',
    texture: 'grid-lines',
    fontPairingId: 'space-inter',
    emphasisStyle: 'accent-text',
  },
  {
    id: 'sunset-mono',
    name: 'Sunset Mono',
    backgroundColor: '#1F122B',
    surfaceColor: '#2E1A40',
    textColor: '#FAF5FF',
    accentColor: '#FB923C',
    texture: 'radial-glow',
    fontPairingId: 'outfit-jakarta',
    emphasisStyle: 'accent-text',
  },
];

/**
 * Resolves a `FontPairing` by ID, defaulting to `FONT_PAIRINGS[0]` (`jakarta-inter`) if unknown.
 */
export function getFontPairing(id: FontPairingId): FontPairing {
  return FONT_PAIRINGS.find((p) => p.id === id) ?? FONT_PAIRINGS[0]!;
}

/**
 * Resolves an `EditorialThemePreset` by ID, defaulting to `EDITORIAL_THEMES[0]` (`warm-paper`) if unknown.
 */
export function getThemePreset(id: string): EditorialThemePreset {
  return EDITORIAL_THEMES.find((t) => t.id === id) ?? EDITORIAL_THEMES[0]!;
}

/** Tracks Google Fonts stylesheet URLs already injected during the current page session. */
const loadedHrefSet = new Set<string>();

/**
 * Injects Google Fonts stylesheet and awaits `document.fonts.ready` + explicit weight loads
 * so Safari, Firefox, and Chrome never fall back to Arial on first Canvas render/export.
 */
export async function ensureFontPairingReady(
  pairingId: FontPairingId,
  customFonts: Array<{ name: string; dataUrl: string }> = []
): Promise<void> {
  // No-op safely when running inside Node/Vitest environments without DOM FontFace support
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const pairing = getFontPairing(pairingId);

  // Inject the pairing's Google Fonts stylesheet once per unique href
  if (pairing.googleFontsHref && !loadedHrefSet.has(pairing.googleFontsHref)) {
    const existing = document.querySelector(`link[href="${pairing.googleFontsHref}"]`);
    if (!existing) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = pairing.googleFontsHref;
      link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
    }
    loadedHrefSet.add(pairing.googleFontsHref);
  }

  // Register any user-uploaded custom font data URLs into `document.fonts` before measurement
  for (const cf of customFonts) {
    if (!cf?.name || !cf?.dataUrl) continue;
    const alreadyLoaded = Array.from(document.fonts).some((f) => f.family === cf.name);
    if (!alreadyLoaded) {
      try {
        const face = new FontFace(cf.name, `url(${cf.dataUrl})`);
        const loaded = await face.load();
        document.fonts.add(loaded);
      } catch {
        // Fallback gracefully to pairing font if corrupt upload
      }
    }
  }

  // Explicitly trigger weight-specific face downloads (700 heading / 500 body) and race
  // against a 1500ms timeout so offline/blocked Google Fonts never stall canvas exports
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load(`700 48px ${pairing.headingFont}`),
        document.fonts.load(`500 28px ${pairing.bodyFont}`),
        document.fonts.ready,
      ]),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
  } catch {
    // Non-fatal offline timeout
  }
}
