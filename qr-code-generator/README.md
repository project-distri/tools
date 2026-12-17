# Static QR Code Generator (Never Expires)

Create customizable SVG, PNG, and halftone Photo / Art QR codes with built-in optional UTM tagging, center logos, framed Slide Deck & Print Card exports, and real-time client-side scannability stress verification—100% in your browser with zero redirect servers or expiring trials.

## Capabilities

- **Never-Expiring Direct Encoding:** Bakes your canonical `http://` or `https://` URL directly into the ISO/IEC 18004 QR matrix—no intermediate link shorteners, accounts, or redirect traps.
- **Built-In Query & Hash-Safe UTM Builder (`src/lib/urlBuilder.ts`):** Toggle UTM tracking on with quick surface presets (`Conference Slide`, `Print Flyer / Sticker`, `YouTube / Video`, `Booth / Packaging`) while automatically sanitizing tags (`NFKD` diacritic stripping, lowercase URL-safe slugs) and preserving existing non-UTM query parameters and `#hash` fragments.
- **Two Rendering Engines:**
  - **Classic Vector (`src/lib/qrOptions.ts`):** Crisp SVG and high-resolution PNG codes with 8 color themes, custom foreground/background pickers, diagonal linear gradients, 5 dot styles, and 3 corner finder styles.
  - **Photo / Art QR (`src/lib/halftoneQrRenderer.ts`):** Client-side 3×3 center-probed halftone blending over 5 built-in procedural art scenes (`Nordic Aurora`, `Sunset Dune`, `Emerald Canopy`, `Cyber Horizon`, `Blossom Wash`) or uploaded photos (`<= 12 MB`, auto-downscaled to `<= 1024 px` WebP). Includes opt-in **Full-bleed image outer border** (`photoBleedMargin`) and **Micro-dots for clear photo** (`photoClearDots`) controls while protecting 7×7 corner finders.
- **Center Logo & Automatic ECC Boosting (`src/lib/matrixAnalyzer.ts`, `src/lib/logoLoader.ts`):** Embed a sample mark or upload `PNG`, `JPG`, `WebP`, or `SVG` logos (`<= 5 MB`, auto-injecting missing SVG `width`/`height` attributes from `viewBox`). Automatically promotes Reed-Solomon error correction to Level `H` (`30%` recovery) when a logo or Photo QR mode is active.
- **Pre-Export 6-Axis Scannability Stress Lab (`src/lib/scanVerifier.ts`):** Verifies the rendered `512 px` RGBA canvas buffer in real time using `jsqr` across 6 simulated failure conditions—clean & `180 px` distance downscale, 2-pass `3×3` focus/dot-gain blur, `×0.42` dim-light contrast crush, off-finder specular glare & shadow, `18°` oblique tilt, and quiet-zone/contrast (`>= 3.5:1`) structure—emitting an `A`–`Risk` grade and one-click Quick Fix actions.
- **Context Mockups, Framed Exports & Bookmarkable State (`src/lib/export.ts`, `src/lib/storage.ts`):** Preview inside `QR Code`, `Slide Deck`, and `Print Card` mockups with editable copy (`{domain}` template support); export standalone **SVG** or **PNG** (`512`, `1024`, `2048` px), copy PNG to clipboard, download framed **`1600×900` Slide PNG** or **`1080×1350` Card PNG** assets, and share or restore configurations via `#s=` bookmark URLs and `localStorage`.

## Development

```bash
npm install
npm run dev
```

## Build & Tests

```bash
npm test
npm run build
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for a deep dive into the ISO matrix analyzer, halftone Photo QR pipeline, 6-axis stress verifier, and export subsystems.
