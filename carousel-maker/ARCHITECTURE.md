# LinkedIn & X Carousel Maker — Architecture & Contributor Guide

This document details the state model, shared Canvas 2D slide composition engine, contrast guardrails, multi-layer persistence, and PDF/ZIP export pipeline inside `carousel-maker`.

---

## 1. High-Level Data & Rendering Flow

```text
┌───────────────────────────────┐        Mutations         ┌───────────────────────────────────┐
│ LeftRail / RightRail UI       │ ───────────────────────▶ │ Zustand + Immer + Zundo Store     │
│ Outline / Markdown / CSV /    │                          │ src/state/store.ts                │
│ BYO AI / BrandKit / Templates │◀──────────────────────── │ { deck, brandKits }               │
└───────────────────────────────┘        Subscribers       └───────────┬───────────────────────┘
                                                                       │
                  ┌────────────────────────────────────────────────────┼────────────────────┐
                  ▼                                                    ▼                    ▼
┌───────────────────────────────────┐               ┌────────────────────────────┐   ┌────────────────────────┐
│ Live Interactive Preview          │               │ Persistence Layer          │   │ Multi-Format Exporters │
│ SlideStage.tsx + Filmstrip.tsx    │               │ src/state/persistence.ts   │   │ src/engine/exporter.ts │
│ includeSafeZones: true (preview)  │               │ IndexedDB + localStorage   │   │ jsPDF + fflate ZIP     │
│ Click-to-focus hit-test boxes     │               │ JSON StudioBackupPayload   │   │ includeSafeZones: false│
└─────────────────┬─────────────────┘               └────────────────────────────┘   └──────────┬─────────────┘
                  │                                                                             │
                  └──────────────────────────────▶ ┌────────────────────────────────┐ ◀─────────┘
                                                   │ Unified Slide Render Engine    │
                                                   │ engine/slideRenderer.ts        │
                                                   │ backgrounds + textLayout +     │
                                                   │ qrHelper + contrast + fonts    │
                                                   └────────────────────────────────┘
```

---

## 2. Directory & Module Map (`src/`)

| Folder / File | Purpose | Key Exports / Responsibilities |
|---|---|---|
| `src/types/carousel.ts` | Domain types & contracts | `CarouselDeck`, `SlideItem`, `SlideArchetype`, `BrandKit`, `PlatformSpec`, `TypographyGuardrailReport`, `ContrastAuditReport` |
| `src/state/` | Store, persistence & URL presets | `store.ts` (`useCarouselStore` over Immer + Zundo), `persistence.ts` (v3 IndexedDB `idb-keyval` + `localStorage` fallback + JSON backups), `bootPresets.ts` (`resolveBootPreset`) |
| `src/presets/` | Platforms, themes, fonts & blueprints | `platforms.ts` (`1080×1350`, `1080×1440`, `1200×600`, etc.), `themes.ts` (`getFontPairing`, `ensureFontPairingReady`), `starterDeck.ts` (`createInitialDeck`, `DECK_BLUEPRINTS`, `BYO_AI_PROMPT_TEMPLATE`) |
| `src/templates/` | Editorial layout registry | `registry.ts` (`resolveEffectiveTemplate`), `types.ts` (`CarouselTemplate`) |
| `src/engine/` | Pure Canvas 2D & text pipeline | `slideRenderer.ts` (`preloadDeckImages`, `renderSlideToCanvas`), `textLayout.ts` (`parseInlineEmphasis`, `wrapStyledText`, `fitStyledTextBlock`), `backgrounds.ts` (`drawSlideBackground`, `drawRoundedRect`), `contrast.ts` (`auditBrandContrast`, `autoFixBrandContrast`), `parsers.ts` (`parseMarkdownOutlineToSlides`, `parseCsvToSlides`, `serializeSlidesToMarkdown`, `countDeckWords`), `qrHelper.ts` (`buildTrackedCtaUrl`, `formatDisplayCtaUrl`, `generateQrMatrix`), `exporter.ts` (LinkedIn PDF, ZIP, `bundleImagesToLinkedInPdf`) |
| `src/components/TopBar.tsx` | Workspace bar & actions | Platform switcher, undo/redo, JSON backup import/export, Images→PDF modal trigger, export buttons |
| `src/components/TemplatesPanel.tsx` | Editorial template gallery | Per-deck / per-slide template selection |
| `src/components/LeftRail/` | Content creation panels | `OutlineEditor.tsx`, `CaptionComposer.tsx`, `BlueprintModal.tsx`, `MarkdownImportModal.tsx`, `CsvImportModal.tsx`, `ByoAiDrawer.tsx` |
| `src/components/RightRail/` | Visual identity controls | `BrandKitPanel.tsx`, `AvatarCropModal.tsx` |
| `src/components/Stage/` | Preview viewport & deck strip | `SlideStage.tsx` (zoom, safe zones, hit-testing), `Filmstrip.tsx` (drag/button slide ordering & visibility) |
| `src/components/ImageToPdfModal.tsx` | Standalone PDF bundler UI | Queues up to `50` user images (`1080×1350`, `1080×1080`, or native dimensions) into a multi-page LinkedIn PDF |
| `src/components/DistriDashBridge.tsx` & `PostExportToast.tsx` | Brand footer & post-export CTA | Non-intrusive DistriDash navigation with `?embed=1` hiding via `data-embed-hide` |
| `src/tests/` | Unit & regression suites | `contrast.test.ts`, `parsers.test.ts`, `platformsAndStore.test.ts`, `textLayout.test.ts` |

