# Static QR Code Generator — Architecture & Contributor Guide

This document describes the internal architecture of `qr-code-generator`, a 100% client-side static QR and halftone Photo / Art QR studio with closed-loop pre-export scannability verification.

---

## 1. High-Level System Data Flow

```
┌───────────────────────────────┐     URL + UtmConfig     ┌─────────────────────────────────┐
│ URL & UTM Builder             │ ──────────────────────▶ │ ISO/IEC 18004 Matrix Analyzer   │
│ src/lib/urlBuilder.ts         │                         │ src/lib/matrixAnalyzer.ts       │
│ buildQrTargetUrl()            │   EC Level (auto/L/M/Q/H│ analyzeQrMatrix()               │
└───────────────────────────────┘ ───────────┬───────────▶│ resolveEffectiveEcLevel()       │
                                             │            └────────────────┬────────────────┘
                                             │                             │ QrMatrixSnapshot
                 ┌───────────────────────────┴─────────────────────────────┤
                 ▼                                                         ▼
┌─────────────────────────────────┐                       ┌─────────────────────────────────┐
│ Dual Rendering Engines          │                       │ Closed-Loop 6-Axis Verifier     │
│ - Classic Vector: qrOptions.ts  │                       │ src/lib/export.ts               │
│   (qr-code-styling SVG/Canvas)  │  512px RGBA Pixels    │   renderQrToRgbaForVerification │
│ - Photo / Art QR:               │ ────────────────────▶ │ src/lib/scanVerifier.ts         │
│   halftoneQrRenderer.ts         │                       │   runScanStressVerification()   │
└────────────────┬────────────────┘                       └────────────────┬────────────────┘
                 │                                                         │ ScanStressReport
                 ▼                                                         ▼
┌─────────────────────────────────┐                       ┌─────────────────────────────────┐
│ Live Stage & Exports            │◀──────────────────────│ Stress Lab & Quick Fixes        │
│ components/QrPreviewStage.tsx   │  One-Click FixAction  │ components/ScanStressPanel.tsx  │
│ lib/export.ts (SVG/PNG/Cards)   │                       │ src/App.tsx (handleApplyStressFix)
└─────────────────────────────────┘                       └─────────────────────────────────┘
```

---

## 2. Directory & Module Map (`src/`)

