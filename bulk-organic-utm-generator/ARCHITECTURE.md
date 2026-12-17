# Bulk Organic UTM Generator — Architecture & Contributor Guide

This document explains the internal data model, sanitization pipeline, native `URL` preservation invariants, client-side state serialization, export safety guards, and UI workflow of `bulk-organic-utm-generator`.

---

## 1. High-Level System Architecture

`bulk-organic-utm-generator` is a 100% client-side React + TypeScript + Vite application with zero backend dependencies. All URL parsing, tag normalization, link generation, bookmark persistence, and CSV/clipboard exports run synchronously in the browser.

```
┌────────────────────────────────────────────────────────────────────────────┐
│ Persisted State & Embed Context (src/lib/urlState.ts, ../../shared/embed)  │
│  Restore priority: #s=<base64url> hash -> localStorage -> default starter  │
│  Persist (150 ms debounce): localStorage + history.replaceState('#s=...')  │
└─────────────────────────────────────┬──────────────────────────────────────┘
                                      ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ ToolState (src/App.tsx, src/types/utm.ts, src/data/channels.ts)            │
│  destinationUrl · campaign · globalTerm · selectedPresetIds                │
│  customSubreddits · customXPlacements · customRows · rowOverrides          │
│  options (separator, lowercase, xSource, redditMedium, policy, variants)   │
└──────────────┬───────────────────────────────────────┬─────────────────────┘
               │                                       │
               ▼                                       ▼
┌──────────────────────────────┐        ┌────────────────────────────────────┐
│ inspectDestinationUrl()      │        │ sanitizeUtmValue()                 │
│ (src/lib/urlBuilder.ts)      │        │ (src/lib/sanitize.ts)              │
│  • Rejects unsafe schemes    │        │  • NFKD diacritic stripping        │
│  • Auto-prefixes http/https  │        │  • Lowercase & separator collapse  │
│  • Splits preserved vs utm_* │───────▶│  • Edge punctuation trim           │
│  • Extracts #hash fragment   │        └──────────────────┬─────────────────┘
└──────────────┬───────────────┘                           │
               └───────────────────┬───────────────────────┘
                                   ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ generateAllLinks() & buildUtmUrl() (src/lib/urlBuilder.ts)                 │
│  4-stage ordered assembly -> deduplication -> rowOverrides -> GA4 warnings │
│  Emits GeneratedUtmLink[] with 4-part UrlVisualSegments                    │
└──────────────┬───────────────────────────────────────┬─────────────────────┘
               │                                       │
               ▼                                       ▼
┌──────────────────────────────┐        ┌────────────────────────────────────┐
│ OutputWorkbench & LinkRow    │        │ Export & Clipboard (src/lib/export)│
│  • Group filter tabs         │        │  • formatCopyAll (urls/md/tsv)     │
│  • Syntax-tinted URL box     │        │  • escapeCsvCell (RFC-4180 +       │
│  • Inline utm_content / term │        │    formula-injection prefix guard) │
│    override editor           │        │  • Blob download / textarea fallbk │
└──────────────────────────────┘        └────────────────────────────────────┘
```

---

## 2. Module Map (`src/` & Shared Bridge)

