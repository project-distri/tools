# MRR & Milestone Card Generator — Architecture & Contributor Guide

This document describes the state model, pure Canvas 2D renderer, sparkline & attribution math engines, persistence layer, and export guarantees inside `mrr-milestone-card-generator`.

---

## 1. High-Level Data & Rendering Flow

```text
┌────────────────────────────────────┐    Updates    ┌────────────────────────────────┐
│ UI Controls & Companion Drawer     │ ─────────────▶│ React State + Local/URL Sync   │
│ Header / MilestoneControls /       │               │ src/App.tsx + lib/storage.ts   │
│ PostWriterAndCalcs                 │◀──────────────│ localStorage + #mrr= base64url │
└────────────────────────────────────┘               └──────────────┬─────────────────┘
                                                                    │
                    ┌───────────────────────────────────────────────┴──────────────────┐
                    ▼                                                                  ▼
┌────────────────────────────────────────┐                            ┌────────────────────────────────────┐
│ Live Interactive Preview               │                            │ 2x Retina Offscreen Exporter       │
│ components/CardPreviewStage.tsx        │                            │ lib/export.ts (renderMilestonePng  │
│ devicePixelRatio-scaled <canvas>       │                            │ await document.fonts.ready + 2x)   │
└───────────────────┬────────────────────┘                            └─────────────────┬──────────────────┘
                    │                                                                   │
                    └────────────────────────────▶ ┌──────────────────────┐ ◀───────────┘
                                                   │ Canvas 2D Renderer   │
                                                   │ engine/cardRenderer  │
                                                   │ + engine/sparkline   │
                                                   │ + engine/attribution │
                                                   │ + engine/contrast    │
                                                   └──────────────────────┘
```

---

## 2. Directory & Module Map (`src/`)

| File / Folder | Purpose | Key Exports / Responsibilities |
|---|---|---|
| `src/types/card.ts` | Card state contracts | `MilestoneCardState`, `CardLayoutMode`, `AspectRatioId`, `ThemeId`, `CurveMode`, `CurvePresetId`, `ChannelSlice` |
| `src/presets/` | Declarative card definitions | `milestones.ts` (`MILESTONE_TEMPLATES`, `DEFAULT_CHANNEL_PALETTE`), `themes.ts` (`CARD_THEMES`), `ratios.ts` (`RATIO_SPECS`, `getRatioSpec`) |
| `src/engine/cardRenderer.ts` | Pure Canvas 2D card compositor | `renderMilestoneCard` painting backgrounds, grain, badges, wireframes, growth curves, channel bars, stat pills, and footers |
| `src/engine/sparkline.ts` | Growth trajectory math | `CURVE_PRESET_SERIES`, `parseSeriesInput` (delimiter/currency/`k`/`m` parser capped at 36 points), bounds-clamped cubic Bézier spline generation |
| `src/engine/attributionMath.ts` | Channel normalization & deltas | `computeNormalizedChannels` (Hamilton largest-remainder rounding summing to 100%), `classifyDelta` |
| `src/engine/contrast.ts` | WCAG accessibility math | `parseHexRgb`, relative luminance & contrast ratio checks for pills, monograms, and accents |
| `src/engine/postTemplates.ts` | Zero-AI social copy & SaaS calcs | `buildCompanionPosts` (Timeline, Channel Breakdown, Lesson Learned), `computeMiniSaasCalcs` |
| `src/lib/storage.ts` | State hydration & bookmarking | `createInitialCardState`, `localStorage` (`distridash_mrr_milestone_v1`), `?preset=` & base64url `#mrr=` URL hash codec |
| `src/lib/logoLoader.ts` | Local image decoder | `readLogoFileAsDataUrl` (`<= 4 MB` image validation via `FileReader`), `loadImageElement` |
| `src/lib/export.ts` | HiDPI export & clipboard | `renderMilestonePngBlob` (`scale = 2`, font readiness wait), `triggerPngDownload`, `sanitizeExportFilename`, Promise-wrapped Safari-safe clipboard copy |
| `src/components/` | React workspace panels | `Header.tsx`, `MilestoneControls.tsx`, `CardPreviewStage.tsx`, `PostWriterAndCalcs.tsx`, `VerifiedBadgeModal.tsx`, `DistriDashBridge.tsx`, `PostExportToast.tsx` |
| `src/tests/` | Unit test suites | `postTemplates.test.ts`, `presetsAndHash.test.ts`, `sparklineAndMath.test.ts` |

---

## 3. Core Architectural Invariants & Guarantees

### A. Shared Canvas Renderer Between Stage & 2× Export
- `CardPreviewStage.tsx` and `lib/export.ts` both invoke `renderMilestoneCard(ctx, state, uploadedImg)` using logical aspect coordinates from `presets/ratios.ts` (`1600×900`, `1200×675`, `1080×1080`, `1080×1350`).
- `renderMilestonePngBlob` awaits `document.fonts.ready` before painting at `ctx.setTransform(scale, 0, 0, scale, 0, 0)` with default `scale = 2` so Inter and JetBrains Mono text metrics match preview identically.

### B. Clean First-Paint Defaults & Wireframe Preview
- `createInitialCardState` initializes empty user fields with an honest wireframe preview mode rather than stamping pre-filled fake MRR figures.
- `VerifiedBadgeModal.tsx` enforces credibility by refusing any self-serve fake "✓ Verified MRR" client toggle.

### C. Clamped Cubic Bézier Splines & Hamilton Channel Rounding
- `engine/sparkline.ts` clamps all computed Catmull-Rom control point Y coordinates strictly within `[bounds.y, bounds.y + bounds.h]` so sharp data jumps (like `0, 0, 1000`) never overshoot chart containers, and handles zero-variance flat series cleanly without division by zero.
- `engine/attributionMath.ts` applies Hamilton largest-remainder rounding so normalized channel percentage integers always sum cleanly to `100%`.

### D. Browser Clipboard Gesture & Logo Size Safety
- `lib/export.ts` passes a deferred PNG `Blob` Promise directly inside `new ClipboardItem({ 'image/png': blobPromise })` synchronously on click so iOS/macOS Safari retains clipboard write permission across async canvas encoding.
- `lib/logoLoader.ts` enforces `MAX_LOGO_BYTES = 4 * 1024 * 1024` (`4 MB`) on uploaded brand logos so saved `localStorage` drafts and URL hashes remain reliable.
