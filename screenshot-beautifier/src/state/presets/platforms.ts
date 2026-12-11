/**
 * @module state/presets/platforms
 *
 * Output canvas dimension presets, store compliance flags, file-size budgets, and
 * safe/danger zone overlay definitions across Social, Dev & Web, and App Store targets.
 *
 * Role in app pipeline:
 * - Queried by `state/store.ts` (`applyPlatformPreset`) to reconfigure canvas dimensions,
 *   toggle `exportPrefs.noAlpha24Bit`, and initialize `exportPrefs.targetMaxBytes`.
 * - Queried by `engine/geometry.ts` (`computeSubjectLayout`) to determine fixed vs
 *   auto-fit canvas dimensions.
 * - Rendered on top of the editor preview when `doc.canvas.showSafeZones` is enabled.
 *
 * Critical Invariants & Gotchas:
 * - The `'auto'` preset uses `width: 0, height: 0` as a sentinel telling
 *   `computeSubjectLayout` to hug the subject's natural cropped dimensions + padding
 *   (enabling Pixel-Exact 1:1 blitting).
 * - Presets with `requireNoAlpha: true` (Apple App Store & Google Play) reject
 *   transparent exports (`Color Type 2` 24-bit RGB PNG enforced in `exportPipeline.ts`).
 * - `safeZones` coordinates (`xPct..hPct`) are normalized `[0, 1]` canvas fractions.
 */
import type { PlatformPreset } from '../../types/studio';

