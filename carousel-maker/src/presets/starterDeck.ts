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
    indexLabel: '01',
    headline: 'Your Clear Takeaway',
    body: 'Keep each slide focused on **one crisp idea** using 30–50 words so mobile readers swipe cleanly.',
    statValue: '3.7×',
    statAttribution: '2026 Engagement Benchmark',
    mythLabel: 'Most Creators Do This',
    mythText: 'Spend 45 minutes nudging boxes manually in Canva and get blurry exports.',
    factLabel: 'What Works Better',
    factText: 'Write in Markdown first, apply locked Brand Kits, and export **crisp 2× PDFs** in 60 seconds.',
    quoteAuthor: 'Indie SaaS Playbook',
    checklistItems: [
      'Hook in <= 8 words on Slide 1',
      'One core idea per slide (30–50 words)',
      'Minimum 24px body + 4.5:1 contrast',
      'End with a single trackable CTA + QR',
    ],
    imageDataUrl: null,
    imageCaption: 'Product UI or data proof screenshot',
    spanNextSlide: false,
    ctaButtonText: 'Save + Follow for Weekly Teardowns',
    ctaUrl: 'https://example.com',
    ctaShowQr: true,
    trackWithDistriDash: false,
    ...partial,
  };
}

export function createDefaultBrandKit(): BrandKit {
  return {
    id: 'kit-default',
    name: 'Personal Creator Kit',
    avatarDataUrl: null,
    displayName: 'Alex Rivera',
    handle: '@alexbuilds',
    website: 'example.com',
    bio: 'Bootstrapping B2B SaaS · Weekly teardown carousels',
    showAuthorHeader: true,
    showAuthorFooter: true,
    backgroundColor: '#0B1020',
    surfaceColor: '#131A2E',
    textColor: '#F8FAFC',
    accentColor: '#38BDF8',
    emphasisStyle: 'accent-text',
    texture: 'radial-glow',
    fontPairingId: 'jakarta-inter',
    customHeadingFont: null,
    customBodyFont: null,
  };
}

export function createStarterSlides(): SlideItem[] {
  return [
    createEmptySlide('slide-1', {
      archetype: 'cover-hook',
      eyebrow: 'B2B GROWTH PLAYBOOK',
      headline: 'How **8-Slide Carousels** Win 6.8× More Reach',
      body: 'Stop wrestling alignment boxes for 60 minutes. Write your outline once and export sharp LinkedIn PDFs cleanly.',
    }),
    createEmptySlide('slide-2', {
      archetype: 'classic-point',
      indexLabel: '01',
      eyebrow: 'THE PROBLEM',
      headline: 'Freeform Tools Tax Your Consistency',
      body: 'Spending 45 minutes fixing fonts across 10 slides makes solo founders quit by week three. **Structure beats decoration.**',
    }),
    createEmptySlide('slide-3', {
      archetype: 'big-stat',
      eyebrow: 'EMPIRICAL BENCHMARK',
      statValue: '21.8%',
      headline: 'Carousels Lead Every Organic Format',
      body: 'Native LinkedIn PDF documents hold **18–32 seconds** of active dwell time versus 8–14 seconds for plain text posts.',
      statAttribution: 'Source: 2026 Multi-Platform Engagement Study (52M+ posts)',
    }),
    createEmptySlide('slide-4', {
      archetype: 'myth-vs-fact',
      eyebrow: 'COMPARE APPROACHES',
      headline: 'Why Constrained Slides Convert Better',
      mythLabel: 'Old Manual Loop',
      mythText: 'Blank canvas -> tiny 14px text -> pixelated export -> gated behind a $29 watermark wall.',
      factLabel: 'Text-First Workflow',
      factText: 'Paste Markdown outline -> **locked safe zones** -> crisp 2160×2700 export with zero watermarks.',
    }),
    createEmptySlide('slide-5', {
      archetype: 'classic-point',
      indexLabel: '04',
      eyebrow: 'MOBILE LEGIBILITY',
      headline: 'Respect Safe Zones & 24px Floor',
      body: 'Keep top & bottom 80px clear for LinkedIn mobile controls and enforce **>= 4.5:1 WCAG contrast** on every slide.',
    }),
    createEmptySlide('slide-6', {
      archetype: 'quote-callout',
      eyebrow: 'ALGORITHM SIGNAL',
      headline: 'Your reader stays because **every slide pays off** the hook.',
      body: 'Aim for **7–12 focused slides**. Enough depth to reward dwell time, tight enough to keep swipe completion high.',
      quoteAuthor: 'Slide-Count Sweet Spot Rule',
    }),
    createEmptySlide('slide-7', {
      archetype: 'checklist',
      eyebrow: 'PRE-PUBLISH CHECKLIST',
      headline: 'Ship Crisp Decks Every Time',
      checklistItems: [
        'Cover hook clear in <= 8 words',
        'Highlight key phrases using **bold accent**',
        'Toggle Safe Zones before exporting',
        'Include a specific **next step + QR** on Slide 8',
      ],
    }),
    createEmptySlide('slide-8', {
      archetype: 'cta-qr',
      eyebrow: 'YOUR NEXT STEP',
      headline: 'Turn Impressions Into **Tracked Signups**',
      body: 'Scan or visit the link below to bookmark this playbook and test your own outline free.',
      ctaButtonText: 'Try It Free — No Watermarks',
      ctaUrl: 'https://example.com',
      ctaShowQr: true,
    }),
  ];
}

export function createInitialDeck(): CarouselDeck {
  const slides = createStarterSlides();
  return {
    id: 'deck-starter',
    title: 'How 8-Slide Carousels Win 6.8x More Reach',
    platformId: 'linkedin-4x5',
    zipImageFormat: 'jpeg',
    showSafeZones: false,
    showMockPlatformUi: false,
    showProgressBar: true,
    showSwipeCue: true,
    autoFitText: true,
    brandKitId: 'kit-default',
    themePresetId: 'clean-midnight',
    slides,
    activeSlideId: slides[0]!.id,
    captionText:
      'Most founders quit posting carousels by week 3—not because they lack ideas, but because nudging boxes takes an hour per post.\n\nSwipe through the 8-slide structure we use to publish crisp PDFs in under 5 minutes.\n\nWhich slide format performs best in your feed?',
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
CTA: https://example.com`;

export const SAMPLE_CSV_OUTLINE = `archetype,eyebrow,headline,body
cover-hook,B2B GROWTH,7 **Markdown** Shortcuts for Fast Carousels,Turn raw founder notes into crisp PDF decks in seconds.
classic-point,STEP 01,Lead With a Specific Promise,Cut throat-clearing intros and state the tangible **outcome** on Slide 1.
big-stat,2026 DATA,6.8× Higher Engagement Than Text,Carousels reward longer dwell times on mobile feeds without video overhead.
checklist,RECAP,Pre-Flight Checklist,- [ ] Check 4.5:1 contrast\\n- [ ] Verify 80px safe zones\\n- [ ] Add CTA QR
cta-qr,GET STARTED,Build Yours Free in 60s,Export unlimited watermark-free PDFs at zero cost.`;