| Path | Responsibility |
|---|---|
| `src/main.tsx` | Mounts `<App />` inside `React.StrictMode` onto `#root`. |
| `src/vite-env.d.ts` | Vite client ambient type declarations (`/// <reference types="vite/client" />`). |
| `src/index.css` | Tailwind CSS v4 import, class-based `.dark` variant, Crisp Zinc light/Obsidian dark base styles, and `html.embed` transparent no-scroll rules. |
| `src/types/utm.ts` | Authoritative TypeScript domain models (`ToolState`, `SanitizeOptions`, `ChannelPreset`, `ParsedUrlResult`, `UrlVisualSegments`, `GeneratedUtmLink`, `RowOverride`, etc.). |
| `src/data/channels.ts` | 22 curated `CHANNEL_PRESETS` across 5 groups, 6 `GROUP_META` UI style records, `DEFAULT_OPTIONS`, `createInitialToolState()`, and `createExampleToolState()`. |
| `src/lib/sanitize.ts` | `GA4_MAX_PARAM_LENGTH` (`100`), `sanitizeUtmValue()`, `parseSubredditTokens()`, `parseCustomXPlacement()`, and `isGa4LengthSafe()`. |
| `src/lib/urlBuilder.ts` | `inspectDestinationUrl()`, `buildUtmUrl()`, and `generateAllLinks()`. |
| `src/lib/urlState.ts` | `#s=` UTF-8 Base64URL serialization, defensive `hydrateToolState()`, `localStorage` persistence, and theme hydration. |
| `src/lib/export.ts` | `formatCopyAll()` (`urls`, `markdown`, `tsv`), `escapeCsvCell()`, `buildCsvContent()`, `downloadCsv()`, and `copyTextToClipboard()`. |
| `src/App.tsx` | Top-level state owner, `150 ms` persistence debounce, derived memos (`parsedUrl`, `sanitizedCampaign`, `generatedLinks`), channel/override handlers, and 12-column responsive layout. |
| `src/components/Header.tsx` | Sticky standalone header (nav, DistriDash link, Try Example, Save Setup, Reset, Theme toggle) or compact right-aligned embed action bar (`isEmbed`). |
| `src/components/UrlCampaignCard.tsx` | Step 1 card: destination URL input with live inspection badges, `utm_campaign`/`utm_term` inputs + live preview, and collapsible Advanced Formatting Options. |
| `src/components/ChannelPicker.tsx` | Step 2 card: preset chips with per-group `All`/`Clear`, bulk subreddit parser (with newline-to-comma paste handling), custom X placements, collapsible More/Custom rows, and 1-click Generate CTA. |
| `src/components/OutputWorkbench.tsx` | Live output toolbar: link counter, multi-format Copy All split dropdown, Export CSV button, group filter tabs, empty states, and `LinkRow` list. |
| `src/components/LinkRow.tsx` | Individual generated link card with parameter chips, syntax-tinted clickable URL segments, copy/test actions, GA4 warnings, and inline `utm_content`/`utm_term` override editor. |
| `src/components/DistriDashBridge.tsx` | Attribution callout footer card linking to `distridash.com` with UTM tags. |
| `../../shared/embed.ts` | Monorepo iframe embed helper handling `?embed=1`, parent theme sync, `ResizeObserver` height messages, and parent-aware bookmark/hash resolution. |

---

## 3. State Model (`ToolState`)

All user inputs and configuration flags live inside a single JSON-serializable `ToolState` object in `src/App.tsx`:

```ts
interface ToolState {
  destinationUrl: string;
  campaign: string;
  globalTerm: string;
  selectedPresetIds: string[];
  customSubreddits: CustomSubreddit[];
  customXPlacements: CustomXPlacement[];
  customRows: CustomChannelRow[];
  rowOverrides: Record<string, RowOverride>;
  options: SanitizeOptions;
}
```

### Curated Presets & Starter Pack (`src/data/channels.ts`)
`CHANNEL_PRESETS` defines **22 presets** organized into 5 display groups:
- **`reddit` (8):** `r/SaaS`*, `r/indiehackers`*, `r/SideProject`*, `r/Entrepreneur`, `r/startups`, `r/microsaas`, `r/webdev`, `r/marketing` (`utmSource: 'reddit'`, `utmMedium: 'social'`, `utmContent: 'r_<slug>'`).
- **`x` (4):** `Thread / Post`*, `Reply / Comment`*, `Profile Bio`, `Pinned Post` (`utmSource: 'x'`, `utmMedium: 'social'`).
- **`hackernews` (2):** `Show HN Post`*, `HN Comment` (`utmSource: 'hackernews'`, `utmMedium: 'community'`).
- **`email` (4):** `Newsletter`*, `Cold Outreach`, `Email Signature`, `Onboarding / Drip` (`utmMedium: 'email'`).
- **`more` (4):** `LinkedIn Post`, `LinkedIn Bio`, `Product Hunt Launch`, `Indie Hackers Post` (collapsed by default inside *More Organic & Custom Channels*).

\* Presets marked `defaultSelected: true` (**7 total**) form the starter selection returned by `createInitialToolState()`. `createExampleToolState()` populates `https://distridash.com/?ref=launch#pricing`, `'V2 Launch Week!'`, 8 preset IDs (`x-bio` plus the 7 starter presets), and one custom subreddit (`r/nextjs`).

### `SanitizeOptions` & `DEFAULT_OPTIONS`

