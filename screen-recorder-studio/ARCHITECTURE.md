# Screen Recorder Studio — Architecture & Contributor Guide

This document explains how every subsystem in `screen-recorder-studio` works together so any engineer can read, debug, or extend the codebase quickly.

---

## 1. High-Level System Data Flow

```
┌───────────────────────────┐      Chunks (1-2s)      ┌──────────────────────────────┐
│ Capture Pipeline          │ ──────────────────────▶ │ Storage & Crash Recovery     │
│ displayCapture.ts         │                         │ chunkSink.ts (32 MiB OPFS)   │
│ audioMixer.ts (sink:none) │   On Stop / Import      │ recordingSpool.ts (15s ping) │
│ useRecorderController.ts  │ ───────────┬───────────▶│ projectPersistence.ts (IDB)  │
└───────────────────────────┘            │            └──────────────────────────────┘
                                         ▼
                           ┌──────────────────────────┐
                           │ Normalized Project Store │
                           │ schema/project.ts (Zod)  │
                           │ store/history.ts (3000)  │
                           │ store/useProjectStore.ts │
                           └─────────────┬────────────┘
                                         │ Subscribed by UI, GPU & Audio
         ┌───────────────────────────────┼───────────────────────────────┐
         ▼                               ▼                               ▼
┌─────────────────────┐      ┌───────────────────────┐      ┌─────────────────────────┐
│ Camera & Physics    │      │ Dual GPU Compositor   │      │ Export & AI Workers     │
│ springMassDamper.ts │      │ WebGpuCompositor.ts   │      │ exportWorker.ts (MP4/   │
│ cameraMath.ts       │      │ WebglFallbackComp.ts  │      │ WebM/GIF/Stems ZIP)     │
│ cursorPipeline.ts   │      │ maskHomography.ts     │      │ captionWorker.ts        │
│ hoverAnalysis.ts    │      │ renderLoop.ts         │      │ pocketTtsWorker.ts      │
└─────────────────────┘      └───────────────────────┘      └─────────────────────────┘
```

---

## 2. Directory & Module Map (`src/`)

