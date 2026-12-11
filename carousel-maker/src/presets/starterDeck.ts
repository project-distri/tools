/**
 * @module presets/starterDeck
 *
 * Slide, BrandKit, and Deck factory helpers plus ready-to-use narrative blueprints
 * and prompt/CSV templates.
 *
 * Role in app pipeline:
 * - Supplies clean initial workspace state (`createInitialDeck`, `createDefaultBrandKit`)
 *   for `state/store.ts` and `state/persistence.ts`.
 * - Provides normalized slide instantiation (`createEmptySlide`) used by `engine/parsers.ts`
 *   when importing Markdown or CSV outlines.
 * - Powers on-demand "Try Example" showcase loading (`createExampleDeckAndBrand`), multi-slide
 *   structural blueprints (`DECK_BLUEPRINTS`), AI prompt copying (`BYO_AI_PROMPT_TEMPLATE`),
 *   and CSV import examples (`SAMPLE_CSV_OUTLINE`).
 *
 * Inputs / Outputs:
 * - Pure factory functions and static preset definitions.
 *
 * Critical invariants & gotchas:
 * - `createStarterSlides` intentionally leaves text strings blank so users start with
 *   uncluttered inputs; `renderSlideToCanvas` interprets empty slides as skeleton wireframes.
 * - `DECK_BLUEPRINTS[*].buildSlides` stamps `Date.now()` into slide IDs at call time so
 *   repeated blueprint applications never collide with existing React keys or active IDs.
 */

import type { BrandKit, CarouselDeck, SlideItem } from '../types/carousel';

/**
 * Constructs a fully initialized `SlideItem` with empty strings for every archetype field
 * and optional partial overrides. Defaults to `'classic-point'` with `ctaShowQr: true`.
 */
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

/**
 * Constructs the default neutral Brand Kit matching the `'minimal-essay'` starter aesthetic
 * (`#FAFAFA` paper, `#FFFFFF` card, `#09090B` ink, `#4F46E5` indigo accent).
 */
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