---

## 3. Core Architectural Invariants & Rendering Rules

### A. Single Canvas 2D Render Engine for Stage & Export
- Both `SlideStage.tsx` (live interactive preview) and `engine/exporter.ts` (PDF pages & ZIP PNGs) invoke `renderSlideToCanvas` (`src/engine/slideRenderer.ts`).
- `renderSlideToCanvas` expects callers to configure `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` in advance so all internal math operates cleanly in logical platform pixels `[0, spec.width] × [0, spec.height]`.
- `includeSafeZones` is passed `true` exclusively by `SlideStage.tsx` and always `false` inside `exporter.ts` so UI crop/frame guides never leak into exported artifacts.

### B. Typography Auto-Fitting & Compact Landscape Adaptation
- `engine/textLayout.ts` tokenizes `**bold**` inline runs across word/whitespace boundaries (`wrapStyledText`) and steps font size down in `2px` increments (`fitStyledTextBlock`) until content fits or `minFontPx` triggers `clipped: true`.
- When `spec.height <= 680` (such as `x-grid-2x1` at `1200×600`), compact landscape mode tightens margins, lowers initial font sizes, hides repetitive header/footer chrome, and arranges `myth-vs-fact` splits side-by-side (`isSideBySide` also enables for `1:1` square slides).
- Visible slide progress indices (`visibleIndex / totalVisible`) skip slides with `hidden: true` so numbered counters stay contiguous on export.

### C. Parser Ordering & Outline Fidelity
- `parseMarkdownOutlineToSlides` (`src/engine/parsers.ts`) chooses delimiters deterministically (`---` horizontal rules, else `# ` H1 lookahead split, else `\n{2,}` blank lines).
- Numbered list prefixes (`01. `, `1) `) are extracted BEFORE numeric hero stat detection so `"01. Build Systems"` classifies as `classic-point` (`indexLabel: '01'`) rather than misinterpreting `"01"` as `big-stat`.
- Checklists require at least `2` parsed bullet items before converting a slide to `checklist`.

### D. Canvas Safety, Font Guards & LinkedIn PDF Ceiling
- `exporter.ts` clamps export canvas dimensions inside `MAX_BROWSER_CANVAS_DIM = 4096` to avoid silent GPU/canvas backing-store truncation on Safari/Chromium.
- `LINKEDIN_MAX_PDF_BYTES` (`100 MiB`) guards multi-page PDF exports, automatically downgrading intermediate JPEG frame encoding quality (`0.92` -> `0.84`) if needed.
- `paper-grain` backgrounds reuse a single deterministic `128×128` offscreen grain tile (`noiseTileCanvas`) so multi-page PDFs render consistently without flicker or per-slide `ImageData` churn.
- `drawQrMatrix` snaps cumulative module boundaries via `Math.round(...)` so dark QR modules never exhibit anti-aliased hairline cracks.
- Dual-layer persistence (`state/persistence.ts`) stores multi-MB decks/assets in IndexedDB (`idb-keyval`) first and treats `localStorage` (`~5 MB` origin cap) as a best-effort mirror without throwing `QuotaExceededError`.
