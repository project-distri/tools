# Screenshot Beautifier — Architecture & Contributor Guide

This document describes the scene graph, deterministic Canvas 2D renderer, worker thumbnail pipeline, editor state management, and multi-mode subsystem boundaries in `screenshot-beautifier`.

---

## 1. High-Level Rendering & State Flow

```text
┌──────────────────────────────┐     UpdateOpts (coalesce/transient)     ┌──────────────────────────────┐
│ Editor UI & Interactions     │ ───────────────────────────────────────▶│ Zustand + Zundo + Immer      │
│ LeftRail / TiltJoystick /    │                                         │ src/state/store.ts           │
│ StageShell / ActionDock      │◀────────────────────────────────────────│ 120-step history + IDB draft │
└──────────────────────────────┘            Subscribed slices            └──────────────┬───────────────┘
                                                                                        │
        ┌───────────────────────────────────┬───────────────────────────────────────────┼───────────────────────────────┐
        ▼                                   ▼                                           ▼                               ▼
┌───────────────────┐           ┌───────────────────────┐                 ┌──────────────────────────┐      ┌────────────────────────┐
│ Stage Preview     │           │ Offscreen Thumbnails  │                 │ Static / Code Exports    │      │ Motion & Video Exports │
│ StageShell.tsx    │           │ ThumbService          │                 │ exportSceneBlob          │      │ exportAnimation        │
│ 96 MiB LRU cache  │           │ thumbs.worker.ts (3x) │                 │ 64 MiB LRU cache         │      │ renderVideoAnimation   │
│ scale [0.2 .. 2]  │           │ 160-bitmap LRU        │                 │ PNG/WebP/JPEG/SVG/ZIP    │      │ gifenc / mediabunny    │
└─────────┬─────────┘           └───────────┬───────────┘                 └─────────────┬────────────┘      └───────────┬────────────┘
          │                                 │                                           │                               │
          └─────────────────────────────────┴─────────────────────┬─────────────────────┴───────────────────────────────┘
                                                                  ▼
                                               ┌────────────────────────────────────┐
                                               │ Pure Engine: layoutAny &           │
                                               │ renderScene (src/engine/render/*)  │
                                               │ ContentRenderers + Vector/HW Frame │
                                               │ + Premultiplied 3D Homography      │
                                               └────────────────────────────────────┘
```

---

## 2. Directory & Module Map (`src/`)

| Folder | Responsibility | Key Modules |
|---|---|---|
| `src/styles/` | Semantic design tokens and sculpted workbench CSS primitives | `tokens.css`, `studio.css` |
| `src/state/` | Zustand + Zundo history store, IndexedDB/localStorage draft & brand kit persistence, asset cache/preloading, thumbnail React hook | `store.ts`, `assets.ts`, `thumbs.ts` |
| `src/engine/scene/` | Normalized JSON scene types (`SCENE_VERSION = 1`), factory defaults, immutable patch/diff utilities, layout metadata, multi-screen slot adapters | `types.ts`, `defaults.ts`, `patch.ts`, `layouts.ts`, `slots.ts` |
| `src/engine/layout/` | Pure geometry layout calculator in logical `1000 cu` card space, caption typographic layout, multi-screen group formation engine | `layout.ts`, `caption.ts`, `group.ts` |
| `src/engine/render/` | Pure Canvas 2D compositor (`renderScene`), `Mat3` projective texture warp (`perspective.ts`), byte-budgeted `RenderCache` LRU, background/shadow/card/annotation/content registries, CSS gradient parser, DPR font helpers | `render.ts`, `perspective.ts`, `cache.ts`, `background.ts`, `backdrop.ts`, `card.ts`, `content.ts`, `shadow.ts`, `annotations.ts`, `cssGradientCanvas.ts`, `draw.ts`, `env.ts`, `fonts.ts`, `measure.ts` |
| `src/engine/frames/` | Self-registering vector frame families (`window`, `browser`, `device`, `laptop`, `canvas`) and photorealistic PNG chassis registry (`hw:*`) | `registry.ts`, `kinds.ts`, `specs.ts`, `hardware.ts`, `framesData.ts`, `types.ts` |
| `src/engine/math/` | Deterministic `Mat3` projective algebra, OKLab/OKLCH color math, geometry primitives, box blur, vector path builders, deterministic PRNG | `matrix.ts`, `color.ts`, `geometry.ts`, `blur.ts`, `path.ts`, `random.ts` |
| `src/engine/palette/` & `analysis/` | Median-cut color quantization, edge luminance analysis, backdrop suggestion, contrast-guarded Auto-Beautify recipes, Smart Shuffle | `extract.ts`, `quantize.ts`, `suggest.ts`, `beautify.ts`, `tone.ts` |
| `src/engine/presets/` | Curated backdrops, mesh gradients, optical light/shadow overlays, shadow recipes, and one-click art-directed style presets (`STYLE_BASE` merges) | `styles.ts`, `backgrounds.ts`, `gradient.ts`, `meshGradients.ts`, `overlays.ts`, `shadows.ts` |
| `src/engine/code/` & `post/` | Pluggable `ContentRenderer` implementations for syntax-highlighted Code Studio windows (plus vector `<svg>` export) and Social/Testimonial Post cards | `code/render.ts`, `code/svg.ts`, `code/themes.ts`, `code/languages.ts`, `code/presets.ts`, `post/render.ts`, `post/themes.ts` |
| `src/engine/input/` & `assets/` | Content-addressed media hashing/ingestion, video asset descriptors, per-frame video replacement, and local `tesseract.js` OCR secret redaction | `input.ts`, `ocrRedact.ts`, `assets/types.ts` |
| `src/engine/appstore/` | 3–10 slide Store panorama builder, portrait/landscape crop mismatch detection, opaque 24-bit RGB PNG encoder, CRC32 & `fflate` ZIP packager | `set.ts`, `pack.ts`, `crc32.ts` |
| `src/engine/batch/` | Multi-screenshot batch queue with sparse per-item `StyleOverrides` (`EditScope`) and multi-file ZIP exporter | `batch.ts`, `style.ts` |
| `src/engine/animation/` & `video/` | Keyframe timeline evaluator (`pinCanvas` scale stabilization), easing curves, 2-pass `gifenc` quantization, WebCodecs/Muxed MP4/WebM export, clip trimming & audio planning via `mediabunny` | `timeline.ts`, `presets.ts`, `easing.ts`, `export.ts`, `gif.ts`, `video.ts`, `clip.ts`, `video/import.ts`, `video/export.ts` |
| `src/engine/project/` & `export/` | Single-file `.studio.json` serialization/deserialization (with Brand Kits & base64 chunks) and static PNG/WebP/JPEG/clipboard exporter | `project.ts`, `projectHelpers.ts`, `export.ts` |
| `src/lib/` | Shiki dynamic highlighting & line metadata, off-thread `OffscreenCanvas` thumbnail worker pool & protocol, theme embed helpers, ghost utility | `code/*`, `thumbs/*`, `embed.ts`, `ghost.ts` |
| `src/components/` | React workbench UI (`LeftRail`, `StageShell`, `Header`, `ActionDock`, `CommandPalette`, `CandyJarModal`, `Board`, `Timeline`, `CropModal`, `GradientEditor`, mode inspectors, tactile UI controls) | `editor/*`, `ui/*` |
| `src/tests/` | Nine focused Vitest suites (`step1Foundation` through `step9RenderPerformance`) verifying math, engine, frames, palette, redaction, modes, and performance invariants | `step1Foundation.test.ts` … `step9RenderPerformance.test.ts` |

