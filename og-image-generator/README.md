# Social Card (`og:image`) & Meta Tag Generator

100% client-side HTML5 Canvas `1200×630` PNG builder and Open Graph / X Card meta tag generator for **DistriDash Tools** (`distridash/tools/og-image-generator`).

## Features

- **Crisp `1200×630` HTML5 Canvas Builder**: Renders 5 founder-ready templates (`Minimal`, `Split`, `Framed`, `Terminal`, `Editorial`), 8 curated palettes + custom gradient/radial/solid color pickers, vector pattern overlays (`dots`, `grid`, `glow`), and smart multi-line wrapping.
- **Live Social Feed Previews**: Switch between raw `1200×630` Canvas (with optional 56px safe-zone guides), **X (Twitter)** `summary_large_image` card, **Slack** embed, and **LinkedIn** feed preview.
- **100% Client-Side Logo Support**: Drag-and-drop PNG, JPG, WebP, or SVG logos locally (with automatic SVG dimension normalization so Canvas exports never break or taint).
- **Ready-to-Paste Meta Tags**: Generates escaped **HTML `<head>`** and **Next.js App Router `Metadata`** snippets with relative-URL and character-length guardrails.
- **Zero Backend & Subpath Ready**: `vite.config.ts` sets `base: './'` so static `dist/` deploys cleanly under `/tools/og-image-generator/` or standalone.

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
