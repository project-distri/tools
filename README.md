# DistriDash Free Founder Distribution Tools

A zero-backend, 100% client-side monorepo of seven free browser utilities built by DistriDash for indie founders launching across Reddit, X, LinkedIn, Product Hunt, Hacker News, email, and print. Every tool compiles statically into a unified Cloudflare Workers static-assets bundle (`dist/`) with auto-discovered workspaces, optional iframe embedding, and local-first privacy.

---

## Included Tools (`tools.manifest.json`)

| Slug | Title | Tag | Primary Capability |
|---|---|---|---|
| `bulk-organic-utm-generator` | **Bulk Organic UTM Generator** | Attribution & Links | Paste one URL, set a campaign, and generate GA4-safe UTM links across Reddit, X, Show HN, and email in one click. |
| `og-image-generator` | **Social Card (og:image) & Meta Tag Generator** | Social & CTR | Design crisp `1200×630` Open Graph preview images and copy ready-to-paste HTML and X Card meta tags. |
| `qr-code-generator` | **Static QR Code Generator** | QR & Offline | Generate custom styled SVG and PNG QR codes with built-in UTMs and a center logo that never expire. |
| `screenshot-beautifier` | **Screenshot Beautifier & Browser Mockup Studio** | Visuals & Mockups | Paste any screenshot (`Ctrl+V`), frame it on curated mesh gradients with macOS or browser chrome, add arrows or irreversible blur, and export `2x`/`3x` PNG or WebP. |
| `carousel-maker` | **LinkedIn & X Carousel Maker** | Social & Content | Write or paste Markdown outlines, pick editorial themes with auto WCAG contrast, and export watermark-free LinkedIn PDFs and Instagram/X ZIPs. |
| `mrr-milestone-card-generator` | **MRR & Milestone Card Generator** | Social & Revenue | Create build-in-public revenue, growth-curve, and channel attribution milestone cards in `2x` PNG with companion launch post templates. |
| `screen-recorder-studio` | **Screen Recorder & Demo Studio** | Video & Demos | Record your screen, webcam, and audio 100% locally in your browser or offline PWA—with spring auto-zoom, rounded gradients, privacy blur, AI captions, and fast MP4/GIF export. |

Each tool directory maintains its own `README.md` (user capabilities, shortcuts, commands) and `ARCHITECTURE.md` (data flow, directory map, invariants).

---

## Workspace Structure

```text
tools/
├── bulk-organic-utm-generator/    # Attribution link builder (Vite + React + TypeScript)
├── og-image-generator/            # 1200x630 Open Graph canvas studio (Vite + React + TypeScript)
├── qr-code-generator/             # Static vector/raster & halftone QR studio (Vite + React + TypeScript)
├── screenshot-beautifier/         # 9-mode screenshot, mockup, code, post & motion studio
├── carousel-maker/                # Multi-platform editorial carousel PDF/ZIP studio
├── mrr-milestone-card-generator/  # Build-in-public MRR & attribution card studio
├── screen-recorder-studio/        # Local-first screen recorder, NLE editor & PWA
├── shared/
│   └── embed.ts                   # Shared ?embed=1 detection, parent theme sync & URL/hash helpers
├── scripts/
│   ├── tool-discovery.mjs         # Filesystem + tools.manifest.json tool auto-discovery
│   ├── dev-tool.mjs               # Single-tool Vite dev launcher
│   ├── test-all.mjs               # Monorepo Vitest runner
│   ├── build-all.mjs              # Unified dist/ builder + manifest + redirect generator
│   ├── preview-server.mjs         # Local HTTP preview server (default port 4173)
│   └── audit-dist.mjs             # Asset ceiling (< 25 MiB) & initial shell budget (< 2 MiB) verifier
├── tools.manifest.json            # Canonical display order and catalog metadata
├── wrangler.jsonc                 # Cloudflare Workers assets & route bindings
├── CONTRIBUTING.md                # Zero-wiring contributor instructions
└── package.json                   # Root workspace scripts
```

---

## Common Commands

Run from `/tools`:

```bash
# Run unit tests across every tool defining a "test" script
npm test

# Launch the Vite dev server for a single tool (auto-installs deps if missing)
npm run dev -- <tool-slug>

# Build all 7 tools into unified dist/ and verify wrangler.jsonc route warnings
npm run build

# Verify Cloudflare < 25 MiB per-asset limit, manifest completeness, and PWA shell budget (< 2 MiB)
npm run audit

# Start the local preview server (defaults to port 4173, or pass --port=<n>)
npm run preview
```

To typecheck all 7 TypeScript projects strictly:

```bash
for d in \
  bulk-organic-utm-generator \
  og-image-generator \
  qr-code-generator \
  screenshot-beautifier \
  carousel-maker \
  mrr-milestone-card-generator \
  screen-recorder-studio
do
  npx --prefix "$d" tsc -b || exit 1
done
```

---

## Unified Build, Routing & Embed Architecture

1. **Auto-Discovery (`scripts/tool-discovery.mjs`)**:
   - Scans top-level subdirectories (ignoring `node_modules`, `.git`, `.github`, `dist`, `extra`, `scripts`, `shared`, and dot-directories) for packages containing `scripts.build` in `package.json`.
   - Merges ordering and copy from `tools.manifest.json` with optional `pkg.distridash` overrides.
2. **Multi-Path Unified Packaging (`scripts/build-all.mjs`)**:
   - `/tools/<slug>/`: Primary standalone web application bundle for `distridash.com/tools/<slug>/`.
   - `/<slug>/`: Lightweight HTML/JS redirect forwarding direct slug visits to `/tools/<slug>/`.
   - `/embed/<slug>/`: Identical bundle with `scripts/embed-bridge.js` (`../_shared/embed-bridge.js`) injected into `<head>` for iframe embedding (`?embed=1`), automatic height `ResizeObserver` messaging (`distridash:embed-resize`), `data-embed-hide` chrome suppression, and live `distridash:theme` sync with `shared/embed.ts`.
   - Emits `dist/tools/manifest.json`, `dist/embed/manifest.json`, `dist/index.html`, `dist/tools/index.html`, `dist/embed/index.html`, and `dist/404.html`.
3. **Production Deployment & Audits (`wrangler.jsonc` & `scripts/audit-dist.mjs`)**:
   - `wrangler.jsonc` serves `./dist` via Cloudflare Workers assets (`html_handling: "auto-trailing-slash"`, `not_found_handling: "404-page"`) across explicit routes `distridash.com/tools/<slug>*` and `distridash.com/embed/*`.
   - `npm run audit` enforces that zero files in `dist/` reach `25 MiB` (`26,214,400` bytes), confirms every discovered tool appears in `dist/tools/manifest.json` and `wrangler.jsonc`, and verifies `screen-recorder-studio` ships `index.html`, `manifest.webmanifest`, `sw.js`, and `models/selfie_segmentation.onnx` while keeping initial HTML-referenced entry assets strictly under `2 MiB`.