| Path | Responsibility | Key Exports |
|---|---|---|
| `src/main.tsx` | React 19 DOM mount inside `#root` | — |
| `src/App.tsx` | Root studio orchestrator: debounced persistence (`150 ms`), async bitmap decoding (`photoImg`, `logoImg`), debounced 6-axis verification (`240 ms`), one-click fixes, and export handlers | `App` |
| `src/types/qr.ts` | Canonical state, styling, card copy, and preset contracts | `QrToolState`, `QrStyleConfig`, `UtmConfig`, `PreviewCardCopy` |
| `src/data/presets.ts` | Built-in Photo QR scene palettes, UTM placement presets, color swatches, dot/corner options, and cold-start / example state factories | `PHOTO_ART_BACKDROPS`, `UTM_SURFACE_PRESETS`, `QR_COLOR_PRESETS`, `createInitialToolState`, `createExampleToolState` |
| `src/lib/urlBuilder.ts` | Protocol normalization, scheme safety filtering, query/hash preservation, and lowercase URL-safe UTM construction | `buildQrTargetUrl`, `sanitizeUtmTag`, `UrlBuildResult` |
| `src/lib/matrixAnalyzer.ts` | Exact ISO/IEC 18004 matrix generation, sacred cell role map, EC auto-promotion, density tiers, print size math, and pure-TS RGBA rasterization | `analyzeQrMatrix`, `resolveEffectiveEcLevel`, `rasterizeMatrixToRgba`, `EC_RECOVERY_PERCENT` |
| `src/lib/contrast.ts` | WCAG relative luminance, contrast ratio calculation, gradient worst-stop check (`>= 3.5:1`), and light-on-dark polarity detection | `evaluateQrScannability`, `getContrastRatio`, `getRelativeLuminance`, `parseHexRgb` |
| `src/lib/logoLoader.ts` | File type/size validation, SVG dimension injection from `viewBox`, sample emblem SVG generation, `HTMLImageElement` decoding, and Photo QR downscaling (`<= 1024px` WebP) | `readLogoFileToDataUrl`, `readPhotoFileToDataUrl`, `normalizeSvgMarkup`, `createSampleCenterLogoDataUrl`, `loadImageElement` |
| `src/lib/qrOptions.ts` | Maps `QrStyleConfig` to `qr-code-styling` `Options` for Classic Vector SVG/Canvas rendering | `buildQrStylingOptions`, `getMarginPixels` |
| `src/lib/halftoneQrRenderer.ts` | Client-side 3×3 center-probed halftone Photo / Art QR canvas renderer, procedural backdrops, local luminance sampling, full-bleed / micro-dot modes, and SVG raster wrapper | `renderPhotoQrToCanvas`, `drawProceduralArtBackdrop`, `getQuietZoneModules`, `buildEmbeddedPhotoQrSvgString` |
| `src/lib/scanVerifier.ts` | Pure-buffer 6-axis `jsqr` stress verification (`clean-distance`, `optics-blur`, `contrast-crush`, `glare-shadow`, `oblique-tilt`, `structural-margin`), grading, and fix suggestions | `runScanStressVerification`, `downsampleRgbaNearestOrBox`, `blurRgba3x3`, `crushContrastRgba`, `applyGlareAndShadowRgba`, `rotateRgbaBilinear` |
| `src/lib/export.ts` | Unified SVG/PNG export, `512px` RGBA verification rasterizer, framed Slide Deck (`1600×900`) & Print Card (`1080×1350`) PNG generator, and clipboard copy helpers | `renderQrToRgbaForVerification`, `downloadQrFile`, `downloadFramedCardPng`, `copyQrPngToClipboard`, `copyTextToClipboard`, `formatCardTemplateText` |
| `src/lib/storage.ts` | `#s=` Base64URL hash bookmark codec, `localStorage` draft persistence, schema hydration, and embed-aware theme preference | `encodeStateToHash`, `loadInitialToolState`, `persistToolState`, `loadInitialTheme`, `saveTheme` |
| `src/components/Header.tsx` | Standalone navigation header and compact `?embed=1` toolbar | `Header` |
| `src/components/QrControls.tsx` | Left two-tab studio inspector (`Link & UTMs` and `Design & Photo QR`) | `QrControls`, `QrEditorTab` |
| `src/components/QrPreviewStage.tsx` | Right preview stage (`QR Code`, `Slide Deck`, `Print Card` contexts), copy/download actions, and inline mockup copy editors | `QrPreviewStage` |
| `src/components/ScanStressPanel.tsx` | Collapsible Stress Lab grade banner, ISO telemetry bar, 6-axis breakdown cards, and Quick Fix buttons | `ScanStressPanel` |
| `src/components/DistriDashBridge.tsx` | Bridge card connecting offline static QR assets with DistriDash funnel attribution | `DistriDashBridge` |

---

## 3. Core Subsystems & Engineering Invariants

### A. Static Direct Encoding vs. Dynamic Redirects

Every QR symbol generated by this studio encodes the **canonical destination URL directly** into the ISO/IEC 18004 matrix (`buildQrTargetUrl` -> `analyzeQrMatrix` / `buildQrStylingOptions`).

- **Zero Redirect Dependency:** Because no intermediate short-link server sits between the camera scan and the destination origin, exported SVGs and PNGs never expire, never break if a SaaS trial ends, and carry zero network latency.
- **Density Trade-off Advisory:** Longer URLs with multiple UTM tags expand the matrix to higher ISO versions (`Version 1..40`, grid size `21 + 4 * (V - 1)`). `analyzeQrMatrix` tracks this automatically (`densityTier: 'crisp' | 'balanced' | 'dense'` with `version >= 8` flagged as `'dense'`) and recommends a minimum physical print width (`recommendedMinPrintCm = Number(((moduleCount + 8) * 0.055).toFixed(1))`) so individual modules stay wide enough (`>= 0.45 mm` target) for smartphone cameras and print dot gain. When dense grids become a constraint, `ScanStressPanel` suggests shorter attribution paths via DistriDash.

### B. URL Validation & Query/Hash-Preserving UTM Builder (`src/lib/urlBuilder.ts`)

