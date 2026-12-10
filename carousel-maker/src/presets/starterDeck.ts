import type { BrandKit, CarouselDeck, SlideItem } from '../types/carousel';

export function createEmptySlide(
  id: string,
  partial: Partial<SlideItem> = {}
): SlideItem {
  return {
    id,
    archetype: 'classic-point',
    hidden: false,
    eyebrow: '',
    indexLabel: '',
    headline: '',
    body: '',
    statValue: '',
    statAttribution: '',
    mythLabel: '',
    mythText: '',
    factLabel: '',
    factText: '',
    quoteAuthor: '',
    checklistItems: ['', '', ''],
    imageDataUrl: null,
    imageCaption: '',
    spanNextSlide: false,
    ctaButtonText: '',
    ctaUrl: '',
    ctaShowQr: true,
    trackWithDistriDash: false,
    ...partial,
  };
}

export function createDefaultBrandKit(): BrandKit {
  return {
    id: 'kit-default',
    name: 'My Brand Kit',
    avatarDataUrl: null,
    displayName: '',
    handle: '',
    website: '',
    bio: '',
    showAuthorHeader: true,
    showAuthorFooter: true,
    backgroundColor: '#FAFAFA',
    surfaceColor: '#FFFFFF',
    textColor: '#09090B',
    accentColor: '#4F46E5',
    emphasisStyle: 'highlighter-pill',
    texture: 'solid',
    fontPairingId: 'instrument-inter',
    customHeadingFont: null,
    customBodyFont: null,
  };
}

/**
 * Clean blank-input starter workspace (no annoying prefilled text to delete).
 * Canvas softly previews layout guides while empty; typing or clicking "Try Example" fills live slides.
 */
export function createStarterSlides(): SlideItem[] {
  return [
    createEmptySlide('slide-1', { archetype: 'cover-hook' }),
    createEmptySlide('slide-2', { archetype: 'classic-point' }),
    createEmptySlide('slide-3', { archetype: 'classic-point' }),
    createEmptySlide('slide-4', { archetype: 'checklist' }),
    createEmptySlide('slide-5', { archetype: 'cta-qr', ctaShowQr: true }),
  ];
}

export function createInitialDeck(): CarouselDeck {
  const slides = createStarterSlides();
  return {
    id: 'deck-default',
    title: '',
    platformId: 'linkedin-4x5',
    zipImageFormat: 'jpeg',
    showSafeZones: false,
    showMockPlatformUi: false,
    showProgressBar: true,
    showSwipeCue: true,
    autoFitText: true,
    brandKitId: 'kit-default',
    templateId: 'minimal-essay',
    slides,
    activeSlideId: slides[0]!.id,
    captionText: '',
  };
}

/**
 * Loaded on demand when clicking "Try Example" (matches distridash.com example pattern across all tools).
 */
