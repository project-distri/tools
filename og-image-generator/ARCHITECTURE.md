# Social Card (`og:image`) & Meta Tag Generator — Architecture Guide

This document describes the architecture, rendering pipeline, invariants, and module responsibilities of `og-image-generator`. Every design decision ensures zero-backend `1200×630` image generation, taint-free local SVG/raster logo rendering, WCAG contrast safety, and clean standalone or embedded operation.

---

## 1. High-Level System Data Flow

```
┌───────────────────────────┐    Debounced (150 ms)    ┌──────────────────────────────────┐
│ State & Persistence       │ ───────────────────────▶ │ localStorage + URL Hash (#s=...) │
│ presets.ts / storage.ts   │                          │ distridash_og_image_state_v1     │
│ App.tsx (root React state)│ ◀─────────────────────── │ (strips uploaded logos > 2048 B) │
└─────────────┬─────────────┘    Boot Hydration        └──────────────────────────────────┘
              │
              ├──────────────────────────────────────────────────────┐
              ▼                                                      ▼
┌─────────────────────────────────┐                    ┌──────────────────────────────────┐
│ Left Rail: CardControls.tsx     │                    │ Right Stage: Canvas & Metadata   │
│ • Content tab + Logo dropzone   │                    │ • CanvasPreview.tsx (4 surfaces) │
│   └─ logoLoader.ts (SVG norm)   │                    │   └─ canvasRenderer.ts (1200×630)│
│ • Style tab (5 templates, 8     │                    │ • MetaTagOutput.tsx              │
│   palettes, custom colors)      │                    │   └─ metaTags.ts (HTML/Next.js)  │
│   └─ contrast.ts (WCAG check)   │                    │ • export.ts (PNG / Clipboard)    │
│ • Meta URLs + PNG filename bar  │                    │ • DistriDashBridge.tsx           │
└─────────────────────────────────┘                    └──────────────────────────────────┘
```

---

## 2. Directory & Module Map (`src/`)

| Path | Responsibility | Key Exports |
|---|---|---|
| `src/main.tsx` | Mounts React 19 `StrictMode` root into `#root` and loads `src/index.css` | — |
| `src/App.tsx` | Root state container, `150 ms` debounced persistence, async logo decode (`active` guard), offscreen PNG export, and `shared/embed` integration | `App` |
| `src/types/socialCard.ts` | Authoritative TypeScript types for card config, meta config, presets, preview surfaces, and themes | `CardConfig`, `MetaConfig`, `SocialCardToolState`, `ColorPalettePreset` |
| `src/data/presets.ts` | Metadata for the 5 layouts, 8 curated palettes, blank defaults, and DistriDash launch example | `TEMPLATE_OPTIONS`, `COLOR_PALETTES`, `createInitialToolState`, `createExampleToolState` |
| `src/lib/canvasRenderer.ts` | Deterministic `1200×630` Canvas 2D drawing engine, text line wrapper, and safe-guide overlay | `OG_WIDTH`, `OG_HEIGHT`, `SAFE_MARGIN`, `wrapTextLines`, `renderSocialCardToCanvas` |
| `src/lib/contrast.ts` | WCAG 2.1 relative luminance, contrast ratio math, and two-stop card legibility check | `parseHexRgb`, `getRelativeLuminance`, `getContrastRatio`, `isDarkColor`, `evaluateCardContrast` |
| `src/lib/logoLoader.ts` | MIME/size validation (`5 MB`), SVG intrinsic dimension normalization, and `HTMLImageElement` loading | `normalizeSvgMarkup`, `readLogoFileToDataUrl`, `loadImageElement` |
| `src/lib/export.ts` | Client-side PNG blob export with filename sanitization and Clipboard API + `execCommand` fallback | `downloadCanvasAsPng`, `copyTextToClipboard` |
| `src/lib/metaTags.ts` | Crawler validation warnings (`https://`, `localhost`, length caps) and HTML / Next.js codegen | `RECOMMENDED_TITLE_LENGTH`, `RECOMMENDED_DESC_LENGTH`, `inspectMetaTags`, `generateHtmlMetaTags`, `generateNextJsMetadata` |
| `src/lib/storage.ts` | UTF-8 Base64URL `#s=` serialization, `localStorage` persistence, and theme resolution | `encodeStateToHash`, `loadInitialToolState`, `persistToolState`, `loadInitialTheme`, `saveTheme` |
| `src/components/Header.tsx` | Sticky standalone header or compact `?embed=1` action strip (`Try Example`, `Save Setup`, `Reset`, theme toggle) | `Header` |
| `src/components/CardControls.tsx` | Tabbed `Content` / `Style` / `Meta URLs` controls, drag-and-drop logo picker, contrast warning badge, PNG download bar | `CardControls`, `EditorTab` |
| `src/components/CanvasPreview.tsx` | Preview surface switcher (`Card`, `X Post`, `Slack`, `LinkedIn`) and optional `56 px` safe-margin guide toggle | `CanvasPreview` |
| `src/components/MetaTagOutput.tsx` | `HTML` / `Next.js` code viewer, inline crawler warning banner, and copy button | `MetaTagOutput` |
| `src/components/DistriDashBridge.tsx` | Attribution bridge card linking out to `distridash.com` with UTM parameters | `DistriDashBridge` |

