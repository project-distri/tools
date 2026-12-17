# MRR & Milestone Card Generator — DistriDash

100% client-side revenue milestone, growth trajectory, and channel-attribution social card builder for founders sharing transparent build-in-public updates on X, LinkedIn, and Product Hunt. Exports `2×` Retina PNGs directly in the browser, generates zero-AI companion launch post frameworks, and syncs live cards cleanly in bookmarkable URL hashes.

---

## Key Capabilities

### 1. Structured Revenue & Launch Workflows (`MilestoneControls.tsx`)
- **Three Visual Card Layouts (`CardLayoutMode`)**:
  - **Hero + Growth Curve (`hero-curve`)**: Highlights headline MRR/ARR metrics, period delta badges, stat pills, and a smooth Canvas 2D growth curve.
  - **Channel Attribution (`attribution`)**: Displays traffic/revenue channel mix (`<= 100%`) normalized cleanly via Hamilton largest-remainder rounding (`attributionMath.ts`).
  - **Launch Update (`launch-update`)**: Frames product launches, waitlist milestones, and changelog highlights.
- **12 Milestone Presets (`presets/milestones.ts`)**: One-click templates starting cleanly from blank inputs and a wireframe preview so founders customize without overwriting fake demo numbers.
- **Dual-Mode Growth Sparkline Engine (`engine/sparkline.ts`)**: Choose curated trajectories (`steady-climb`, `hockey-stick`, `breakout-spike`, `v-recovery`) or paste real comma/semicolon/newline-separated currency numbers (supports `$`, `€`, `£`, `¥` and `k`/`m` suffixes up to 36 points).
- **Credible Anti-Fake Verification Stance (`VerifiedBadgeModal.tsx`)**: Refuses to render self-stamped client-side "Verified MRR" checkmarks over arbitrary inputs; explains live Stripe telemetry verification cleanly.

### 2. Visual Themes, Ratios & Crisp Canvas Output (`CardPreviewStage.tsx`)
- **6 High-Contrast Themes (`presets/themes.ts`)**: Includes `Midnight Obsidian`, `Stripe Blurple`, clean light paper, green terminal, gradient glass, and copper palettes with contrast-checked pills and monograms (`contrast.ts`).
- **4 Feed-Tuned Aspect Ratios (`presets/ratios.ts`)**: `16:9` HD (`1600×900`), `16:9` X Native (`1200×675`), `1:1` Square (`1080×1080`), and `4:5` Portrait (`1080×1350`).
- **Custom Logo Validation & Grain Textures (`lib/logoLoader.ts`)**: Upload PNG, JPEG, WebP, or SVG product logos (`<= 4 MB`) decoded locally.
- **2× Retina PNG & Safari-Safe Clipboard (`lib/export.ts`)**: Waits for `document.fonts.ready` before painting offscreen at `2×` pixel scale (`3200×1800` for HD), and uses Promise-wrapped `ClipboardItem` synchronously on click so macOS/iOS Safari retains clipboard permission.
- **Auto-Save & Shareable URL State (`lib/storage.ts`)**: Persists active drafts to `localStorage` (`distridash_mrr_milestone_v1`) and encodes/restores full cards in portable base64url `#mrr=` URL hashes and `?preset=` query parameters.

### 3. Companion Zero-AI Post Writer & Indie Calculators (`PostWriterAndCalcs.tsx`)
- **Three Social Post Frameworks (`postTemplates.ts`)**: Generates *The Timeline*, *The Channel Breakdown*, and *The Lesson Learned* drafts populated directly from the active card's product name, milestone, delta, timeframe, and normalized channels.
- **Three Live Mini Calculators**: Instantly compute **ARR Run-Rate**, **Customers Needed for Target MRR**, and **Churn-Implied LTV / Customer Lifetime** alongside card creation.

---

## Development & Verification Commands

Run inside `mrr-milestone-card-generator/` or via root `tools/`:

```bash
# Strict TypeScript check + production bundle build
npm --prefix mrr-milestone-card-generator run build

# Run Vitest unit test suites (postTemplates, presetsAndHash, sparklineAndMath)
npm --prefix mrr-milestone-card-generator test

# Start Vite dev server
npm run dev -- mrr-milestone-card-generator

# Run monorepo tests, unified build, and asset audit
npm test && npm run build && npm run audit
```
