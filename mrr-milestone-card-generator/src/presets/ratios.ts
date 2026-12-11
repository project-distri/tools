/**
 * @module presets/ratios
 * Social Feed Aspect Ratio Presets & Pixel Canvas Geometries.
 *
 * Architectural Role:
 * - Maps feed-friendly ratios (`16:9` X/LinkedIn default, `1200×675` X wide, `1:1` square,
 *   and `4:5` portrait for Instagram/LinkedIn) to logical pixel coordinates used by `cardRenderer.ts`.
 * - Export pipelines multiply these logical dimensions by `2` for ultra-crisp Retina PNG output.
 */
import type { AspectRatioId, RatioSpec } from '../types/card';

export const RATIO_SPECS: RatioSpec[] = [
  {
    id: '16:9-hd',
    label: '16:9 X / LinkedIn HD',
    shortLabel: '16:9 HD',
    width: 1600,
    height: 900,
    hint: 'Sharp landscape standard for X, LinkedIn, and blog hero headers',
  },
  {
    id: '16:9-x',
    label: '16:9 X Native',
    shortLabel: '16:9 X',
    width: 1200,
    height: 675,
    hint: 'Compact 1200×675 single-image post ratio for X timeline',
  },
  {
    id: '1:1',
    label: '1:1 Square',
    shortLabel: '1:1',
    width: 1080,
    height: 1080,
    hint: 'Consistent square footprint across X, LinkedIn, and Product Hunt',
  },
  {
    id: '4:5',
    label: '4:5 IG / Feed Portrait',
    shortLabel: '4:5',
    width: 1080,
    height: 1350,
    hint: 'Tall vertical mobile presence ideal for Instagram and LinkedIn',
  },
];

export function getRatioSpec(id: AspectRatioId): RatioSpec {
  return RATIO_SPECS.find((r) => r.id === id) ?? RATIO_SPECS[0]!;
}