| Option | Type / Values | Default | Effect |
|---|---|---|---|
| `separator` | `'-' \| '_'` | `'-'` | Delimiter replacing spaces and punctuation runs in `sanitizeUtmValue`. |
| `lowercase` | `boolean` | `true` | Lowercases ASCII letters to prevent analytics row splits (`Reddit` vs `reddit`). |
| `xSource` | `'x' \| 'twitter'` | `'x'` | Overrides `utm_source` across all `x` presets and `customXPlacements`. |
| `redditMedium` | `'social' \| 'organic_social'` | `'social'` | Overrides `utm_medium` across all `reddit` presets and `customSubreddits`. |
| `existingUtmPolicy` | `'overwrite' \| 'preserve'` | `'overwrite'` | Controls whether generated `utm_*` tags replace or defer to existing managed `utm_*` params on the pasted URL. |
| `includeRedditCommentVariant` | `boolean` | `false` | Expands each selected subreddit into separate `(Post)` (`_post`) and `(Comment)` (`_comment`) rows. |

### Row-Level Overrides (`rowOverrides`)
`rowOverrides` is keyed by the deterministic `GeneratedUtmLink.id`:
- Preset rows: `preset.id` (or `${preset.id}__comment` when `includeRedditCommentVariant` is enabled).
- Custom subreddits: `custom-sub-${sub.slug}` (or `custom-sub-${sub.slug}__comment`).
- Custom X placements: `placement.id` (`x-custom-<timestamp>-<rand>`).
- Custom channel rows: `custom-row-${row.id}`.

`generateAllLinks()` checks `override?.utmContent !== undefined` and `override?.utmTerm !== undefined` rather than truthiness so clearing an override input to `""` explicitly suppresses a default or `globalTerm`, whereas clicking **Reset** deletes the key (`null`) and restores default/global inheritance.

---

## 4. GA4 Sanitization Rules (`src/lib/sanitize.ts`)

`sanitizeUtmValue(raw, { separator, lowercase })` transforms arbitrary human input into clean ASCII slugs:

1. **Trim & empty guard:** `raw.trim()`; returns `""` immediately if empty.
2. **Diacritic stripping:** `trimmed.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')` decomposes accented characters (e.g., `Café` -> `Cafe`) so diacritics drop while base ASCII letters stay intact.
3. **Optional lowercasing:** Applied when `lowercase !== false` (default `true`).
4. **Punctuation/space replacement:** `normalized.replace(/[^a-zA-Z0-9_-]+/g, separator)` turns spaces, emojis, slashes, and punctuation into `separator` while preserving existing `-` and `_` characters (so curated slugs like `r_saas` and `show_hn` retain their underscores even when `separator === '-'`).
5. **Repeated separator collapse:** Collapses 2+ consecutive occurrences of the chosen `separator` down to 1.
6. **Edge trimming:** `normalized.replace(/^[-_]+|[-_]+$/g, '')` strips leading/trailing hyphens or underscores left by outer punctuation.

### Specialized Input Parsers & Warnings
- **`parseSubredditTokens(rawInput)`:** Splits bulk entries on `/[\s,;]+/`, extracts `<subName>` from full or partial `reddit.com/r/<subName>` URLs or strips leading slashes / `r/` prefixes / trailing paths, keeps `[a-zA-Z0-9_]`, deduplicates case-insensitively on `slug = cleanName.toLowerCase()`, and outputs `{ slug, display: 'r/' + cleanName }`. Note: in `ChannelPicker.tsx`, `onPaste` converts newlines into `, ` because single-line `<input>` elements strip line breaks on paste; `App.tsx` also cross-checks parsed slugs against Reddit presets to activate matching presets instead of duplicating them as custom chips.
- **`parseCustomXPlacement(rawInput, config)`:** Strips leading `@` / `#` characters for clean display labels, then runs `sanitizeUtmValue` to build `contentSlug`.
- **`GA4_MAX_PARAM_LENGTH = 100`:** `isGa4LengthSafe()` and `generateAllLinks()` flag any effective `utm_*` value exceeding 100 characters with a non-blocking warning (`<param> exceeds 100 chars`).

---

## 5. Native `URL` Query & Hash Preservation (`src/lib/urlBuilder.ts`)