`buildQrTargetUrl(rawUrl, utm)` builds the exact string baked into the QR code:

1. **Scheme Guard:** `DISALLOWED_SCHEMES_RE` blocks `javascript:`, `data:`, `vbscript:`, `file:`, `mailto:`, `tel:`, and `blob:` inputs immediately.
2. **Protocol Auto-Prefixing:** Inputs without an explicit `scheme://` prefix automatically receive `http://` when matching `LOCALHOST_HOST_RE` (`localhost`, `127.0.0.1`, `0.0.0.0`) and `https://` for public domains. Non-local hostnames must contain at least one `.` so incomplete single words do not emit invalid QR payloads.
3. **UTM Sanitization (`sanitizeUtmTag`):** Normalizes strings with Unicode `NFKD`, strips combining diacritics, lowercases, replaces runs of unsafe characters with `-`, collapses duplicate hyphens, and trims leading/trailing `-` or `_`.
4. **Non-Destructive Parameter Merging:** Existing non-UTM query parameters (`?ref=card`, etc.) and trailing `#hash` anchors (`#pricing`, `#signup`) are preserved verbatim. Existing `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, and `utm_term` keys (`MANAGED_UTM_KEYS`) are stripped and replaced **only** when `utm.enabled` is `true`.

### C. Logo ECC Boosting & Asset Normalization (`matrixAnalyzer.ts`, `qrOptions.ts`, `logoLoader.ts`)

Embedding a brand mark over the center of a QR matrix physically obscures data codewords and relies on Reed-Solomon error correction (`EC_RECOVERY_PERCENT`: `L: 7%`, `M: 15%`, `Q: 25%`, `H: 30%`) to reconstruct covered bytes.

- **Automatic ECC Promotion (`resolveEffectiveEcLevel`):** When `style.ecLevel === 'auto'`, the resolver returns `'H'` (`30%` recovery) whenever a sample or uploaded center logo is active **or** when `renderMode === 'photo'`, and falls back to `'M'` (`15%`) for unoccluded Classic Vector symbols to keep modules coarser. Explicit user overrides (`'L' | 'M' | 'Q' | 'H'`) are respected verbatim.
- **Background Dot Clearing (`qrOptions.ts`):** Classic Vector mode sets `imageOptions.hideBackgroundDots: true` with `imageSize: style.logoScale` (`0.20..0.40`) and `margin: Math.max(4, Math.round(sizePx * 0.018))`, preventing partial module fragments from bleeding behind translucent logo borders.
- **Asset Validation & Normalization (`logoLoader.ts`):**
  - Logos are restricted to `PNG`, `JPEG`, `WebP`, and `SVG` (`<= 5 MB`). Uploaded SVGs lacking `width`/`height` attributes are normalized by `normalizeSvgMarkup` (extracting dimensions from `viewBox` or falling back to `256`) so browser `<canvas>` rasterization never renders empty draws.
  - Photo QR backdrops accept `PNG`, `JPEG`, `WebP`, and `SVG` up to `12 MB`, downscaling oversized raster camera photos once at upload time to `<= 1024 px` max edge (`image/webp` at `0.88` quality) for responsive real-time Canvas blending.

### D. ISO/IEC 18004 Sacred Geometry Analysis (`src/lib/matrixAnalyzer.ts`)

`analyzeQrMatrix(data, ecLevel)` converts the payload into a binary matrix via `qrcode-generator` (with an automatic EC step-down fallback `H -> Q -> M -> L` capped at `1200` chars if an extreme payload exceeds Level H byte capacity) and classifies every cell `(r, c)` in `buildSacredRoleMap`:

- **`finder` & `separator`:** The three `7×7` corner finder patterns (`[0..6, 0..6]`, `[0..6, size-7..size-1]`, `[size-7..size-1, 0..6]`) plus their 1-module outer separator rings.
- **`format`:** The 15-bit BCH format info strips adjacent to the separators, the fixed dark module at `(size - 8, 8)`, and (for `version >= 7`) the two `6×3` / `3×6` version information blocks.
- **`timing`:** Alternating timing tracks along row `6` and column `6` between separators.
- **`alignment`:** `5×5` alignment targets computed from `getAlignmentPositions(version, size)` (skipping coordinates that overlap the three corner finders).
- **`data`:** Remaining encoded payload and Reed-Solomon parity cells.

### E. Halftone Photo & Outer-Canvas QR Art Mode (`src/lib/halftoneQrRenderer.ts`)

`renderPhotoQrToCanvas` blends photographs or built-in procedural artworks (`drawProceduralArtBackdrop`: `nordic-aurora`, `sunset-dune`, `emerald-canopy`, `cyber-horizon`, `cherry-blossom`) with a center-probed 3×3 submodule grid:

1. **Quiet-Zone & Full-Bleed Outer-Canvas Framing:**
   - Quiet-zone padding comes from `getQuietZoneModules(marginPreset)` (`compact: 2`, `standard: 4`, `print: 5` modules), establishing grid cell width `mod = sizePx / (moduleCount + quiet * 2)` and matrix origin `origin = quiet * mod`.
   - **Default Mode (`photoBleedMargin: false`):** Fills the outer canvas with `photoLightTint` (`#ffffff` by default) and clips the backdrop to the rounded matrix frame (`origin - mod * 0.5` to `matrixPx + mod`, corner radius `mod * 1.1`), guaranteeing a clean quiet zone around the symbol.
   - **Opt-in Outer-Canvas Bleed Mode (`photoBleedMargin: true`):** Calls `paintBackdrop(0, sizePx)` without clipping so the photo or procedural artwork extends seamlessly edge-to-edge across the entire outer quiet-zone border.