---

## 3. Core Architectural Invariants & Rendering Conventions

### A. Bit-Identical Pure Rendering Across Contexts
- `layoutScene`, `layoutAny`, `renderScene`, and `renderToCanvas` (`src/engine/render/render.ts`) avoid browser DOM globals and obtain Canvas contexts exclusively through `RenderEnvironment` (`src/engine/render/env.ts`).
- The exact same code executes inside the live interactive DOM `<canvas>` (`StageShell.tsx` with a `96 MiB` LRU `RenderCache`), the `OffscreenCanvas` Web Worker pool (`thumbs.worker.ts`), headless Vitest harnesses, and isolated high-DPI export buffers (`64 MiB` LRU `RenderCache`).
- Pluggable content types (`"code"`, `"post"`) self-register via `registerContentRenderer` so layout, rounding/clipping, shadows, 3D tilt, floor reflections, annotations, and Motion keyframes operate identically on images, videos, code cards, and testimonial posts.

### B. Card-Unit (`1000 cu`) Coordinates & Inverse-Homography 3D Warp
- Screen content scales into normalized `1000`-unit card geometry (`hardwareMetrics()` uses `1140 cu` on the longer axis for devices and `1040 cu` for watches).
- Forward projection matrices (`Mat3`) map card space to logical pixels and output physical pixels (`D = diag(scale, scale, 1) * cardToCanvas`).
- When 3D tilt is non-zero (`layout.perspective`), `warpPerspective` inverts the projective `3×3` homography on premultiplied RGBA buffers and computes per-pixel Jacobian minification (`sqrt(|det(M)| / sw^3)`) to blend adjacent `2x` mip levels (`0..4`), eliminating curved-corner dark fringes and animated shimmer.

### C. Destructive Privacy Redaction Before Geometric Transforms
- Redaction regions (`kind === "redact"`) are stored in normalized `[0..1]` content coordinates.
- Inside `src/engine/render/content.ts`, `applyRedactionToContext` executes BEFORE card corner clipping, hardware framing, or inverse-homography tilt—meaning heavy Gaussian blur, pixel mosaic, frosted blur, and solid masking bake directly into source pixels so original bytes never remain recoverable underneath rotated CSS transforms or exported pixels.

### D. Thumbnail Off-Thread Isolation & Memory Discipline
- `ThumbService` (`src/lib/thumbs/service.ts`) runs up to `3` concurrent jobs in `thumbs.worker.ts` (when `Worker`, `OffscreenCanvas`, and `transferToImageBitmap` exist), downscaling transferred images to at most `720px` and holding at most `MAX_ENTRIES = 160` `ImageBitmap`s in an LRU map (calling `.close()` upon eviction). When workers are unavailable, it falls back seamlessly to `requestIdleCallback` with a `24 MiB` `RenderCache`.
- Motion and video exports (`animation/export.ts`, `video/export.ts`) cap frame sides at `3840px`, enforce even pixel dimensions for H.264/VP9 4:2:0 encoders, freeze `pinCanvas` output dimensions so periodic tilt presets never jitter canvas bounds, and inject frame timestamps cleanly via `withVideoFrame(assets, assetId, frameImage, n)`.

### E. State History, Coalescing & `.studio.json` Portability
- `useStudioStore` (`src/state/store.ts`) tracks `{ scene, mode, selection }` via Zundo temporal middleware capped at `120` entries, persists working drafts to IndexedDB at `350 ms` debounce (`DRAFT_STORAGE_KEY`), and supports `coalesce` sliding windows (`600 ms`) for slider drags plus `{ transient: true }` for non-undoable async Shiki token hydration or live scrub playback.
- `.studio.json` project archives (`src/engine/project/project.ts`, format `"distridash.studio.project"` v2) bundle scenes, batch queues, App Store sets, reusable Brand Kits, and `0x8000`-chunked base64 user media blobs while skipping `"builtin:*"` assets.
