# Screen Recorder & Demo Studio — DistriDash

100% client-side, zero-watermark, zero-account browser & Progressive Web App (PWA) screen recorder and non-linear video studio built for product demos. Every frame capture, spring camera animation, 3D perspective composite, AI segmentation, transcription/voiceover pass, and WebCodecs MP4/WebM/GIF export runs entirely inside the user's browser with zero server uploads.

> **Free Forever:** Works unrestricted inside Chrome, Edge, Brave, and Arc tabs, with optional one-click PWA installation (`manifest.webmanifest` + Service Worker) for dedicated standalone windows, SSD persistent quota, and offline AI/WASM caching.

---

## Key Capabilities

### 1. Multi-Source Capture & Instant Workspace (`Record` Tab)
- **Four Capture Targets:** Entire Laptop Screen (`Display`), Single Application Window (`Window`), Browser Tab with optional native tab audio (`Tab`), or crisp PNG `Snapshot` frame grabs (copy-to-clipboard + handoff to Screenshot Beautifier).
- **Two Capture Topologies:**
  - **Studio Multi-Track:** Records full-resolution screen + isolated webcam streams directly into separate crash-safe disk chunks so you can add spring zooms, cursor smoothing, privacy masks, and AI camera cutout non-destructively after stopping.
  - **Instant Export:** Composites rounded bezels and webcam bubble live on an offscreen canvas (`instantCompositor.ts`) for one-click download as soon as you stop recording.
- **Audio Hardware Safety:** Combines display/tab audio and microphone input via an offscreen `AudioContext` (`sinkId: "none"`, `DynamicsCompressorNode` `-1.5 dBFS` soft limiter, RMS mic VU meter) to prevent Bluetooth hands-free (`HFP`) sample-rate drops and echo loops.
- **Presenter Utilities:** Pre-roll countdown (`0s / 3s / 5s`), always-on-top **Document Picture-in-Picture** mini controller (`documentPip.tsx`), and interactive floating **Teleprompter** (`TeleprompterOverlay.tsx`).
- **Crash-Safe Storage Spooling:** Streams chunks in `32 MiB` bounded queues into OPFS/IndexedDB with `15 s` liveness heartbeats and metadata-only interrupted-session detection at startup (`countOrphanedCrashSpools` / `scanOrphanedCrashSpools`).

### 2. Non-Destructive NLE Video Studio (`Studio Editor` Tab)
- **Scene & Live GPU Compositor (`StageCompositorView.tsx`):**
  - Dual-tier hardware pipeline preferring **WebGPU (`WGSL`)** with automatic `device.lost` recovery fallback to **WebGL2 (`GLSL 300 es`)** and **Canvas 2D**.
  - **3×2 Stage Looks:** Curated presets (`Minimal`, `macOS Glass`, `3D Showcase`, `Daylight`, `Launch Pop`, `Full Bleed`).
  - **Wallpaper, Framing & 3D Orbit:** Aspect presets (`16:9`, `9:16`, `1:1`, `4:5`, `21:9`), L⁴ squircle corners, macOS/Browser chrome frames, liquid-glass specular rim lighting, directional motion blur, plus interactive **3D Tilt Joystick**, miniature **CSS-3D Drag Card**, and categorized **3D Transform Presets** (`Popular`, `Basic`, `Dramatic`, `Iso`).
- **Spring Camera Zooms & Cursor Choreography:**
  - Closed-form damped harmonic spring solver (`springMassDamper.ts` across all 4 physical regimes) sampled at arbitrary timestamps without Euler timestep drift.
  - Quick focus targets (`TL`, `TR`, `CTR`, `BL`, `BR` or click-to-aim on canvas), `Soft / Smooth / Crisp / Snap / Cut` spring curves, plus click/UI-hover auto-zoom analysis (`hoverAnalysisWorker.ts`).
  - Cursor smoothing pipeline and deterministic synthetic input foley sound packs (`mechanical`, `laptop`, `soft-pop`, `mouse-click`).
- **On-Device Webcam Effects & Privacy Redaction:**
  - Opt-in segmentation (`segmentationWorker.ts`, `256×144 @ <= 30 Hz`, lazy-cached `./models/selfie_segmentation.onnx`) with union-find refinement, `MaskRefiner`, and color-guided edge matting (`guidedMatteCpu.ts`) powering **Soft Bokeh**, **Transparent Cutout**, and **Custom Backdrops**.
  - Interactive 4-corner **Privacy Masks** (`Blur`, `Pixelate`, `Solid`, `Spotlight`) locked into footage coordinates through Heckbert `3×3` inverse projective homographies (`maskHomography.ts`) so masks never drift under zoom or 3D tilt.