/** Ordered catalog of platform output targets grouped by distribution channel. */
export const PLATFORM_PRESETS: PlatformPreset[] = [
  {
    id: 'auto',
    label: 'Auto (Fit Shot)',
    shortLabel: 'Auto',
    category: 'Dev & Web',
    // Zero sentinel instructs `computeSubjectLayout` to derive canvas size dynamically from subject + padding
    width: 0,
    height: 0,
    ratioLabel: 'Native',
    note: 'Preserves 1:1 / Retina pixels cleanly',
  },
  {
    id: 'x-landscape',
    label: 'X Single Landscape',
    shortLabel: '16:9 X',
    category: 'Social',
    width: 1600,
    height: 900,
    ratioLabel: '16:9',
    note: 'Largest uncropped timeline card (<500 KB ideal)',
    maxRecommendedBytes: 5_000_000,
    safeZones: [
      {
        label: 'Full Timeline Safe',
        xPct: 0.05,
        yPct: 0.06,
        wPct: 0.9,
        hPct: 0.88,
        kind: 'safe',
        detail: '1600x900 renders completely uncropped on desktop & mobile',
      },
    ],
  },
  {
    id: 'x-portrait',
    label: 'X / Mobile Portrait',
    shortLabel: '4:5',
    category: 'Social',
    width: 1080,
    height: 1350,
    ratioLabel: '4:5',
    note: 'Max mobile timeline height within 2:1..3:4',
    maxRecommendedBytes: 5_000_000,
  },
  {
    id: 'square-universal',
    label: 'Universal Square',
    shortLabel: '1:1',
    category: 'Social',
    width: 1080,
    height: 1080,
    ratioLabel: '1:1',
    note: 'Balanced X, Reddit & LinkedIn post',
  },
  {
    id: 'x-profile-header',
    label: 'X Profile Header',
    shortLabel: '3:1 Banner',
    category: 'Social',
    width: 1500,
    height: 500,
    ratioLabel: '3:1',
    note: 'Avoids bottom-left avatar & 60px top/bottom crop',
    safeZones: [
      {
        label: 'Top Edge Crop (60px)',
        xPct: 0,
        yPct: 0,
        wPct: 1,
        // 60px / 500px = 0.12 top responsive crop margin
        hPct: 0.12,
        kind: 'danger',
        detail: 'Top 60px may crop across viewports',
      },
      {
        label: 'Avatar Overlap Zone',
        xPct: 0,
        yPct: 0.3,
        wPct: 0.3,
        hPct: 0.7,
        kind: 'danger',
        detail: 'Profile avatar overlaps left 30%',
      },
      {
        label: 'Bottom Crop (20%)',
        xPct: 0,
        yPct: 0.8,
        wPct: 1,
        hPct: 0.2,
        kind: 'danger',
        detail: 'Bottom 20% covered/cropped on desktop/mobile',
      },
    ],
  },
  {
    id: 'og-card',
    label: 'Open Graph / X Link Card',
    shortLabel: '1.91:1 OG',
    category: 'Dev & Web',
    width: 1200,
    height: 628,
    ratioLabel: '1.91:1',
    note: 'Show HN & og:image / twitter:image size',
  },
  {
    id: 'product-hunt',
    label: 'Product Hunt Gallery',
    shortLabel: '1.67:1 PH',
    category: 'Dev & Web',
    width: 1270,
    height: 760,
    ratioLabel: '1.67:1',
    note: '10-20% outer padding; tilt 10-20 deg',
    safeZones: [
      {
        label: '15% PH Carousel Margin',
        xPct: 0.12,
        yPct: 0.12,
        wPct: 0.76,
        hPct: 0.76,
        kind: 'safe',
        detail: 'Keep mockup inside 10-20% outer cushion for carousel thumbnails',
      },
    ],
  },
  {
    id: 'linkedin-landscape',
    label: 'LinkedIn Link / Post',
    shortLabel: 'LI Wide',
    category: 'Social',
    width: 1200,
    height: 627,
    ratioLabel: '1.91:1',
    note: 'LinkedIn landscape feed & article preview',
  },
  {
    id: 'reddit-feed',
    label: 'Reddit Cross-Device',
    shortLabel: '4:3 Reddit',
    category: 'Social',
    width: 1440,
    height: 1080,
    ratioLabel: '4:3',
    note: 'Avoids feed letterboxing (<500 KB conv thumb)',
  },
  {
    id: 'youtube-thumbnail',
    label: 'YouTube Thumbnail',
    shortLabel: '1280×720 YT',
    category: 'Dev & Web',
    width: 1280,
    height: 720,
    ratioLabel: '16:9',
    note: 'Target < 2 MB; clears duration & New badges',
    // YouTube Studio rejects thumbnails >= 2 MB
    maxRecommendedBytes: 2_000_000,
    safeZones: [
      {
        label: 'NEW / Live Badge (220×155)',
        xPct: 0,
        yPct: 0,
        wPct: 220 / 1280,
        hPct: 155 / 720,
        kind: 'danger',
        detail: 'Obstructed by top-left playlist/status badges',
      },
      {
        label: 'Duration Timestamp (350×200)',
        xPct: (1280 - 350) / 1280,
        yPct: (720 - 200) / 720,
        wPct: 350 / 1280,
        hPct: 200 / 720,
        kind: 'danger',
        detail: 'Covered by bottom-right 350x200 time badge',
      },
      {
        label: 'Watched Progress Strip',
        xPct: 0,
        yPct: 0.94,
        wPct: 1,
        hPct: 0.06,
        kind: 'danger',
        detail: 'Red watched bar overlaps bottom edge',
      },
    ],
  },
  {
    id: 'app-store-iphone-63',
    label: 'App Store iPhone 6.3" (Req)',
    shortLabel: 'iPhone 6.3"',
    category: 'App Stores',
    width: 1206,
    height: 2622,
    ratioLabel: '6.3" Med',
    note: 'Oct 2026 required class · No alpha (24-bit RGB)',
    requireNoAlpha: true,
  },
  {
    id: 'app-store-iphone-69',
    label: 'App Store iPhone 6.9"',
    shortLabel: 'iPhone 6.9"',
    category: 'App Stores',
    width: 1320,
    height: 2868,
    ratioLabel: '6.9" Lrg',
    note: 'Large Pro Max class · No alpha',
    requireNoAlpha: true,
  },
  {
    id: 'app-store-ipad-13',
    label: 'App Store iPad 13"',
    shortLabel: 'iPad 13"',
    category: 'App Stores',
    width: 2064,
    height: 2752,
    ratioLabel: '3:4',
    note: 'Required for iPadOS · No alpha',
    requireNoAlpha: true,
  },
  {
    id: 'mac-app-store',
    label: 'Mac App Store',
    shortLabel: 'Mac Store',
    category: 'App Stores',
    width: 2880,
    height: 1800,
    ratioLabel: '16:10',
    note: 'Retina 16:10 master · No alpha',
    requireNoAlpha: true,
  },
  {
    id: 'google-play-phone',
    label: 'Google Play Phone / XR',
    shortLabel: 'Play Store',
    category: 'App Stores',
    width: 1080,
    height: 1920,
    ratioLabel: '9:16',
    note: 'JPEG or 24-bit PNG (no alpha) · max 8 MB',
    requireNoAlpha: true,
    maxRecommendedBytes: 8_000_000,
  },
  {
    id: 'google-play-feature',
    label: 'Google Play Feature Graphic',
    shortLabel: 'Play Feature',
    category: 'App Stores',
    width: 1024,
    height: 500,
    ratioLabel: '2.05:1',
    note: 'Required · No alpha · Avoid device frames/CTA text',
    requireNoAlpha: true,
    warnDeviceFrames: true,
    safeZones: [
      {
        label: 'Central Safe Zone',
        xPct: 0.14,
        yPct: 0.15,
        wPct: 0.72,
        hPct: 0.7,
        kind: 'safe',
        detail: 'Outer edges bleed/crop on store banners; keep text >=60px & centered',
      },
    ],
  },
];

/**
 * Resolves a `PlatformPreset` by ID, falling back to `'auto'` (`PLATFORM_PRESETS[0]`)
 * if a persisted/shared ID is missing or deprecated.
 */
export function findPlatformPreset(id: string): PlatformPreset {
  return PLATFORM_PRESETS.find((p) => p.id === id) ?? PLATFORM_PRESETS[0]!;
}
