# Bulk Organic UTM Generator

100% client-side, zero-backend multi-channel UTM generator built with React, TypeScript (`.tsx`), Vite, and Tailwind CSS for **DistriDash Tools** (`distridash/tools/bulk-organic-utm-generator`).

## Features

- **Multi-channel organic presets**: Reddit subreddits (`r/SaaS`, `r/indiehackers`, `r/SideProject`, etc.), bulk custom subreddits, X (Thread, Reply, Bio, Pinned + custom), Show HN, Email, plus expandable LinkedIn / Product Hunt / Indie Hackers and custom channel rows.
- **GA4-safe sanitization**: Lowercase normalization, diacritic stripping, safe separator collapse, and subreddit URL parsing (`r/SaaS`, `/r/SaaS/`, `https://reddit.com/r/SaaS`).
- **Query & hash preservation**: Uses native `URL` parsing so existing non-UTM query parameters and trailing `#hash` anchors remain intact.
- **Copy All & CSV export**: Copy all as plain URLs, Markdown checklist, or Spreadsheet TSV, plus RFC-4180 CSV export with formula-injection protection.
- **Bookmarkable utility**: Setup state encodes into the URL hash (`#s=...`) and `localStorage` with zero backend calls.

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

`vite.config.ts` sets `base: './'` so the static `dist/` output works cleanly both standalone and mounted under a subpath such as `/tools/bulk-organic-utm-generator/`.