### Validation (`inspectDestinationUrl`)
1. **Empty input:** Returns `{ isValid: false, error: null, ... }` so blank initial states do not show an error banner.
2. **Dangerous scheme guard (before auto-prefixing):** `DISALLOWED_SCHEMES_RE` (`/^(javascript|data|vbscript|file|mailto|tel|blob):/i`) rejects unsafe or non-web schemes upfront so `javascript:alert(1)` is never rewritten to `https://javascript:alert(1)`.
3. **Auto-protocol:** When `EXPLICIT_SCHEME_RE` does not match, bare `localhost` / `127.0.0.1` / `0.0.0.0` hosts receive `http://` (`LOCALHOST_HOST_RE`); all other inputs receive `https://`, setting `hasAutoProtocol: true`.
4. **Native `URL` parsing & domain check:** Instantiates `new URL(candidate)`, restricts `parsed.protocol` to `http:` or `https:`, and rejects dotless hostnames unless `localhost`, `127.0.0.1`, or bracketed IPv6 (`[...]`).
5. **Query categorization:** `MANAGED_UTM_KEYS` contains strictly the 5 canonical UTM keys (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, matched case-insensitively). Non-managed parameters—including `ref`, `plan`, or `utm_id`—are listed in `preservedQueryKeys`, while managed collisions go to `existingUtmKeys`.

### URL Assembly & Segment Invariant (`buildUtmUrl`)
`buildUtmUrl()` parses `parsed.normalizedBase` via `new URL(...)`, then separates `url.searchParams` into two independent `URLSearchParams` instances:
- `preservedParams`: All non-managed query parameters in original order (preserving multi-value keys via `.append()`).
- `utmParams`: The 5 managed UTM tags (omitting blank values such as an empty optional `utm_campaign` or `utm_term`), resolved according to `existingUtmPolicy`:
  - `'overwrite'`: Always uses the newly generated values.
  - `'preserve'`: Keeps the first existing value per lowercased managed key found on the destination URL and fills only missing keys from generated values.

This yields a strict invariant on `UrlVisualSegments`:
```ts
rawUrl === `${segments.originAndPath}${segments.preservedQuery}${segments.utmQuery}${segments.hash}`
```
where `utmQuery` begins with `&` if `preservedQuery` is non-empty and `?` otherwise. `LinkRow.tsx` renders these four fields directly in distinct colors (`zinc`, `sky`, `indigo`, `violet`) without reparsing strings.

### 4-Stage Link Generation (`generateAllLinks`)
When `parsedUrl.isValid` is `true`, candidates are collected in deterministic order:
1. **Selected `CHANNEL_PRESETS`** (preserving `CHANNEL_PRESETS` declaration order, applying `xSource` / `redditMedium` / `includeRedditCommentVariant`).
2. **Selected `customSubreddits`** (skipping any `slug` already present in `CHANNEL_PRESETS` Reddit presets, supporting `includeRedditCommentVariant`).
3. **Selected `customXPlacements`** (applying `xSource`).
4. **Enabled `customRows`** (skipping rows where both sanitized `utmSource` and `utmMedium` are empty).

---

## 6. URL-Hash `#s=` Serialization, Storage & Embed Bridge (`src/lib/urlState.ts`, `../../shared/embed.ts`)

### UTF-8 Safe `#s=` Bookmark Encoding
`encodeStateToHash(state)` serializes `JSON.stringify(state)` into UTF-8 bytes (`TextEncoder`), converts bytes to a binary string for `btoa()`, and swaps `+`/`/` to `-`/`_` without `=` padding (`#s=<base64url>`). Encoding UTF-8 bytes before `btoa()` prevents `InvalidCharacterError` when campaign names or custom labels contain emojis or non-Latin1 characters.

### Hydration & Persistence Lifecycle
- **Restore priority (`loadInitialToolState`):**
  1. `#s=` hash returned by `getInitialHashFromContext()` (checks `window.location.hash`, or `window.parent.location.hash` when embedded same-origin).
  2. `localStorage` under `distridash_bulk_utm_state_v1`.
  3. Fresh `createInitialToolState()`.
  - Loaded payloads pass through `hydrateToolState()`, which validates every array/field type and merges `{ ...DEFAULT_OPTIONS, ...candidate.options }` for forward compatibility.
- **Debounced write (`App.tsx` -> `persistToolState`):**
  - State updates debounce `150 ms` before running `persistToolState(state)`.
  - `persistToolState` compares `JSON.stringify(state)` against `DEFAULT_STATE_JSON`. When untouched/reset to defaults, it removes the `localStorage` entry and clears the hash via `window.history.replaceState(...)` (using `replaceState` so typing never pollutes Back/Forward browser history).