---

## 3. `1200×630` Canvas Rendering Pipeline (`src/lib/canvasRenderer.ts`)

`renderSocialCardToCanvas(ctx, card, uploadedImg, options)` paints deterministically onto a `1200×630` (`OG_WIDTH × OG_HEIGHT`) 2D context with `SAFE_MARGIN = 56`:

1. **Clear & Background (`drawBackground`)**:
   - `'solid'`: fills `bgColor1`.
   - `'radial'`: paints solid `bgColor1` first, then composites an off-center radial gradient (`0.82 * W, 0.18 * H -> 0.65 * W, 0.40 * H`) from `bgColor2` to `bgColor1`.
   - `'gradient'`: diagonal linear gradient `(0, 0) -> (1200, 630)` from `bgColor1` to `bgColor2`.
   - **Ambient Accent Sheen**: overlays a top-right radial glow (`0.88 * W, 0.14 * H`, radius `500`) from `accentColor` at `0.24` alpha to `0` alpha.

2. **Pattern Overlay (`drawPattern`)**:
   - Chooses overlay ink via `isDarkColor(card.bgColor1)` (`#ffffff` on dark backgrounds, `#09090b` on light).
   - `'dots'`: `1.6 px` circles on a `36 px` grid starting at `(24, 24)` (`0.085` alpha).
   - `'grid'`: `60 px` `1 px` hairlines snapped onto `+0.5` pixel centers to avoid subpixel blur (`0.065` alpha).
   - `'glow'`: bottom-left radial orb (`0.18 * W, 0.86 * H`, radius `540`) using `accentColor` (`0.26` -> `0` alpha).

3. **Empty-State Placeholder Copy**:
   - When `badge`, `headline`, `subtext`, and `footerBrand` are all empty and `options.showSampleWhenEmpty` is `true` (default), muted sample copy (`'New Release'`, `'Your headline goes here'`, `'Add a crisp one-line summary so people know why to click.'`, `'yourdomain.com'`) is drawn at `0.65` primary / `0.48` muted alpha without mutating React form inputs.

4. **Word Wrapping (`wrapTextLines`)**:
   - Normalizes CRLF to LF, preserves explicit `\n` paragraph breaks, wraps on whitespace, character-splits oversized unspaced words (guaranteeing at least 1 character per line), and clamps overflowing blocks to `maxLines` with a trailing `…` trimmed to fit `maxWidth`.
   - Returns `{ headlineTruncated, subtextTruncated }` so `CardControls.tsx` can surface non-blocking overflow hints.

5. **Logo & Safe Guides (`drawLogo`, `drawSafeGuidesOverlay`)**:
   - Sizes map to `'sm' = 48 px`, `'md' = 64 px`, `'lg' = 84 px`; corner radii map to `'none' = 0`, `'rounded' = size * 0.22`, `'circle' = size / 2`.
   - Checks `uploadedImg.naturalWidth > 0` before calling `drawImage`, optionally draws an `rgba(255, 255, 255, 0.94)` backing plate with `12%` inner padding (`logoBackdrop`), and aspect-fits within the clipped rounded path.
   - Safe-zone guides draw a dashed `[10, 8]` `2 px` inset box at `56 px` when `options.showSafeGuides` is `true`.

