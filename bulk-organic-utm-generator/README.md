# Bulk Organic UTM Generator

100% client-side, zero-backend multi-channel UTM generator built with React 19, TypeScript, Vite, Tailwind CSS v4, and Vitest for **DistriDash Tools** (`distridash/tools/bulk-organic-utm-generator`).

---

## Key Capabilities

- **22 curated organic channel presets** across **Reddit** (8 subreddits, 3 starter-selected), **X / Twitter** (Thread, Reply, Bio, Pinned), **Hacker News** (Show HN, HN Comment), **Email** (Newsletter, Cold Outreach, Signature, Onboarding / Drip), and expandable **More Organic Channels** (LinkedIn Post/Bio, Product Hunt Launch, Indie Hackers Post).
- **Bulk subreddit & custom channel input:** Paste comma-, semicolon-, whitespace-, or newline-delimited subreddits (`SaaS`, `r/SaaS`, `/r/SaaS/`, or full `reddit.com/r/...` URLs), custom X placements, and arbitrary custom `utm_source`/`utm_medium`/`utm_content`/`utm_term` rows—with automatic deduplication against curated Reddit presets.
- **GA4-safe parameter sanitization:** Strips diacritics via `NFKD` normalization, enforces lowercase (configurable), replaces whitespace/punctuation with `-` or `_`, collapses repeated separators, and flags any effective UTM parameter over `100` characters (`GA4_MAX_PARAM_LENGTH`).
- **Native `URL` query & `#hash` preservation:** Rejects unsafe schemes (`javascript:`, `data:`, `vbscript:`, `file:`, `mailto:`, `tel:`, `blob:`), auto-prefixes `http://` for localhost or `https://` for bare domains, preserves non-managed query parameters (including `ref`, `plan`, and `utm_id`) and trailing `#hash` fragments, and lets you choose between `overwrite` or `preserve` when the pasted URL already contains `utm_*` tags.
- **Optional Reddit Post + Comment split & per-row overrides:** Expand each selected subreddit into `_post` and `_comment` variants, and override `utm_content` or `utm_term` inline on any individual row.
- **Multi-format Copy All & safe CSV export:** Copy filtered or full link sets as plain URLs, a Markdown checklist, or Spreadsheet TSV—or export RFC-4180 CSV (`<campaign>-utm-links.csv`) with single-quote neutralization (`'`), mitigating formula injection on leading `=`, `+`, `-`, `@`, `\t`, or `\r` cells.
- **Bookmarkable `#s=` URLs & embed mode:** Debounced (`150 ms`) state persistence to `localStorage` and UTF-8 Base64URL `#s=` hash parameters (restored cleanly standalone or inside `?embed=1` iframes via `../../shared/embed.ts`).

---

## Project Structure

```text
bulk-organic-utm-generator/
├── index.html                        # Static shell & inline SVG favicon
├── package.json                      # Scripts & dependencies (React 19, Vite 8, Tailwind 4, Vitest 5)
├── vite.config.ts                    # base: './' for standalone or /embed/ subpath builds
├── ARCHITECTURE.md                   # Detailed subsystem, state, sanitization & export guide
└── src/
    ├── main.tsx                      # React root mount (#root)
    ├── App.tsx                       # Root state container, 150 ms persistence & 2-col layout
    ├── index.css                     # Tailwind CSS v4 + light/dark & html.embed rules
    ├── types/utm.ts                  # Domain interfaces & option unions
    ├── data/channels.ts              # 22 CHANNEL_PRESETS, GROUP_META & ToolState factories
    ├── lib/
    │   ├── sanitize.ts               # GA4 sanitization, bulk subreddit & X placement parsers
    │   ├── urlBuilder.ts             # Native URL validation, query/hash preservation & link builder
    │   ├── urlState.ts               # #s= Base64URL encoding, localStorage & theme sync
    │   ├── export.ts                 # Copy formats, RFC-4180 CSV + formula guard, Blob download
    │   └── __tests__/                # Vitest unit tests (export, sanitize, urlBuilder)
    └── components/
        ├── Header.tsx                # Standalone header vs compact ?embed=1 utility bar
        ├── UrlCampaignCard.tsx       # Step 1: destination URL, campaign/term & advanced options
        ├── ChannelPicker.tsx         # Step 2: presets, bulk subs, custom rows & Generate trigger
        ├── OutputWorkbench.tsx       # Output toolbar, filter tabs, Copy All menu & CSV export
        ├── LinkRow.tsx               # Segment-tinted URL card & inline row override editor
        └── DistriDashBridge.tsx      # Attribution CTA footer card
```

---

## Development, Testing & Build

Run commands directly inside `bulk-organic-utm-generator/`:

```bash
npm install          # Install workspace dependencies
npm run dev          # Start Vite dev server with HMR
npm test             # Run Vitest suite (3 files, 18 tests)
npm run test:watch   # Run Vitest in watch mode
npm run build        # Strict TypeScript project check (tsc -b) + Vite production build
npm run preview      # Preview production dist/ bundle locally
```

From the monorepo root (`tools/`), you can also run:

```bash
npm run dev -- bulk-organic-utm-generator   # Start HMR dev server for this tool
npm test                                    # Run tests across all monorepo tools
npm run build                               # Build all tools + inject embed bridge into dist/embed/
npm run preview                             # Preview standalone & simulated iframe embed host
```

`vite.config.ts` sets `base: './'` so the static `dist/` output works identically standalone, mounted under a subpath, or embedded via `dist/embed/bulk-organic-utm-generator/`.

---

## Extending the Tool

- **Add or edit channel presets:** Append entries to `CHANNEL_PRESETS` in `src/data/channels.ts` (and add a group style entry in `GROUP_META` + `ChannelGroupId` in `src/types/utm.ts` only if introducing a new category). Keep preset `id` values stable since they are stored in `#s=` bookmarks and `rowOverrides`.
- **Adjust sanitization rules or defaults:** Update `DEFAULT_OPTIONS` in `src/data/channels.ts` or normalization rules in `src/lib/sanitize.ts`, and verify coverage in `src/lib/__tests__/sanitize.test.ts`.
- **Add copy or export formats:** Extend `CopyFormat` in `src/types/utm.ts`, handle the new variant in `formatCopyAll()` (`src/lib/export.ts`), and register its dropdown label in `COPY_FORMAT_LABELS` (`src/components/OutputWorkbench.tsx`).
- **Deep dive:** Read [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the full state model, sanitization invariants, `#s=` encoding details, and CSV security rules.