- **Audio Mastering, Local AI Captions & No-Mic Voiceover:**
  - Integrated `-16 LUFS` loudness matching with 4x oversampled `-2 dBTP` true-peak limiting (`loudness.ts`), 5-band Float64 Voice EQ + mouth de-clicker + RNNoise denoiser (`voiceEnhance.ts`), WSOLA pitch-preserving clip speed stretching (`0.25x–4x` via `timeStretch.ts`), and `-10 dB` automatic music ducking.
  - Opt-in **Auto-Captions** (`Moonshine Tiny` / `Whisper Tiny` local ASR), clickable/deletable word-cut ripple transcript editor, `.SRT`/`.VTT` subtitle exports, and **No-Mic Mode (Kyutai Pocket TTS 100M architecture)** local voiceover synthesis (`pocketTtsWorker.ts`).
- **AI Timeline Copilot (`ByokCopilotModal.tsx`):** Zero-key local NLP parser or direct browser-to-provider OpenAI / Anthropic / Gemini structured Zod edits (all `Ctrl/Cmd+Z` undoable).
- **3,000-Entry Undo/Redo NLE Timeline:** Expandable multi-track timeline (`Screen`, `Zooms`, `Masks`, `Webcam`, `Audio/CC`) with waveform visualization, draggable/resizable zoom & mask pills (`clampSpanAgainstNeighbours`), clip splitting, ripple deletion, horizontal zoom, and timestamped Markdown chapter notes (`NotesDrawer.tsx`).

### 3. Local OPFS Project Library (`Local Projects` Tab)
- Stores multi-GB MP4/WebM/MOV media in `32 MiB` chunked OPFS/IndexedDB streams (`opfsSourceCache.ts`, `projectPersistence.ts`).
- Surfaces interrupted recording crash-recovery banners, search filtering, origin disk quota telemetry, `navigator.storage.persist()` requests, and SW AI weight cache management.

### 4. Multi-Format Export (`ExportModal.tsx` + `exportWorker.ts`)
- **MP4 (H.264 + AAC)** with `installAvcLevelClamp`, binary `mp4` AVC level patching (`patchMp4AvcLevel`) for broad iOS/Safari compatibility, and synchronous video/audio packet interleaving during direct disk streaming (`showSaveFilePicker` + `StreamTarget`).
- **WebM (VP9 + Opus)** with adaptive WebCodecs queue backpressure (`getExportBackpressureProfile`) and optional `NV12` `4:2:0` planar packing (`rgbaToNv12.ts`).
- **Animated GIF** via 256-color palette quantization (`gifExporter.ts` + `gifenc`), including 1-bit `rgba4444` transparency for transparent-backdrop recordings.
- **Raw Stems ZIP** (`stemsExporter.ts` via `fflate`) packaging screen, webcam, audio stems, project JSON, Markdown chapters, `.srt`, and `.vtt`.

---

## Keyboard Shortcuts (`Studio Editor`)

| Key / Shortcut | Action |
|---|---|
| `Space` / `K` | Play / Pause timeline preview |
| `J` / `L` | Seek playhead `±2000 ms` |
| `S` | Split active clip at playhead |
| `Z` | Insert Zoom block at playhead |
| `Delete` / `Backspace` | Ripple-delete selected Zoom, Mask, or Clip |
| `1`, `2`, `3`, `4` | Insert Quick Zoom punch at playhead (`1.5x`, `2.0x`, `2.5x`, `3.2x`) |
| `N` | Toggle Timestamped Markdown Notes drawer |
| `?` / `Escape` | Toggle Shortcuts cheat sheet / cancel stage drag & clear selection |
| `ArrowLeft` / `ArrowRight` | Nudge playhead `±200 ms` (hold `Shift` for `±1000 ms`) |
| `Cmd/Ctrl + Z` | Undo (up to `3,000` structural-sharing history entries) |
| `Cmd/Ctrl + Shift + Z` / `Ctrl + Y` | Redo |

---

## Development & Verification Commands

Run inside `screen-recorder-studio/` or via monorepo scripts from `tools/`:

```bash
# Typecheck strictly (strict + noUnusedLocals + noUncheckedIndexedAccess)
npm --prefix screen-recorder-studio run typecheck

# Run full unit test suite (18 suites, 106 tests via Vitest)
npm --prefix screen-recorder-studio test

# Start local dev server
npm --prefix screen-recorder-studio run dev

# Build all monorepo tools + verify asset count & 25 MiB Cloudflare limit
npm test && npm run build && npm run audit
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for a complete subsystem guide, coordinate math reference, and module map.
