# Contributing to DistriDash Free Tools

Contributors and teammates **only need this repository** (`tools`). You do **not** need access to the private `landing-page` repository to build, test, or verify embedded behavior.

---

## Quick Commands

```bash
# Run unit tests across all tools
npm test

# Build all tools + auto-inject embed bridge + generate dist/embed/manifest.json
npm run build

# Start Vite HMR dev server for a single tool
npm run dev -- <tool-slug>

# Preview all tools standalone AND inside a simulated distridash.com embed host
npm run preview
```

Open `http://127.0.0.1:4173` from `npm run preview` to test:
- **Mock Embed Host (`/preview/<tool-slug>`)**: Dark/Light theme switching, Desktop/Tablet/Mobile widths, live `iframe` auto-resize (`distridash:embed-resize`), and zero-scrollbar transparent rendering.
- **Standalone Mode (`/embed/<tool-slug>/`)**: Exact static assets served by Cloudflare Workers on `distridash.com/embed/<tool-slug>/`.

---

## Adding a New Tool (Zero Wiring Required)

1. Create a new folder `<tool-slug>/` (Vite + React + TypeScript + Tailwind, matching existing tools) with `"build": "tsc -b && vite build"` (and optional `"test": "vitest run"`) in its `package.json` and `base: './'` in `vite.config.ts`.
2. Add optional metadata in `tools.manifest.json` (or inside your tool's `package.json` under `"distridash": { "title": "...", "tag": "...", "description": "..." }`).
3. **Do not copy any embed plumbing**:
   - `npm run build` automatically discovers your folder, compiles it, copies it into `dist/embed/<tool-slug>/`, and injects `embed-bridge.js` so `?embed=1`, transparent background, parent theme sync, and `ResizeObserver` height posting work automatically.
   - To hide a standalone logo bar or page header only when embedded, put `data-embed-hide` on that element (or import helpers from `../../shared/embed` for custom compact embed headers).
4. Run `npm test`, `npm run build`, and check `http://127.0.0.1:4173/preview/<tool-slug>` via `npm run preview` before opening a PR.
