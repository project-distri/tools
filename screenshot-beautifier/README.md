# Screenshot Beautifier & Browser Mockup Studio — DistriDash

100% client-side, deterministic Canvas 2D studio for framing product screenshots, multi-screen mockups, syntax-highlighted code snippets, social post/testimonial cards, App Store panoramas, batch screenshot queues, and keyframe/screen-recording motion exports—all without uploading user media to any server.

---

## Key Capabilities

### 1. Nine Creative Studio Modes (`StudioMode`)
- **Screenshot (`screenshot`)**: Drop or paste (`Cmd/Ctrl + V`) any PNG, JPEG, WebP, or SVG capture onto curated gradients, meshes, textures, or wallpapers with pixel/smooth sampling, manual crop (`CropModal`), border-transparency cleanup, corner radius, 3D tilt, and floor reflection.
- **Browser & Window Mockup (`browser`)**: Wrap captures in adaptive vector window chrome (`macOS` dark/light traffic lights, custom title bar, browser URL bar, or design canvas wireframes).
- **Device Mockup (`device`)**: Pair screenshots with photorealistic PNG device hardware mockups (`hw:<id>`, across phones, laptops, and watches) or vector device frames with automatic portrait/landscape rotation.
- **Multi-Screen (`multi`)**: Arrange up to multiple screens simultaneously in coordinated group topologies (`side-by-side`, stacked, fanned, overlapping) backed by `scene.slots`.
- **Social Post & Testimonial (`post`)**: Author crisp vector X/LinkedIn social post cards or 5-star customer testimonial cards with cover-fitted circular avatars, verified badges, highlighted `@mentions`/`#tags`/URLs, and engagement counts.
- **Code Studio (`code`)**: Paste TypeScript, TSX, Python, Rust, Go, and more; tokenize asynchronously via Shiki while measuring/drawing deterministically onto Canvas 2D or exporting infinitely sharp standalone `<svg>` (`exportCodeSvg`).
- **App Store / Play Store Panorama (`appstore`)**: Build 3–10 slide storefront sets (`SET_MIN_SLIDES`–`SET_MAX_SLIDES`) inspected side-by-side on the horizontal panoramic board (`Board.tsx`), flagged for portrait/landscape crop mismatches, and packaged into 24-bit opaque RGB PNG ZIPs (satisfying App Store Connect's no-alpha requirement).
- **Batch Processor (`batch`)**: Style dozens of screenshots at once with toggleable scope (`this screen` vs `all screens`), sparse per-item style overrides, and sequential ZIP packaging.
- **Motion & Screen Recording Clip Studio (`motion`)**: Animate screenshots, code cards, or social posts with periodic and entrance/exit keyframe presets, OR import `.mp4`/`.webm`/`.mov` screen recordings (up to `600s` / `1 GiB`), trim in/out points, mute/keep audio, and export animated `GIF` (`<= 30 fps`), `MP4` (H.264), or `WebM` (VP9) via WebCodecs.

### 2. Lighting, Color Intelligence & Composition
- **Curated Preset Gallery ("Style Jar", `G`) & Smart Shuffle (`S`)**: Browse categorized one-click looks (`auto`, `fruity`, `pastel`, `paper`, `minimal`, `deep`, `wallpaper`, `device`) or deterministically remix backdrops, 3D poses, frames, and shadow layers.
- **OKLCH Contrast-Guarded Auto-Beautify**: Samples screenshot edge luminance and transparency to generate six ranked looks (`vivid`, `curated`, `duotone`, `pastel`, `midnight`, `complement`) enforcing `MIN_EDGE_CONTRAST = 0.15` so light windows never melt into light backgrounds.
- **3D Tilt Joystick & Inverse-Homography Warp**: Interactive circular pitch/yaw joystick (`rotateX`/`rotateY`), 3x3 grid snap alignment, and CPU premultiplied trilinear mipmapped projective texture mapping soDOM preview and `4x` HiDPI exports match pixel-for-pixel.
- **Custom Multi-Stop Gradient Builder & Optical Overlays**: Add/edit multi-stop hex gradients, film grain, geometric patterns, focus vignettes, and soft optical shadow/light leaf overlays.

### 3. Annotations & Local Privacy Redaction
- **Vector Overlay Tools (`V/T/A/H/R/N/Z`)**: Move/select, Text captions, Arrows, Highlights, Rounded Rectangles, Numbered Step Badges, and Privacy Redactions (`blur`, `mosaic`, `frosted`, `box`, `solid`) anchored cleanly to cropped content coordinates.
- **On-Device OCR Secret Scanner**: Optional client-side `tesseract.js` WebAssembly scan (`ocrRedact.ts`) flags emails, UUIDs, IPv4 addresses, phone numbers, and common API token/JWT patterns and bakes redactions destructively into content pixels prior to clipping or 3D warping.
- **Interactive Stage Controls & Persistence**: Drag-pan/zoom stage (`Fit` or manual scale), click-to-highlight code lines (`StageNotes`), IndexedDB auto-saved draft state (`350 ms` debounce), `120`-step Zundo undo/redo history, reusable Brand Kits, and portable single-file `.studio.json` archives.

---

## Keyboard Shortcuts

| Key / Shortcut | Action |
|---|---|
| `Cmd/Ctrl + K` | Open Command Palette |
| `?` | Toggle Keyboard Shortcuts help |
| `Cmd/Ctrl + V` | Paste screenshot from clipboard (or press `Space` while empty) |
| `Cmd/Ctrl + Z` | Undo (`120`-entry coalesced history) |
| `Cmd/Ctrl + Shift + Z` | Redo |
| `G` | Open Style Gallery modal |
| `S` | Smart Shuffle style |
| `V` / `T` / `A` / `H` / `R` / `N` / `Z` | Arm Select / Text / Arrow / Highlight / Rectangle / Step Number / Redact tool |
| `Delete` / `Backspace` | Delete selected annotation |

---

## Development & Verification Commands

Run inside `screenshot-beautifier/` or via root `tools/` scripts:

```bash
# Typecheck strictly via tsc -b + build production bundle
npm --prefix screenshot-beautifier run build

# Run all Vitest test suites (steps 1–9)
npm --prefix screenshot-beautifier test

# Start Vite development server
npm run dev -- screenshot-beautifier

# Build all monorepo tools and run Cloudflare/size audits
npm run build && npm run audit
```