### Export Cleanliness Invariant
`handleDownloadPng` in `src/App.tsx` allocates a fresh offscreen `<canvas width={1200} height={630}>` and calls `renderSocialCardToCanvas` with `showSafeGuides: false`, ensuring safe-margin guide lines never leak into downloaded PNG files even when toggled on in the preview stage.

---

## 4. Five Template Renderers

| Template ID | Label | Layout Geometry & Typography |
|---|---|---|
| `minimal` | **Minimal** (`Clean hero`) | Default layout at `x = 66`, `maxW = 1068`: logo + badge pill top row, `700 62 px` headline (max 3 lines, `74 px` leading), `400 28 px` subtext (max 2 lines, `39 px` leading), footer dot + `600 23 px mono` domain. |
| `split` | **Split** (`Two-column`) | Left column (`x = 64`, `w = 650`): badge, `700 54 px` headline (max 4 lines), `400 25 px` subtext (max 3 lines), mono footer. Right column (`x = 760`, `y = 64`, `384×502`): glass mockup frame with 3 window dots, enlarged logo (`max(size * 1.45, 92)`), and 3 accent skeleton bars (`164`, `118`, `86 px`). |
| `framed` | **Framed** (`Card frame`) | `44 px` outer margin enclosing a `28 px`-radius card (`rgba(9, 9, 11, 0.74)` dark / `rgba(255, 255, 255, 0.9)` light) with `2 px` accent stroke, `700 54 px` headline (max 3 lines), `400 26 px` subtext (max 2 lines; `28 px` / 3 lines if headline empty), and accent mono footer. |
| `terminal` | **Terminal** (`Accent rail`) | Full-height `14 px` left `accentColor` bar, `contentX = 78`, CLI-prefixed `> badge` pill, `700 58 px` headline (max 3 lines), `400 27 px` subtext (max 2 lines), and `$ footer` command prompt in `accentColor`. |
| `editorial` | **Editorial** (`Centered`) | Symmetrically centered along `x = 600` (`maxW = 1028`): stacked logo, centered pill, `700 60 px` centered headline (max 3 lines), `400 26 px` centered subtext (max 2 lines), and centered accent mono footer (resetting `ctx.textAlign = 'left'` afterward). |

---

## 5. WCAG 2.1 Contrast Check (`src/lib/contrast.ts`)

1. `parseHexRgb` accepts `#RGB` or `#RRGGBB` hex colors and returns `[r, g, b]` or `null`.
2. `getRelativeLuminance` linearizes each channel (`srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055)^2.4`) and computes `0.2126 * R + 0.7152 * G + 0.0722 * B`.
3. `isDarkColor(hex)` returns `true` when luminance `< 0.35`, intentionally higher than the `0.179` perceptual midpoint so saturated mid-dark backgrounds keep bright pattern overlays and pill borders.
4. `evaluateCardContrast(bgColor1, bgColor2, textColor, useTwoColors)` computes `minRatio = Math.min(getContrastRatio(bgColor1, textColor), getContrastRatio(bgColor2, textColor))` when `backgroundMode !== 'solid'`:
   - `minRatio >= 7` -> `'AAA'` (`isReadable: true`)
   - `minRatio >= 4.5` -> `'AA'` (`isReadable: true`)
   - `minRatio < 4.5` -> `'Low'` (`isReadable: minRatio >= 3`)
   When `isReadable` is `false` (`< 3.0`), `CardControls.tsx` displays the **Low text contrast** badge.

---

## 6. SVG Normalization & Canvas Taint Avoidance (`src/lib/logoLoader.ts`)

- **Upload Guards**: `readLogoFileToDataUrl` accepts only `image/png`, `image/jpeg`, `image/webp`, and `image/svg+xml` up to `5 MB` (`5 * 1024 * 1024` bytes).
- **SVG Dimension Normalization (`normalizeSvgMarkup`)**: Browsers frequently report `0×0` intrinsic dimensions when drawing an SVG lacking explicit `width` / `height` attributes onto `<canvas>`. `normalizeSvgMarkup` inspects `<svg ...>` attributes, extracts positive finite dimensions from a 4-number `viewBox` (`parts[2]`, `parts[3]`) or falls back to `256×256`, and injects missing `width="..."` / `height="..."` attributes before encoding.
- **Taint-Free Data URLs**: Normalized SVGs become self-contained UTF-8 Data URLs (`data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalized)}`), and raster images become base64 Data URLs via `FileReader.readAsDataURL()`. Because no external network URLs or cross-origin assets are drawn onto the canvas, `canvas.toDataURL()` and `canvas.toBlob()` never throw `SecurityError` from a tainted canvas.
- **Race Protection**: `App.tsx` tracks an `active` boolean inside its logo-decoding `useEffect` so slower `loadImageElement` promises never overwrite a newer logo selection.