export function createExampleDeckAndBrand(): {
  slides: SlideItem[];
  title: string;
  captionText: string;
  brandPatch: Partial<BrandKit>;
} {
  const slides: SlideItem[] = [
    createEmptySlide('ex-1', {
      archetype: 'cover-hook',
      eyebrow: 'B2B GROWTH PLAYBOOK',
      headline: 'How **8-Slide Carousels** Win 6.8× More Reach',
      body: 'Stop wrestling manual boxes for an hour. Write your outline once and publish sharp LinkedIn PDFs cleanly.',
    }),
    createEmptySlide('ex-2', {
      archetype: 'classic-point',
      indexLabel: '01',
      eyebrow: 'THE BOTTLENECK',
      headline: 'Manual Layout Alignment Kills Consistency',
      body: 'Spending 45 minutes fixing spacing across slides makes founders quit by week three. **Structure beats decoration.**',
    }),
    createEmptySlide('ex-3', {
      archetype: 'big-stat',
      eyebrow: '2026 BENCHMARK',
      statValue: '21.8%',
      headline: 'Carousels Lead Every Organic Format',
      body: 'Native LinkedIn PDFs earn **18–32 seconds** of dwell time versus 8–14 seconds for standard text updates.',
      statAttribution: 'Multi-Platform Engagement Study (52M+ posts)',
    }),
    createEmptySlide('ex-4', {
      archetype: 'myth-vs-fact',
      eyebrow: 'WORKFLOW SHIFT',
      headline: 'Why Constrained Slides Convert Better',
      mythLabel: 'Old Manual Loop',
      mythText: 'Blank canvas -> tiny 14px text -> pixelated export -> gated behind watermarks.',
      factLabel: 'Text-First Studio',
      factText: 'Paste Markdown outline -> **locked safe zones** -> crisp 2160×2700 export with zero watermarks.',
    }),
    createEmptySlide('ex-5', {
      archetype: 'classic-point',
      indexLabel: '04',
      eyebrow: 'ATTRIBUTION GAP',
      headline: 'Swipes Alone Do Not Show Revenue',
      body: 'Most founders celebrate high impressions without knowing **which carousel drove trial signups and MRR.**',
    }),
    createEmptySlide('ex-6', {
      archetype: 'quote-callout',
      eyebrow: 'ALGORITHM SIGNAL',
      headline: 'Your reader stays because **every slide pays off** the hook.',
      body: 'Aim for **7–12 focused slides**—enough depth for dwell time, tight enough to keep swipe completion high.',
      quoteAuthor: 'DistriDash Growth Notes',
    }),
    createEmptySlide('ex-7', {
      archetype: 'checklist',
      eyebrow: 'PRE-PUBLISH CHECKLIST',
      headline: 'Ship Crisp Decks Every Time',
      checklistItems: [
        'Keep cover headline under **8 clear words**',
        'Verify 80px top/bottom **Safe Zones**',
        'Ensure WCAG contrast is **>= 4.5:1**',
        'Pair your CTA slide with a **tracked link & QR**',
      ],
    }),
    createEmptySlide('ex-8', {
      archetype: 'cta-qr',
      eyebrow: 'START TRACKING',
      headline: 'See Which Posts Drive **Real Signups & MRR**',
      body: 'Scan or visit DistriDash to connect every LinkedIn, X, and Reddit launch post directly to Stripe conversions.',
      ctaButtonText: 'Explore DistriDash →',
      ctaUrl: 'https://distridash.com',
      ctaShowQr: true,
      trackWithDistriDash: true,
    }),
  ];

  return {
    title: 'How 8-Slide Carousels Win 6.8x Reach',
    slides,
    captionText:
      'Most founders quit publishing carousels by week 3 because manual alignment eats 60+ minutes.\n\nHere is the exact 8-slide structure we use with DistriDash (https://distridash.com) to turn organic posts into tracked signups.',
    brandPatch: {
      displayName: 'DistriDash Team',
      handle: '@distridash',
      website: 'distridash.com',
      backgroundColor: '#0C0D12',
      surfaceColor: '#161822',
      textColor: '#F8FAFC',
      accentColor: '#38BDF8',
      texture: 'radial-glow',
      fontPairingId: 'jakarta-inter',
      emphasisStyle: 'accent-text',
    },
  };
}

export const BYO_AI_PROMPT_TEMPLATE = `Act as an expert B2B LinkedIn & X carousel copywriter.
Write a punchy 8-to-10-slide carousel about: [INSERT YOUR TOPIC OR PASTE DRAFT NOTES HERE]

Strict Formatting Rules:
1. Separate every slide with exact "---" on its own line.
2. Slide 1 MUST be a crisp hook with Headline <= 8 words and a 1-line sub-promise.
3. Every middle slide MUST contain ONLY 1 focused idea, a concise Headline (<= 7 words), and Body Copy of 25-40 words max.
4. Highlight 1-3 power words per slide using **bold** syntax.
5. Include at least one specific stat slide (include number like 3.7x) or checklist slide (- [ ] item).
6. Final slide MUST have a single clear CTA and placeholder URL.
7. Output ONLY Markdown inside a clean code block so I can paste it straight into my carousel studio.

Output Structure:
# [Slide 1 Cover Hook <= 8 Words]
[Sub-promise line]

---
# [01. Concise Point Headline]
[25-40 word body with **bold emphasis**]

---
# [Stat Metric: e.g. 21.8%]
[Short proof context and source]

---
# [Quick Checklist]
- [ ] First actionable step
- [ ] Second actionable step
- [ ] Third actionable step

---
# [Final CTA Headline]
[One clear reason to act now]
CTA: https://yourdomain.com`;

export const SAMPLE_CSV_OUTLINE = `archetype,eyebrow,headline,body
cover-hook,PLAYBOOK,7 **Markdown** Shortcuts for Carousels,Turn rough notes into crisp PDF decks in seconds.
classic-point,STEP 01,Lead With a Specific Promise,State the tangible **outcome** on Slide 1 instead of generic fluff.
big-stat,DATA,6.8× Higher Engagement Than Text,Carousels earn longer dwell times without video overhead.
checklist,RECAP,Pre-Flight Checklist,- [ ] Check 4.5:1 contrast\\n- [ ] Verify 80px safe zones\\n- [ ] Add CTA QR
cta-qr,NEXT STEP,Build Yours Free in 60s,Export unlimited watermark-free PDFs locally.`;