| Folder | Purpose | Key Files |
|---|---|---|
| `src/styles/` | Design tokens & tactile CSS components (Crisp Zinc Light & Obsidian Zinc Dark, SF Pro Display typography) | `tokens.css`, `studio.css` |
| `src/state/` | Volatile UI shell state (active workspace tab, inspector section, toast notifications, modal flags, document theme sync) | `useShellStore.ts` |
| `src/schema/` | Authoritative Zod v4 document schema (`StudioProject`) and contiguous non-overlapping span arithmetic (`clampSpanAgainstNeighbours`, ripple delete, speed repacking) | `project.ts`, `spanMath.ts` |
| `src/store/` | Undo/redo stack (`3,000` snapshot limit with structural object interning and continuous drag coalescing) + Zustand actions | `history.ts`, `useProjectStore.ts` |
| `src/capture/` | Screen/window/tab capture constraint ladder, `createMediaRecorderWithFallback` MIME/timeslice fallback, Chromium `sinkId: "none"` audio mixing, Document PiP HUD, still grabs, instant canvas compositing, optional Companion Extension telemetry listener | `useRecorderController.ts`, `displayCapture.ts`, `audioMixer.ts`, `chunkSink.ts`, `documentPip.tsx`, `extensionBridge.ts`, `instantCompositor.ts`, `stillCapture.ts` |
| `src/storage/` | Origin Private File System (`OPFS`) `32 MiB` chunk caching, IndexedDB project persistence, crash-durable chunk spooling (`15 s` heartbeat, `180 s` live recovery window, metadata-only boot scan via `countOrphanedCrashSpools` / `listOrphanedRecordingSpoolMetadata`) | `opfsSourceCache.ts`, `projectPersistence.ts`, `recordingSpool.ts`, `storageWorker.ts` |
| `src/compositor/` | Dual-tier GPU rendering (`WebGPU` WGSL shaders with automatic `device.lost` recovery fallback to `WebGL2` GLSL 300 es & Canvas 2D), `renderLoop` scrub throttling (`33 ms` + `150 ms` high-res settle), `3×3` inverse planar homographies, webcam layout sizing, and curated scene/wallpaper presets | `WebGpuCompositor.ts`, `WebglFallbackCompositor.ts`, `overlayRenderer.ts`, `maskHomography.ts`, `renderLoop.ts`, `webcamLayout.ts`, `presets.ts`, `cropMath.ts`, `types.ts` |
| `src/physics/` | Closed-form analytic spring-mass-damper camera integration, click/UI-hover auto-zoom heuristics, and cursor velocity smoothing | `springMassDamper.ts`, `cameraMath.ts`, `cursorPipeline.ts`, `autoZoom.ts`, `hoverAnalysis.ts`, `hoverAnalysisWorker.ts` |
| `src/camera-ai/` | Zero-idle-cost webcam background segmentation (`256×144 @ <= 30 Hz`), union-find island cleanup, temporal EMA stabilization, and color-guided edge matting | `webcamEffectProcessor.ts`, `segmentationWorker.ts`, `maskRefinement.ts`, `guidedMatteCpu.ts` |
| `src/audio/` | Live audio preview synchronization across sped/trimmed clips, WSOLA pitch-preserving time stretching (`0.25x–4x`), BS.1770 loudness matching (`-16 LUFS` with 4x oversampled `-2 dBTP` true-peak limiting), 5-band Float64 Voice EQ, de-clicker, RNNoise denoiser, input foley synthesis, and 99.5th-percentile waveform extraction | `useAudioPreviewSync.ts`, `inputSounds.ts`, `waveformExtractor.ts`, `waveformWorker.ts`, `dsp/loudness.ts`, `dsp/timeStretch.ts`, `dsp/voiceEnhance.ts` |
| `src/ai/` | Opt-in local speech-to-text caption generation, `.SRT`/`.VTT`/canvas subtitle rendering, word-level ripple transcript cutting, Kyutai Pocket TTS 100M CPU voiceover synthesis, and Zero-Key/BYOK timeline copilot | `captionWorker.ts`, `captionRenderer.ts`, `pocketTtsWorker.ts`, `byokAssistant.ts` |
| `src/export/` | WebCodecs H.264/VP9 hardware encoder with bounded frame queue backpressure, synchronous frame/audio packet interleaving for `StreamTarget`, H.264 AVC level binary patcher, NV12 4:2:0 packer, 256-color/1-bit transparent (`rgba4444`) GIF encoder, and multi-stem ZIP exporter | `exportWorker.ts`, `backpressure.ts`, `gifExporter.ts`, `rgbaToNv12.ts`, `stemsExporter.ts` |
| `src/lib/` & `src/hooks/` | Origin-verified iframe `?embed=1` theme synchronization (`isAllowedParentThemeOrigin`) and NLE keyboard shortcut dispatcher | `embed.ts`, `useEditorShortcuts.ts` |
| `src/pwa/` & `vite-plugins/` | Progressive Web App install lifecycle, browser capability probing, storage persistence checks, Service Worker AI cache stats, and build-time `sw.js` precache manifest injection | `pwaUtils.ts`, `usePwaInstall.ts`, `swPrecache.mjs` |
| `src/components/` | React 19 workspaces (`CaptureWorkspacePreview`, `StudioWorkspacePreview`, `ProjectsWorkspacePreview`), left-rail inspectors (`PlaybackSpeedSlider`), tactile sliders/segmented pills/3D joystick controls, NLE timeline tracks, timestamped note markdown editing (`NoteMarkdownEditor`), and modals | `Header.tsx`, `StageCompositorView.tsx`, `CanvasInspector.tsx`, `AudioAndCaptionsPanel.tsx`, `CameraEffectsControls.tsx`, `ExportModal.tsx`, `ByokCopilotModal.tsx`, `ui/*`, `inspector/*`, `timeline/*` |
| `companion-extension/` | Standalone Manifest V3 Chrome extension adding live webpage cursor telemetry and DOM element privacy blurring (`< 3 KB` content bootstrap) | `manifest.json`, `service-worker.js`, `popup.js`, `content/*` |

---

## 3. Core Architectural Decisions & Coordinate Conventions

### A. 3D Orbit Tilt, Joystick & Homography Alignment
3D camera tilt (`appearance.tilt3dDeg`: `{ x, y }` in degrees clamped to `[-25, 25]`) must match identically across **four surfaces**:
1. Circular **`TiltJoystick`** (`src/components/ui/TiltJoystick.tsx`)
2. Miniature CSS-3D window preview (**`TiltStagePreview`** & **`TransformsGallery`**)
3. Real-time **WebGPU / WebGL2 GPU stage** (`computeProjectedFootageQuad` in `src/compositor/maskHomography.ts`)
4. **Interactive 4-corner Privacy Mask handles** (`MaskGimbalOverlay.tsx`)

In `computeProjectedFootageQuad`:
- Depth axis `+z2` goes **away from the camera** (`w = dist / (dist + z2)`).
- Positive `tiltXDeg` pulls the top edge (`ly < 0`) toward the camera and pushes the bottom edge (`ly > 0`) away.
- Positive `tiltYDeg` pulls the right edge (`lx > 0`) toward the camera and pushes the left edge (`lx < 0`) away.
- Standard CSS 3D uses `+Z` pointing **toward** the viewer, so CSS previews apply `rotateX(${-tiltXDeg}deg) rotateY(${-tiltYDeg}deg)`. That guarantees dragging right/up on the joystick turns both the mini CSS-3D window card AND the GPU canvas cleanly toward the direction you dragged.

Inside the GPU shaders (`compositeFrame.wgsl` & `WebglFallbackCompositor.ts`), Heckbert's `squareToQuad` builds a forward `3×3` homography matrix `M` (`unit card UV -> stage UV`) which is analytically inverted (`invM`) on CPU and uploaded via uniform buffers. This avoids triangle-mesh diagonal UV interpolation artifacts and keeps 4-corner privacy masks pinned onto screen coordinates through simultaneous zoom + 3D rotation.

