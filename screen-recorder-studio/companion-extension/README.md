# DistriDash Studio Companion (Optional Chrome Extension)

100% optional, zero-backend Manifest V3 (`minimum_chrome_version: 116`) companion extension for [DistriDash Screen Studio](https://distridash.com/tools/screen-recorder-studio/).

The main web app & PWA work completely on their own. Installing this companion adds three external-tab superpowers:

1. **Click-to-Blur Privacy Masking**: Click any sensitive DOM element (API keys, emails, customer tables) on external web tabs to blur it before/during capture — and send its normalized bounding box straight into Studio's timeline mask track.
2. **Live Telestrator Ink**: Smooth quadratic Bézier screen annotation pen with 5 high-contrast colors and automatic 2.5 s ink fade-out.
3. **External Tab Cursor & Click Telemetry**: Records normalized pointer trajectories & click timestamps across tabs and streams them back to the Studio tab over origin-verified `window.postMessage` / `BroadcastChannel`.

## Load Unpacked in Chrome / Edge / Brave

1. Open `chrome://extensions` and toggle **Developer mode**.
2. Click **Load unpacked** and select this `companion-extension/` folder.

## Security & Telemetry Bounds

- `web_accessible_resources` sets `use_dynamic_url: true` so overlay assets use per-session dynamic extension URLs rather than static ID-fingerprintable paths.
- `service-worker.js` enforces `!sender?.tab` on `companion-command` actions so arbitrary webpage scripts cannot invoke `ALLOWED_OVERLAY_COMMANDS` (`toggle-blur`, `toggle-draw`, `show-toolbar`).
- `content/overlay.js` throttles mousemove sampling (`16 ms`), bounds buffered telemetry (`MAX_CURSOR_SAMPLES = 100_000`, `MAX_MASK_RECTS = 200`), and deduplicates bundles relayed to Studio tabs.