- **Theme (`loadInitialTheme` / `saveTheme`):**
  - Checks `getInitialEmbedTheme()` (`?theme=`, `<html data-theme>`, or same-origin parent `data-theme` / `.dark`), then `localStorage` key `distridash_bulk_utm_theme_v1`, defaulting to `'light'`.

### Iframe Embed Mode (`../../shared/embed.ts`)
When mounted with `?embed=1`:
- Adds `.embed` to `<html>` (`src/index.css` switches the document background to `transparent` and sets `overflow-y: hidden`).
- `Header.tsx` switches to a compact right-aligned utility bar (`Try Example`, `Save Setup`, `Reset`), hiding standalone navigation chrome and the theme toggle because theme is controlled by the host page.
- `subscribeToParentTheme` listens for `distridash:themechange`, `postMessage` (`type: 'distridash:theme'`), and same-origin parent `MutationObserver` attribute changes.
- `observeEmbedHeight` wraps `shellRef.current` in a `ResizeObserver` and posts `{ type: 'distridash:embed-resize', height }` to `window.parent`.
- `getEmbedBookmarkBaseUrl()` resolves the parent host URL when same-origin so **Save Setup** copies a bookmark pointing to the host page rather than the raw iframe asset path.

---

## 7. Clipboard & CSV Export Safety (`src/lib/export.ts`)

### Multi-Format Clipboard (`formatCopyAll`)
Supports copying either all generated links or the currently filtered group (`visibleLinks` in `OutputWorkbench`):
- **`urls`:** One `rawUrl` per line (`\n`-delimited).
- **`markdown`:** `- **${groupLabel} · ${label}**: ${rawUrl}`.
- **`tsv`:** Tab-separated header (`Channel`, `Placement`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `URL`) + rows, replacing any `[\t\r\n]+` inside cells with spaces so user-entered labels cannot split columns or inject extra lines.

### RFC-4180 CSV & Formula Injection Neutralization (`escapeCsvCell`, `buildCsvContent`, `downloadCsv`)
Spreadsheet tools (Excel, Google Sheets, LibreOffice Calc) evaluate cells beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` as active formulas if opened directly from CSV. `escapeCsvCell(value)` mitigates formula injection before RFC-4180 quoting:
1. Matches `CSV_FORMULA_PREFIX_RE` (`/^[=+\-@\t\r]/`) and prepends a leading single quote (`'${value}`).
2. If the resulting string contains `"`, `,`, `\r`, or `\n`, escapes internal quotes as `""` and wraps the cell in `"..."`.

`downloadCsv(links, campaignSlug)` creates an in-memory UTF-8 `text/csv` `Blob`, triggers a synthetic `<a download="<slug>-utm-links.csv">` click (defaulting `<slug>` to `'organic'` when `sanitizedCampaign` is empty), and immediately revokes the object URL via `URL.revokeObjectURL`.

### Clipboard Fallback (`copyTextToClipboard`)
Uses `navigator.clipboard.writeText(text)` when `window.isSecureContext` is true; if unavailable or rejected (for example inside restricted iframes or plain HTTP previews), falls back cleanly to an offscreen `readonly` `<textarea>` and `document.execCommand('copy')`.

---

## 8. UI Workflow & Guardrails

1. **Step 1 (`UrlCampaignCard`):** Paste or type a destination URL (`inspectDestinationUrl` validates live and displays green/sky/violet/amber status pills for auto-protocol, preserved query params, preserved `#hash`, and existing UTM collisions). Enter `Campaign Name` and optional `Default Term`, with live sanitized previews and `>100 chars` notices.
2. **Step 2 (`ChannelPicker`):** Toggle preset chips across Reddit, X, Hacker News, Email, and expandable More/Custom channels, bulk-paste subreddits (including full Reddit URLs and newline lists), add custom X placements or custom UTM rows, and click **Generate N Standardized UTM Links** (scrolls to and focuses the invalid URL input if invalid, or scrolls to and flashes `OutputWorkbench` when valid).
3. **Output Workbench (`OutputWorkbench` & `LinkRow`):** Filter by active channel group (`effectiveFilter` automatically resets to `'all'` if the selected group becomes empty), click any URL box or **Copy** button for single-row copy, click the pencil icon to override `utm_content` / `utm_term` inline (or **Reset** back to global/preset defaults), or bulk export via **Copy All** (`URLs` / `MARKDOWN` / `TSV`) and **Export CSV**.