2. **Luminance-Adaptive Center-Probed Submodules:**
   - `sampleBackdropModuleLuminance` renders the backdrop onto an `N×N` (or `(N + 2*quiet)×(N + 2*quiet)` when `photoBleedMargin` is enabled) micro-canvas at `style.photoOpacity` and computes per-module luminance `0.299*R + 0.587*G + 0.114*B` normalized to `0..1`.
   - Each non-finder module is painted at its exact geometric center `(cx, cy)` rather than filling the full cell:
     - **Standard Halftone (`photoClearDots: false`):** `dataScale` is clamped to `0.36..0.70`, structural cells (`alignment`, `timing`, `format`) use `structuralScale = Math.min(0.88, Math.max(dataScale + 0.18, 0.72))`, and data dots dynamically expand on background polarity clash (`clash = isDark ? bgLuma : 1 - bgLuma`) via `adaptiveScale = Math.min(0.84, dataScale + clash * 0.24)`.
     - **Opt-in Micro-Dot Clarity (`photoClearDots: true`):** Forces circular `'dot'` geometry with finer submodules (`dataScale = clamp(rawScale * 0.58, 0.24, 0.46)`), `structuralScale = Math.min(0.68, Math.max(dataScale + 0.18, 0.54))`, `adaptiveScale = Math.min(0.64, dataScale + clash * 0.22)`, and subtly softens agreeing light dots (`dotAlpha = 0.85` when `!isDark && clash < 0.28`) so portraits and artwork show through clearly.
3. **Sacred Corner Finder Plates & Center Emblem:**
   - `drawCornerFinderPattern` paints a solid `photoLightTint` protective plate (`platePadScale = 0.55` when `clearDots && bleedMargin`, `0.85` otherwise) underneath each 7×7 finder, 5×5 cutout, and 3×3 inner eye so dark photo edges never fuse with the 1:1:3:1:1 finder geometry.
   - When `logoMode !== 'none'`, modules inside the padded center exclusion box (`logoSpan = matrixPx * style.logoScale`, `logoPad = mod * 0.85`) are skipped and replaced by a rounded `photoLightTint` emblem plate.

### F. Closed-Loop 6-Axis Scannability Stress Engine (`src/lib/scanVerifier.ts`)

After any URL or style change settles (`240 ms` debounce in `App.tsx`), `renderQrToRgbaForVerification` renders the active Classic or Photo QR onto a `512×512` offscreen `<canvas>` and feeds its raw `Uint8ClampedArray` into `runScanStressVerification`. The verifier downsamples a working buffer to `workSize = Math.min(size, 320)` and runs six deterministic checks with `jsqr` (`inversionAttempts: 'attemptBoth'`):

