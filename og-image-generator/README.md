# Social Card (`og:image`) & Meta Tag Generator

100% client-side HTML5 Canvas `1200×630` PNG builder and Open Graph / X Card meta tag generator for **DistriDash Tools** (`og-image-generator`). Every canvas render, SVG logo normalization, WCAG contrast check, social feed mockup, PNG export, and meta tag snippet runs locally in the browser with zero backend calls or image uploads.

---

## Features

- **Crisp `1200×630` HTML5 Canvas Builder**:
  - **5 Layouts (`minimal`, `split`, `framed`, `terminal`, `editorial`)**: Clean hero, two-column product mockup, inset glass/paper frame, CLI-styled accent rail, and centered editorial layouts.
  - **8 Curated Color Themes + Custom Pickers**: Instant light & dark palettes (`Midnight Indigo`, `Clean Paper`, `Emerald Forest`, `Obsidian Blue`, `Sunset Ember`, `Mint Breeze`, `Violet Glow`, `Warm Ivory`) alongside custom `gradient`, `radial`, and `solid` background modes, 4 backdrop overlays (`none`, `dots`, `grid`, `glow`), and 3 font stacks (`sans`, `serif`, `mono`).
  - **Smart Wrapping & Overflow Guardrails**: Preserves explicit line breaks, wraps long tokens cleanly, clamps to per-template line limits with `…`, and alerts the editor when copy truncates.
  - **WCAG 2.1 Contrast Monitoring**: Automatically checks foreground text against both background stops on gradient/radial fills and warns when contrast drops below `3.0:1`.
- **Live Social Feed Previews**: Switch between the native `1200×630` **Card** (with optional `56 px` safe-margin guides), **X Post** (`summary_large_image`), **Slack** unfurl, and **LinkedIn** feed card mockups rendered directly from the canvas output.
- **100% Client-Side Brand Logos**: Drag-and-drop PNG, JPG, WebP, or SVG logos up to `5 MB` with square/rounded/circle clipping, `sm` (`48 px`) / `md` (`64 px`) / `lg` (`84 px`) sizing, an optional frosted white backing badge for dark transparent marks, and automatic SVG `width`/`height` normalization so Canvas exports never render `0×0` or taint.
- **Ready-to-Paste Meta Tags**: Generates escaped **HTML `<head>`** tags and **Next.js App Router `Metadata`** code snippets with crawler warnings for relative `og:image` paths, `localhost` URLs, headlines over `60` characters, and descriptions over `155` characters.
- **Local Persistence, Shareable Bookmarks & Embed Ready**: Automatically saves drafts to `localStorage`, syncs compact configurations into a Base64URL `#s=` bookmark hash, and supports `?embed=1` iframe hosting via `base: './'` in `vite.config.ts`.

---

## Project Structure

```text
og-image-generator/
├── index.html                   # Static Vite entry shell + inline SVG favicon
├── vite.config.ts               # Relative base (`./`) + React & Tailwind v4 plugins
├── ARCHITECTURE.md              # Detailed pipeline, layout, math & state guide
└── src/
    ├── App.tsx                  # Root state, debounced persistence, export & embed bridge
    ├── main.tsx                 # React 19 StrictMode mount
    ├── index.css                # Tailwind v4 setup + light/dark/embed base rules
    ├── types/socialCard.ts      # Card, Meta, Preset, Surface & Theme TypeScript types
    ├── data/presets.ts          # 5 template options, 8 palettes, default & example states
    ├── lib/
    │   ├── canvasRenderer.ts    # 1200×630 Canvas 2D renderer & text line wrapper
    │   ├── contrast.ts          # WCAG 2.1 luminance & contrast ratio helpers
    │   ├── export.ts            # Sanitized PNG blob download & clipboard helper
    │   ├── logoLoader.ts        # File validation, SVG dimension normalization & image decode
    │   ├── metaTags.ts          # Crawler linter & HTML / Next.js Metadata generators
    │   ├── storage.ts           # localStorage, Base64URL #s= hash & theme persistence
    │   └── __tests__/           # Vitest unit suites (renderer, contrast, SVG, meta tags)
    └── components/
        ├── Header.tsx           # Standalone sticky bar or compact embed action strip
        ├── CardControls.tsx     # Tabbed Content / Style / Meta URLs controls & PNG bar
        ├── CanvasPreview.tsx    # 1200×630 Canvas + X / Slack / LinkedIn live mockups
        ├── MetaTagOutput.tsx    # HTML / Next.js code block, warnings & copy action
        └── DistriDashBridge.tsx # Link card to DistriDash organic attribution
```

---

## Development, Tests & Build

Run from `og-image-generator/` (or via monorepo scripts from `tools/`):

```bash
# Install dependencies (from monorepo root or tool directory)
npm install

# Start Vite dev server
npm run dev

# Run Vitest unit test suites (4 files, 14 tests)
npm test

# Typecheck strictly (tsc -b) and build static bundle into dist/
npm run build

# Preview production build locally
npm run preview
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for a deep dive into the `1200×630` canvas rendering pipeline, template geometry, contrast formulas, SVG taint avoidance, and persistence mechanics.