/**
 * Constructs the initial blank `CarouselDeck` configured for LinkedIn 4:5 PDF export,
 * `'minimal-essay'` template chrome, progress bar, swipe cue, and auto-fit text enabled.
 */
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
 * Loaded on demand when clicking "Try Example" (Distridash showcase deck).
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
      eyebrow: 'POST-TO-MRR ATTRIBUTION',
      headline: 'Turn Organic Posts Into **Stripe MRR**',
      body: 'Stop guessing which LinkedIn, X, Reddit, or Show HN posts drive signups. **DistriDash tracks clicks to paying customers.**',
    }),
    createEmptySlide('ex-2', {
      archetype: 'classic-point',
      indexLabel: '01',
      eyebrow: 'THE BLIND SPOT',
      headline: 'Vanity Likes Hide What Actually Sells',
      body: 'A viral thread feels great—until you realize your **paying trials came from one niche subreddit post** you almost skipped.',
    }),
    createEmptySlide('ex-3', {
      archetype: 'myth-vs-fact',
      eyebrow: 'ATTRIBUTION SHIFT',
      headline: 'Guesses vs Revenue-Backed Distribution',
      mythLabel: 'Blind Posting',
      mythText: 'Track raw clicks and impressions in spreadsheets while Stripe revenue sits disconnected.',
      factLabel: 'With DistriDash',
      factText: 'Tie every **UTM post, launch thread, and QR scan** straight to user signups and paid plans.',
    }),
    createEmptySlide('ex-4', {
      archetype: 'big-stat',
      eyebrow: 'FULL-FUNNEL VIEW',
      statValue: '1 Link',
      headline: 'From Organic Click to **Paid Subscription**',
      body: 'Standardize links per channel, preserve attribution across redirects, and spotlight top-converting communities automatically.',
      statAttribution: 'DistriDash Multi-Channel Attribution',
    }),
    createEmptySlide('ex-5', {
      archetype: 'classic-point',
      indexLabel: '02',
      eyebrow: 'CHANNEL CLARITY',
      headline: 'Compare X, LinkedIn, Reddit & Show HN',
      body: 'See which subreddits, threads, and launch carousels bring **high-intent signups** versus one-off bounce traffic.',
    }),
    createEmptySlide('ex-6', {
      archetype: 'quote-callout',
      eyebrow: 'FOUNDER WORKFLOW',
      headline: 'Double down on the **exact distribution channel** growing your MRR.',
      body: 'Distribution wins SaaS—when you can measure every organic post directly against real conversions.',
      quoteAuthor: 'distridash.com',
    }),
    createEmptySlide('ex-7', {
      archetype: 'checklist',
      eyebrow: 'HOW IT WORKS',
      headline: 'Connect Content to Revenue Fast',
      checklistItems: [
        'Tag links for **LinkedIn, X, Reddit & HN**',
        'Capture signups from **every organic click**',
        'Sync conversion events with **Stripe billing**',
        'Publish more where users **actually pay**',
      ],
    }),
    createEmptySlide('ex-8', {
      archetype: 'cta-qr',
      eyebrow: 'START TRACKING',
      headline: 'Track Your Next Launch on **DistriDash**',
      body: 'Scan the QR code or visit distridash.com to connect your LinkedIn, X, and Reddit posts directly to Stripe revenue.',
      ctaButtonText: 'Try DistriDash →',
      ctaUrl: 'https://distridash.com',
      ctaShowQr: true,
      trackWithDistriDash: true,
    }),
  ];

  return {
    title: 'Turn Organic Posts Into Stripe MRR',
    slides,
    captionText:
      'Publishing consistently on LinkedIn, X, and Reddit—but still guessing which posts actually drive Stripe signups?\n\nTry DistriDash (https://distridash.com) to trace every organic launch post, UTM link, and carousel QR straight to paying customers.',
    brandPatch: {
      displayName: 'DistriDash',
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

/**
 * Descriptor for a multi-slide narrative blueprint selectable from the Blueprint modal.
 */
export interface DeckBlueprint {
  /** Stable blueprint identifier. */
  id: string;
  /** Display title in the blueprint picker. */
  name: string;
  /** Short slide-count badge text (e.g., `'7 Slides'`). */
  badge: string;
  /** Summary of the slide-by-slide narrative arc. */
  description: string;
  /** Expected number of slides produced by `buildSlides`. */
  slidesCount: number;
  /**
   * Generates fresh slides for the blueprint.
   * @param prefillPrompts When `true`, populates editable starter prompts; when `false`, creates blank archetype shells.
   */
  buildSlides: (prefillPrompts: boolean) => SlideItem[];
}

/**
 * Built-in narrative carousel blueprints (Product Launch, How-To Playbook, Case Study).
 */
export const DECK_BLUEPRINTS: DeckBlueprint[] = [
  {
    id: 'product-launch',
    name: 'Product / Feature Launch',
    badge: '7 Slides',
    description: 'Hook → Old vs New → Screenshot Reveal → Key Proof → Checklist → CTA + QR',
    slidesCount: 7,
    buildSlides: (prefill) => {
      // Timestamp namespace avoids duplicate React/Zustand slide IDs across repeated blueprint imports
      const ts = Date.now();
      return [
        createEmptySlide(`bp-${ts}-1`, {
          archetype: 'cover-hook',
          eyebrow: prefill ? 'NEW RELEASE' : '',
          headline: prefill ? 'Why We Rebuilt **[Feature]** From Scratch' : '',
          body: prefill ? 'A quick 60-second walkthrough of what changed and why it matters.' : '',
        }),
        createEmptySlide(`bp-${ts}-2`, {
          archetype: 'myth-vs-fact',
          eyebrow: prefill ? 'THE PROBLEM' : '',
          headline: prefill ? 'Old Workflow vs New Workflow' : '',
          mythLabel: prefill ? 'Before' : '',
          mythText: prefill ? 'Manual setup, slow feedback loops, and brittle workarounds.' : '',
          factLabel: prefill ? 'With Our Update' : '',
          factText: prefill ? 'One clean workflow with **zero manual steps**.' : '',
        }),
        createEmptySlide(`bp-${ts}-3`, {
          archetype: 'image-showcase',
          eyebrow: prefill ? 'IN ACTION' : '',
          headline: prefill ? 'Inside the New Experience' : '',
          imageCaption: prefill ? 'Upload your product screenshot in the Write tab' : '',
        }),
        createEmptySlide(`bp-${ts}-4`, {
          archetype: 'big-stat',
          eyebrow: prefill ? 'EARLY IMPACT' : '',
          statValue: prefill ? '3.4×' : '',
          headline: prefill ? 'Faster Time to Value for Beta Users' : '',
          body: prefill ? 'Measured across the first 100 workflows completed last week.' : '',
          statAttribution: prefill ? 'Internal product telemetry' : '',
        }),
        createEmptySlide(`bp-${ts}-5`, {
          archetype: 'quote-callout',
          eyebrow: prefill ? 'BETA FEEDBACK' : '',
          headline: prefill ? 'This cut our weekly reporting down from 2 hours to **five minutes**.' : '',
          body: prefill ? 'Direct quote from your early-access customer or founder note.' : '',
          quoteAuthor: prefill ? 'Early Access Customer' : '',
        }),
        createEmptySlide(`bp-${ts}-6`, {
          archetype: 'checklist',
          eyebrow: prefill ? 'WHAT IS INCLUDED' : '',
          headline: prefill ? 'Everything Shipping Today' : '',
          checklistItems: prefill
            ? ['Zero setup or migration needed', 'Works with your existing stack', 'Live immediately for all users']
            : ['', '', ''],
        }),
        createEmptySlide(`bp-${ts}-7`, {
          archetype: 'cta-qr',
          eyebrow: prefill ? 'TRY IT NOW' : '',
          headline: prefill ? 'Start Using **[Product]** Free Today' : '',
          body: prefill ? 'Scan the QR code or visit the link below to try it in 60 seconds.' : '',
          ctaButtonText: prefill ? 'Try It Free →' : '',
          ctaUrl: prefill ? 'https://yourdomain.com' : '',
          ctaShowQr: true,
        }),
      ];
    },
  },
  {
    id: 'how-to-playbook',
    name: 'How-To / Tactical Guide',
    badge: '7 Slides',
    description: 'Cover Promise → Step 01 → Step 02 → Step 03 → Mistakes to Avoid → Checklist → CTA',
    slidesCount: 7,
    buildSlides: (prefill) => {
      // Timestamp namespace avoids duplicate React/Zustand slide IDs across repeated blueprint imports
      const ts = Date.now();
      return [
        createEmptySlide(`bp-${ts}-1`, {
          archetype: 'cover-hook',
          eyebrow: prefill ? 'STEP-BY-STEP GUIDE' : '',
          headline: prefill ? 'How to **[Achieve Result]** in 3 Steps' : '',
          body: prefill ? 'The practical framework without fluff or generic advice.' : '',
        }),
        createEmptySlide(`bp-${ts}-2`, {
          archetype: 'classic-point',
          indexLabel: prefill ? '01' : '',
          eyebrow: prefill ? 'STEP 01' : '',
          headline: prefill ? 'Start With the Core Bottleneck' : '',
          body: prefill ? 'Explain the first action clearly in 30–45 words with **one takeaway**.' : '',
        }),
        createEmptySlide(`bp-${ts}-3`, {
          archetype: 'classic-point',
          indexLabel: prefill ? '02' : '',
          eyebrow: prefill ? 'STEP 02' : '',
          headline: prefill ? 'Build the Repeatable System' : '',
          body: prefill ? 'Share the exact workflow or script your reader can copy right away.' : '',
        }),
        createEmptySlide(`bp-${ts}-4`, {
          archetype: 'classic-point',
          indexLabel: prefill ? '03' : '',
          eyebrow: prefill ? 'STEP 03' : '',
          headline: prefill ? 'Measure What Actually Moves' : '',
          body: prefill ? 'Tie actions to measurable outputs so the habit sticks past week one.' : '',
        }),
        createEmptySlide(`bp-${ts}-5`, {
          archetype: 'myth-vs-fact',
          eyebrow: prefill ? 'COMMON TRAP' : '',
          headline: prefill ? 'What Breaks vs What Scales' : '',
          mythLabel: prefill ? 'Avoid' : '',
          mythText: prefill ? 'Skipping straight to polish before validating the core message.' : '',
          factLabel: prefill ? 'Do This' : '',
          factText: prefill ? 'Draft plain text first, verify clarity, then style and **ship consistently**.' : '',
        }),
        createEmptySlide(`bp-${ts}-6`, {
          archetype: 'checklist',
          eyebrow: prefill ? 'QUICK RECAP' : '',
          headline: prefill ? 'Before You Start This Week' : '',
          checklistItems: prefill
            ? ['Pick one narrow goal first', 'Execute Step 1 within 20 minutes', 'Review results on Friday']
            : ['', '', ''],
        }),
        createEmptySlide(`bp-${ts}-7`, {
          archetype: 'cta-qr',
          eyebrow: prefill ? 'NEXT STEP' : '',
          headline: prefill ? 'Want the Complete **Checklist Template**?' : '',
          body: prefill ? 'Save this deck and follow or scan below for weekly breakdowns.' : '',
          ctaButtonText: prefill ? 'Get the Guide →' : '',
          ctaUrl: prefill ? 'https://yourdomain.com' : '',
          ctaShowQr: true,
        }),
      ];
    },
  },
  {
    id: 'case-study-teardown',
    name: 'Case Study & Benchmark',
    badge: '6 Slides',
    description: 'Cover Hook → Big Stat → Quote Proof → Point → Checklist → CTA + QR',
    slidesCount: 6,
    buildSlides: (prefill) => {
      // Timestamp namespace avoids duplicate React/Zustand slide IDs across repeated blueprint imports
      const ts = Date.now();
      return [
        createEmptySlide(`bp-${ts}-1`, {
          archetype: 'cover-hook',
          eyebrow: prefill ? 'CASE STUDY' : '',
          headline: prefill ? 'How **[Subject]** Went From X to Y' : '',
          body: prefill ? 'Exact metrics, bottlenecks fixed, and takeaways you can apply.' : '',
        }),
        createEmptySlide(`bp-${ts}-2`, {
          archetype: 'big-stat',
          eyebrow: prefill ? 'HEADLINE RESULT' : '',
          statValue: prefill ? '+142%' : '',
          headline: prefill ? 'Lift in 30 Days After Fixing Funnel Drop-Off' : '',
          body: prefill ? 'Brief explanation of the primary lever that drove this lift.' : '',
          statAttribution: prefill ? '30-day cohort comparison' : '',
        }),
        createEmptySlide(`bp-${ts}-3`, {
          archetype: 'classic-point',
          indexLabel: prefill ? '01' : '',
          eyebrow: prefill ? 'THE TURNING POINT' : '',
          headline: prefill ? 'The Single Highest-Leverage Change' : '',
          body: prefill ? 'Detail what changed and why simpler messaging beat complex onboarding.' : '',
        }),
        createEmptySlide(`bp-${ts}-4`, {
          archetype: 'quote-callout',
          eyebrow: prefill ? 'KEY LESSON' : '',
          headline: prefill ? 'Clarity beats cleverness **every single time** on social feeds.' : '',
          body: prefill ? 'Summarize the core principle readers should remember.' : '',
          quoteAuthor: prefill ? 'Founder Notes' : '',
        }),
        createEmptySlide(`bp-${ts}-5`, {
          archetype: 'checklist',
          eyebrow: prefill ? 'PLAYBOOK SUMMARY' : '',
          headline: prefill ? '3 Things You Can Steal Today' : '',
          checklistItems: prefill
            ? ['Cut vague jargon from Slide 1', 'Show real proof numbers early', 'End with one trackable CTA']
            : ['', '', ''],
        }),
        createEmptySlide(`bp-${ts}-6`, {
          archetype: 'cta-qr',
          eyebrow: prefill ? 'FOLLOW ALONG' : '',
          headline: prefill ? 'See More **Weekly Teardowns**' : '',
          body: prefill ? 'Scan or visit the link below to read the full breakdown.' : '',
          ctaButtonText: prefill ? 'Read Full Breakdown →' : '',
          ctaUrl: prefill ? 'https://yourdomain.com' : '',
          ctaShowQr: true,
        }),
      ];
    },
  },
];

/**
 * Copy-ready prompt for external LLMs (BYO AI workflow) structured to emit `---`-delimited
 * Markdown compatible with `parseMarkdownOutlineToSlides` in `engine/parsers.ts`.
 */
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

/**
 * Sample CSV outline illustrating supported headers (`archetype,eyebrow,headline,body`)
 * and literal `\n` checklist item encoding accepted by `parseCsvToSlides` in `engine/parsers.ts`.
 */
export const SAMPLE_CSV_OUTLINE = `archetype,eyebrow,headline,body
cover-hook,PLAYBOOK,7 **Markdown** Shortcuts for Carousels,Turn rough notes into crisp PDF decks in seconds.
classic-point,STEP 01,Lead With a Specific Promise,State the tangible **outcome** on Slide 1 instead of generic fluff.
big-stat,DATA,6.8× Higher Engagement Than Text,Carousels earn longer dwell times without video overhead.
checklist,RECAP,Pre-Flight Checklist,- [ ] Check 4.5:1 contrast\\n- [ ] Verify 80px safe zones\\n- [ ] Add CTA QR
cta-qr,NEXT STEP,Build Yours Free in 60s,Export unlimited watermark-free PDFs locally.`;