| Axis | Weight | Simulation / Check | Pass Condition |
|---|---|---|---|
| `clean-distance` | `22` | Full-res / `320px` decode + `180px` box-averaged distance downscale (`downsampleRgbaNearestOrBox`) | Clean decode earns `14`; passing both clean & `180px` earns `22` |
| `optics-blur` | `18` | Two sequential `3×3` binomial passes (`blurRgba3x3`, kernel `[1,2,1,2,4,2,1,2,1] >> 4`) | Decodes expected URL after defocus/ink-bleed |
| `contrast-crush` | `18` | Pulls RGB channels toward `128` (`crushContrastRgba(workBuf, 0.42)`) | Decodes expected URL under dim lighting / low-contrast print |
| `glare-shadow` | `18` | Uneven horizontal shade (`0.8..1.0`) + specular disc at `(0.58·size, 0.56·size)` radius `0.14·size` (`applyGlareAndShadowRgba`) | Decodes expected URL via remaining Reed-Solomon parity |
| `oblique-tilt` | `14` | `18°` bilinear rotation scaled by `0.72` (`rotateRgbaBilinear`) | Corner finders & quiet zone hold under angled scan |
| `structural-margin` | `10` | `evaluateQrScannability` ratio `>= 3.5:1`, `marginPreset !== 'compact'`, and `!hasLogo \|\| logoScale <= 0.34 \|\| ecLevel === 'H'` | `10` if all pass; `5` if contrast & margin pass but oversized logo lacks EC `H` |

- **Score Caps & Grades:** Failing the clean base decode caps the score at `25`; failing contrast (`< 3.5:1`) or using a `'compact'` quiet zone caps the score at `74`. Grades map as `A` (`>= 90`), `B` (`>= 75`), `C` (`>= 55`), and `Risk` (`< 55`).
- **Automated Fixes (`FixActionKind`):** Emits one-click repairs (`boost-contrast`, `restore-margin`, `reduce-logo`, `boost-ec-high`, `sharpen-halftone`) wired directly to `handleApplyStressFix` in `src/App.tsx`.

### G. Exports, Framed Cards, Clipboard & State Persistence (`export.ts`, `storage.ts`)

- **QR Exports (`downloadQrFile`):**
  - **Classic Vector:** Uses `qr-code-styling` directly (`svg` vector output or `canvas`-rasterized `png` at `512`, `1024`, or `2048` px).
  - **Photo / Art QR:** Renders the halftone composition onto a square `<canvas>` for crisp `png` export, or wraps the PNG Data URL inside a viewBox-matched SVG container (`buildEmbeddedPhotoQrSvgString`) when `svg` is requested.
- **Framed Context Cards (`downloadFramedCardPng`):** Composites standalone **`1600×900` Keynote Slide** (`qrSize = 520`) and **`1080×1350` Print Card** (`qrSize = 620`) PNGs using `cardCopy` with `{domain}` template interpolation (`formatCardTemplateText`). When `renderMode === 'photo' && photoBleedMargin`, card frame padding collapses to `0` so full-bleed Photo QR cards remain borderless.
- **Clipboard (`copyQrPngToClipboard`, `copyTextToClipboard`):** Passes an async PNG `Promise<Blob>` directly inside `new ClipboardItem({ 'image/png': ... })` to preserve Safari user-gesture context, and provides an offscreen `readonly` `<textarea>` fallback for plain text copy.
- **Persistence (`storage.ts`):** Saves full drafts (including uploaded image Data URLs) in `localStorage` (`distridash_static_qr_state_v1`) and syncs a shareable UTF-8 Base64URL `#s=` hash via `history.replaceState`, stripping uploaded logos/photos exceeding `2048` chars from the URL fragment so bookmark links stay compact. Embed mode (`?embed=1`) coordinates height and dark/light theme synchronization through `../../shared/embed.ts`.

---

## 4. Verification Commands

Run locally from `tools/qr-code-generator/`:

```bash
# Run unit tests (7 test suites covering URL/UTM building, contrast, SVG normalization,
# QR options, ISO matrix analysis, Photo QR opt-in modes, and 6-axis jsQR verification)
npm test

# Typecheck (strict + noUnusedLocals + noUncheckedIndexedAccess) and production Vite build
npm run build
```