---

## 7. Live Social Mockups (`src/components/CanvasPreview.tsx`)

`CanvasPreview` offers four preview tabs (`Card`, `X Post`, `Slack`, `LinkedIn`). The `1200×630` `<canvas>` stays mounted (using `className="hidden"` rather than conditional unmounting) when viewing social feed tabs so every edit renders to the 2D context and updates `mockupDataUrl` via `canvas.toDataURL('image/png')` with `showSafeGuides` forced off. `extractDisplayDomain` derives the displayed hostname from `meta.pageUrl` (stripping `www.`) or falls back to `card.footerBrand` / `'yourdomain.com'`.

---

## 8. HTML & Next.js Meta Tag Codegen (`src/lib/metaTags.ts` & `src/components/MetaTagOutput.tsx`)

- **Validation (`inspectMetaTags`)**:
  - Flags non-empty `og:image` values missing `http(s)://` (crawlers reject relative `/og-image.png` paths).
  - Flags `localhost` / `127.0.0.1` image URLs.
  - Flags `pageUrl` missing `http(s)://`.
  - Flags headlines exceeding `RECOMMENDED_TITLE_LENGTH` (`60` chars) and descriptions exceeding `RECOMMENDED_DESC_LENGTH` (`155` chars).
  - Normalizes `twitterHandle` with a leading `@`.
- **HTML Output (`generateHtmlMetaTags`)**: Escapes attributes with `escapeHtmlAttr` (`&`, `"`, `<`, `>`), outputs `<title>`, conditional description tags, Open Graph properties including fixed `1200×630` image dimensions, and X `summary_large_image` tags (plus `twitter:creator` when present).
- **Next.js App Router Output (`generateNextJsMetadata`)**: Escapes TypeScript single-quoted strings (`\\`, `'`) via `escapeTsString` and outputs a typed `Metadata` export ready for `layout.tsx` or `page.tsx`.
- **Clipboard Fallback (`src/lib/export.ts`)**: `copyTextToClipboard` uses `navigator.clipboard.writeText` when `window.isSecureContext` is true and falls back to an offscreen readonly `<textarea>` + `document.execCommand('copy')` inside restricted contexts.

---

## 9. Persistence, Bookmark Hashes & Embed Integration (`src/lib/storage.ts`)

- **Storage Keys & Prefix**: `distridash_og_image_state_v1`, `distridash_og_image_theme_v1`, and URL hash prefix `#s=`.
- **Boot Precedence (`loadInitialToolState`)**:
  1. Bookmark hash (`getInitialHashFromContext()` checks `window.location.hash`, then same-origin parent hash if `?embed=1`).
  2. `localStorage` (`distridash_og_image_state_v1`).
  3. Clean `createInitialToolState()`.
  Loaded payloads pass through `hydrateState` to merge over current defaults safely.
- **Debounced Write & URL Hygiene (`persistToolState`)**:
  - Debounced `150 ms` in `App.tsx`.
  - Compares serialized JSON against `DEFAULT_STATE_JSON`; when back to defaults, clears both `localStorage` and the URL hash.
  - `encodeStateToHash` encodes UTF-8 JSON via `TextEncoder` -> Base64URL (`encodeUtf8Base64Url`) so non-ASCII characters never fail `btoa()`, and strips `uploadedLogoDataUrl` when `> 2048` characters (reverting `logoMode` to `'sample'`) so shareable bookmark URLs stay compact.
- **Embed Bridge (`../../shared/embed.ts`)**:
  - `isEmbedMode()` adds `html.embed` (transparent background, `overflow-y: hidden` in `src/index.css`).
  - `subscribeToParentTheme` and `getInitialEmbedTheme` synchronize light/dark mode with the host page; `observeEmbedHeight` posts `distridash:embed-resize` heights via `ResizeObserver`.
