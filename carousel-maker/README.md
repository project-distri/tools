# LinkedIn & X Carousel Maker — DistriDash

100% client-side editorial carousel builder for LinkedIn multi-page PDF documents, Instagram portrait decks, and X visual threads/grids. Write or import Markdown/CSV outlines, choose high-contrast Brand Kits, preview live Safe Zones and platform frames, and export watermark-free PDFs and native-resolution PNG ZIP archives completely in the browser.

---

## Key Capabilities

### 1. Structured Outline & Bulk Authoring (`LeftRail/`)
- **Slide Archetype Editor (`OutlineEditor.tsx`)**: Compose and reorder slide sequences with support for cover hooks (`cover-hook`), numbered/classic points (`classic-point`), multi-item checklists (`checklist`), side-by-side myth/fact splits (`myth-vs-fact`), hero stats (`big-stat`), quote callouts (`quote-callout`), and tracked CTA QR slides (`cta-qr`).
- **Deck Blueprints (`BlueprintModal.tsx`)**: Apply pre-structured multi-slide storytelling frameworks (`DECK_BLUEPRINTS`) in either blank wireframe mode or fill-in-the-blank prompt mode as a single undoable snapshot.
- **Bidirectional Markdown Importer/Exporter (`MarkdownImportModal.tsx` & `parsers.ts`)**: Convert `---`-delimited chunks, `# ` headings, or double-newline sections into typed slides automatically, or round-trip the deck back into clean Markdown.
- **RFC-4180 CSV Spreadsheet Import (`CsvImportModal.tsx`)**: Batch-create carousel slides directly from tabular spreadsheets.
- **Zero-API Bring-Your-Own-AI (`ByoAiDrawer.tsx`)**: Inject a custom topic into `BYO_AI_PROMPT_TEMPLATE`, copy it to your external LLM, and paste the returned Markdown straight into slides.
- **Companion Caption Composer (`CaptionComposer.tsx`)**: Draft matching post copy for X threads or LinkedIn descriptions alongside the visual slides.

### 2. High-DPI Canvas Studio & Brand Systems (`Stage/` & `RightRail/`)
- **Editorial Templates & Platforms (`TemplatesPanel.tsx`, `platforms.ts`)**: Switch dynamically across LinkedIn (`1080×1350`), Instagram Portrait (`1080×1440`), X Grid (`1200×600`), and square layouts with safe-zone overlays (`includeSafeZones` on live preview only) and compact landscape typography adaptation.
- **WCAG Contrast Enforcement (`contrast.ts`, `BrandKitPanel.tsx`)**: Audits active Brand Kit `textColor`, `surfaceColor`, `backgroundColor`, and `accentColor` against WCAG AA (`>= 4.5:1`), with one-click automatic contrast repair (`autoFixActiveContrast`).
- **Custom Fonts, Avatars & Panoramic Split Covers**: Upload and crop circular author avatars (`AvatarCropModal.tsx`), pick font pairings with `1500 ms` font-readiness guards, apply deterministic `paper-grain` texture tiles, and split wide cover screenshots cleanly across two consecutive slides (`spanNextSlide`).
- **Inline Stage Interactions & Safety**: Click directly on previewed headline/body regions to jump focus in the editor, toggle zoom (`Fit`, `75%`, `100%`), reorder via the bottom `Filmstrip`, undo/redo cleanly via Zundo, and protect resets with a two-step 3-second arming confirmation.

### 3. Watermark-Free Exporters & Conversion Utilities
- **LinkedIn Document PDF & Images-to-PDF Converter (`exporter.ts`, `ImageToPdfModal.tsx`)**: Exports multi-page PDFs via `jsPDF` with `MAX_BROWSER_CANVAS_DIM = 4096` safety capping and automatic JPEG quality step-down (`0.92` -> `0.84`) to stay comfortably under LinkedIn's `100 MiB` upload cap. Also includes a standalone converter modal accepting up to 50 existing PNG/JPG slides into a multi-page LinkedIn PDF.
- **Native PNG ZIP Archives (`fflate`)**: Packages every visible slide at full logical/platform pixel resolution into a downloadable ZIP without watermarks.
- **Dynamic QR CTA Tracking (`qrHelper.ts`)**: Automatically encodes GA4/DistriDash UTM parameters onto CTA slide QR codes snapped cleanly to integer pixel edges to eliminate subpixel seams.

---

## URL Preset Query Parameters (`?preset=`)

Initial studio state can be tailored via URL query parameters:

- `?preset=linkedin`
- `?preset=markdown` (opens the Markdown importer on boot)
- `?preset=x-thread` / `?preset=x-grid` (focuses the companion caption composer tab)
- `?preset=instagram-3x4`
- `?preset=safe-zone-checker`

---

## Development & Verification Commands

Run inside `carousel-maker/` or from root `tools/`:

```bash
# Strict TypeScript compile check + Vite production bundle
npm --prefix carousel-maker run build

# Run Vitest unit test suites (contrast, parsers, platformsAndStore, textLayout)
npm --prefix carousel-maker test

# Start local Vite dev server
npm run dev -- carousel-maker

# Run monorepo tests, unified build, and asset audit
npm test && npm run build && npm run audit
```