### B. Dual-Tier GPU Compositor & Idle-Aware Render Loop
- `StageCompositorView.tsx` initializes `WebGpuCompositor` asynchronously and falls back cleanly to `WebglFallbackCompositor` (`webgl2` -> `canvas2d` when no WebGL2 context exists). `WebGpuCompositor` also attaches a `device.lost` recovery hook so mid-session GPU context drops fall back automatically to WebGL2 / Canvas 2D without blanking the stage.
- Inside `WebGpuCompositor.ts`, `usesLayerFilters(...)` chooses per frame between two precompiled WGSL fragment entrypoints:
  - `fs_main_plain`: Fast bypass when zoom minification ratio `<= 2.19`, motion blur is off, and high-res settle detail isn't needed.
  - `fs_main_full`: Enables `2.2x–2.8x` rotated shrink-ring anti-shimmer supersampling, 16-tap dithered directional motion blur during fast zoom/pan velocities, and FSR-1 RCAS sharpening once paused (`150 ms` settle pass via `renderLoop.ts`).
- `renderLoop.ts` automatically suspends rendering when `document.hidden` is true, throttles interactive parameter scrubbing at `33 ms` (~30 Hz), and schedules a `150 ms` high-res settle frame when scrubbing stops.

### C. Closed-Form 2D Camera Physics
Instead of accumulating timestep-dependent Euler deltas (which drift differently at 24 fps, 30 fps preview, and 60 fps MP4 export), `springMassDamper.ts` solves the exact differential equation across all four physical regimes (`underdamped`, `critically-damped`, `overdamped`, `overdamped-degenerate`). Sampling any timestamp `playheadMs` via `ZoomTransformTimeline.sample(timeMs)` produces deterministic pan/zoom frames regardless of scrubber jump order.

### D. 3,000-Entry Structural-Sharing Undo/Redo & Coalescing
`src/store/history.ts` maintains up to `MAX_EDITOR_HISTORY_ENTRIES = 3000` timeline snapshots. Unchanged track regions, notes, and appearance objects are reference-interned (`areDeepEqual`) between snapshots to bound memory growth. Continuous pointer interactions (slider drags, 3D joystick drags, timeline pill edge trims, mask corner drags) pass `{ coalesce: true }` so intermediate drag frames overwrite the top draft state rather than flooding the undo stack with hundreds of micro-steps; pointer release commits `{ coalesce: false }`.

### E. Crash-Safe Media Spooling & Service Worker Isolation
- Active capture pipelines write media chunks in bounded queues (`DEFAULT_MAX_PENDING_CHUNK_BYTES = 32 MiB`) via OPFS SyncAccessHandle or IndexedDB chunk stores.
- At startup, `countOrphanedCrashSpools` / `listOrphanedRecordingSpoolMetadata` inspect IndexedDB session metadata without reading or reassembling chunk `Blob`s in RAM until the user explicitly chooses to recover or import a crashed take.
- If a capture runs in a background tab where Chromium throttles timers (`15 s` heartbeat), `RECORDING_SPOOL_LIVE_MIN_IDLE_MS = 180_000 ms` (`3 min`) protects active takes from premature orphan cleanup.
- `vite-plugins/swPrecache.mjs` (`injectSwPrecacheManifest`) stamps the build hash and hashed Vite asset manifest into `dist/sw.js` during `vite build`. At runtime, `public/sw.js` separates caches into `distridash-recorder-shell-<hash>` (core static shell) and `distridash-recorder-models-v1` (lazy-downloaded `.wasm` / `.onnx` AI weights stored cache-first only after explicit opt-in).

---

## 4. UI Craftsmanship & Zero-Flicker Rules

- **Tactile Primitives (`src/components/ui/StudioControls.tsx`):**
  - `SegmentedPill`: Measures active tab geometry in `useLayoutEffect` + `ResizeObserver` and suppresses transitions (`.no-anim`) during mount or resize so pills never wobble on page load.
  - `TactileSlider`: Uses rAF pointer-event coalescing (`pendingXRef`), `setPointerCapture`, and `onLostPointerCapture` cleanup so high-polling-rate mice never saturate React/WebGPU state updates.
- **No Unbounded Blur Over GPU Canvases:** Interactive panels floating directly over the live WebGPU/WebGL2 stage use solid/tinted Crisp Zinc tokens (`var(--rs-surface)`) rather than live `backdrop-filter` passes over animating GPU swapchains, avoiding Chromium composite-layer stalls and flicker.
- **Theme Continuity:** Light (`#fafafa` / `#f1f2f5` / `#ffffff`) and Dark (`#09090b` / `#0f0f13` / `#131316`) tokens share `distri-studio-theme` storage and parent `distridash:theme` iframe `postMessage` synchronization (`src/lib/embed.ts`).
