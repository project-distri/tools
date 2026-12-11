/**
 * @module presets/platforms
 *
 * Canonical social platform dimension, safe-zone, and export format presets.
 *
 * Role in app pipeline:
 * - Supplies `PlatformSpec` geometry (`width` × `height` in `px`, `safeZone` margins,
 *   export file format defaults, and platform crop advisories) to `engine/slideRenderer.ts`,
 *   `engine/exporter.ts`, `state/bootPresets.ts`, and platform selector UI components.
 *
 * Inputs / Outputs:
 * - Exports `PLATFORM_SPECS` (ordered list used in UI pickers) and `getPlatformSpec(id)`.
 *
 * Critical invariants & gotchas:
 * - `width` and `height` serve simultaneously as logical Canvas 2D coordinates (`px`)
 *   and PDF page dimensions (`unit: 'px'` with `hotfixes: ['px_scaling']` in `jsPDF`).
 * - `x-grid-2x1` has `height: 600` (`<= 680`), which activates compact-landscape layout
 *   rules in `renderSlideToCanvas` (tighter padding, side-by-side comparison cards, and
 *   suppressed author header/footer chrome).
 * - Instagram's Publishing API rejects `3:4` (`instagram-3x4`, Meta Error 36003), so
 *   `instagram-scheduler-4x5` (`1080×1350`) is provided separately with a `34px/side`
 *   IG 3:4 profile-grid crop indicator (`(1080 - 1350*3/4)/2 ≈ 33.75px`).
 */

import type { PlatformPresetId, PlatformSpec } from '../types/carousel';

/**
 * Registry of supported social platform carousel specifications.
 * Order determines display order in platform preset selectors; index `0` (`linkedin-4x5`)
 * also acts as the fallback in `getPlatformSpec`.
 */
export const PLATFORM_SPECS: PlatformSpec[] = [
  {
    id: 'linkedin-4x5',
    shortLabel: 'LinkedIn 4:5',
    label: '4:5 (LinkedIn + IG Schedulers)',
    width: 1080,
    height: 1350,
    ratioLabel: '4:5',
    defaultExportFormat: 'pdf',
    allowedZipFormat: 'jpeg',
    maxFileSizeMb: 100,
    maxSlidesNote: '2–300 pages · PDF <100 MB (2× JPEG q=0.92)',
    safeZone: {
      top: 80,
      right: 40,
      bottom: 80,
      left: 40,
      // 1080px wide vs 3:4 aspect at 1350px height (1012.5px) crops ~33.75px per side in IG profile grids
      gridCropSidePx: 34,
    },
    platformWarning:
      'LinkedIn document standard (81.6% safe center). If reused via IG schedulers, keep 34px/side extra clearance for 3:4 profile grid.',
  },
  {
    id: 'instagram-3x4',
    shortLabel: 'IG Direct 3:4',
    label: '3:4 (IG Direct App)',
    width: 1080,
    height: 1440,
    ratioLabel: '3:4',
    defaultExportFormat: 'zip',
    allowedZipFormat: 'jpeg',
    maxFileSizeMb: 8,
    maxSlidesNote: 'Up to 20 slides · Exact 1080×1440 sRGB JPEG (<8 MB each)',
    safeZone: {
      top: 100,
      right: 60,
      bottom: 100,
      left: 60,
      // Exact 3:4 native match requires zero side crop on IG profile grids
      gridCropSidePx: 0,
    },
    platformWarning:
      '+7% more feed height than 4:5 with 0px IG profile grid crop. Note: Meta Publishing API rejects 3:4 (Error 36003) — upload directly in Instagram app.',
  },
  {
    id: 'instagram-scheduler-4x5',
    shortLabel: 'IG API 4:5',
    label: '4:5 (IG Scheduler API)',
    width: 1080,
    height: 1350,
    ratioLabel: '4:5',
    defaultExportFormat: 'zip',
    allowedZipFormat: 'jpeg',
    maxFileSizeMb: 8,
    maxSlidesNote: 'Up to 20 slides · Exact 1080×1350 sRGB JPEG (<8 MB each)',
    safeZone: {
      top: 100,
      right: 60,
      bottom: 100,
      left: 60,
      gridCropSidePx: 34,
    },
    platformWarning:
      'Accepted by Meta Publishing API / Buffer / Later. Slide 1 loses ~34px per side in Instagram 3:4 profile grids.',
  },
  {
    id: 'universal-1x1',
    shortLabel: 'Square 1:1',
    label: '1:1 (Universal Square)',
    width: 1080,
    height: 1080,
    ratioLabel: '1:1',
    defaultExportFormat: 'pdf',
    allowedZipFormat: 'jpeg',
    maxFileSizeMb: 100,
    maxSlidesNote: '1080×1080 consistent across LinkedIn desktop & mobile',
    safeZone: {
      top: 80,
      right: 40,
      bottom: 80,
      left: 40,
      // 1080px square center-cropped to 3:4 (810px visible width) removes (1080 - 810)/2 = 135px per side
      gridCropSidePx: 135,
    },
    platformWarning:
      'Most consistent desktop/mobile feed ratio on LinkedIn & X. Note: 1:1 posts crop 135px/side on IG 3:4 grids.',
  },
  {
    id: 'x-thread',
    shortLabel: 'X Thread',
    label: 'X Thread (1 Slide / Reply)',
    width: 1080,
    height: 1350,
    ratioLabel: '4:5',
    defaultExportFormat: 'zip',
    allowedZipFormat: 'png',
    maxFileSizeMb: 5,
    maxSlidesNote: 'Unlimited replies · 1080px PNG/JPG ZIP (<5 MB each)',
    safeZone: {
      top: 80,
      right: 40,
      bottom: 80,
      left: 40,
    },
    platformWarning:
      'Post one slide per reply in a thread so X displays full vertical cards without multi-image tile cropping.',
  },
  {
    id: 'x-grid-2x1',
    shortLabel: 'X 2:1 Grid',
    label: 'X 4-Card Grid (2:1)',
    width: 1200,
    height: 600,
    ratioLabel: '2:1',
    defaultExportFormat: 'zip',
    allowedZipFormat: 'png',
    maxFileSizeMb: 5,
    maxSlidesNote: '4 tiles per single tweet · 1200×600 PNG/JPG (<5 MB)',
    safeZone: {
      top: 56,
      right: 64,
      bottom: 56,
      left: 64,
      // Triggers compact landscape behavior in slideRenderer (`spec.height <= 680`)
      verticalCenterLock: true,
    },
    platformWarning:
      'Built for X single-tweet 2×2 grids (4 tiles crop to 2:1). Reminder: 2 photos crop 7:8, 3 photos crop 7:8 + two 4:7.',
  },
];

/**
 * Resolves a `PlatformSpec` by preset ID, falling back to `linkedin-4x5` (`PLATFORM_SPECS[0]`)
 * if an unrecognized or legacy preset ID is supplied.
 */
export function getPlatformSpec(id: PlatformPresetId): PlatformSpec {
  return PLATFORM_SPECS.find((p) => p.id === id) ?? PLATFORM_SPECS[0]!;
}
