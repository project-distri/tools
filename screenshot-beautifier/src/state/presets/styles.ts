/**
 * @module state/presets/styles
 *
 * Curated backdrop style preset library spanning multi-stop mesh gradients,
 * classic linear gradients, solid studio backdrops, geometric patterns, and
 * procedural wallpapers.
 *
 * Role in app pipeline:
 * - Provides `MESH_PRESETS[0]` as the default initial background in `state/store.ts`.
 * - Populates the Inspector Background preset gallery using `swatchCss` for DOM
 *   thumbnails and `patch` (`Partial<BackgroundConfig>`) for Canvas 2D rendering
 *   in `engine/backgrounds.ts`.
 *
 * Critical Invariants & Gotchas:
 * - `RAW_MESHES` blob tuples follow `[x, y, radius, hexColor]` where `x`, `y`, and
 *   `radius` are normalized `[0, 1]` fractions (radius is scaled by canvas diagonal
 *   in `drawBackdrop`).
 * - Each mesh preset also populates `linearStops` and `solidColor` so switching
 *   backdrop `mode` preserves a harmonious color palette without resetting to blank.
 */
import type { StylePresetDefinition } from '../../types/studio';

/**
 * Compact raw descriptor table for 24 curated multi-radial mesh backdrops.
 * Tuple layout per blob: `[normX, normY, normRadius, hexColor]`.
 */
const RAW_MESHES: Array<{
  id: string;
  name: string;
  base: string;
  linear: [string, string];
  blobs: Array<[number, number, number, string]>;
}> = [
  {
    id: 'midnight-indigo',
    name: 'Midnight Indigo',
    base: '#0F172A',
    linear: ['#1E1B4B', '#312E81'],
    blobs: [
      [0.16, 0.18, 0.68, '#6366F1'],
      [0.85, 0.22, 0.62, '#3B82F6'],
      [0.78, 0.86, 0.7, '#8B5CF6'],
      [0.22, 0.82, 0.58, '#0EA5E9'],
    ],
  },
  {
    id: 'aurora-emerald',
    name: 'Aurora Emerald',
    base: '#042F2E',
    linear: ['#064E3B', '#0F766E'],
    blobs: [
      [0.14, 0.2, 0.66, '#10B981'],
      [0.86, 0.22, 0.6, '#06B6D4'],
      [0.72, 0.85, 0.65, '#3B82F6'],
      [0.2, 0.84, 0.6, '#14B8A6'],
    ],
  },
  {
    id: 'sunrise-coral',
    name: 'Sunrise Coral',
    base: '#431407',
    linear: ['#FB7185', '#F97316'],
    blobs: [
      [0.18, 0.18, 0.65, '#FB7185'],
      [0.82, 0.22, 0.64, '#F59E0B'],
      [0.78, 0.82, 0.68, '#EC4899'],
      [0.2, 0.82, 0.62, '#F97316'],
    ],
  },
  {
    id: 'nordic-slate',
    name: 'Nordic Slate',
    base: '#CBD5E1',
    linear: ['#E2E8F0', '#CBD5E1'],
    blobs: [
      [0.18, 0.18, 0.68, '#F8FAFC'],
      [0.84, 0.2, 0.62, '#BFDBFE'],
      [0.8, 0.82, 0.66, '#C7D2FE'],
      [0.22, 0.82, 0.6, '#E2E8F0'],
    ],
  },
  {
    id: 'electric-cobalt',
    name: 'Electric Cobalt',
    base: '#172554',
    linear: ['#1D4ED8', '#2563EB'],
    blobs: [
      [0.15, 0.2, 0.66, '#38BDF8'],
      [0.84, 0.18, 0.65, '#2563EB'],
      [0.78, 0.84, 0.68, '#4F46E5'],
      [0.22, 0.82, 0.58, '#60A5FA'],
    ],
  },
  {
    id: 'obsidian-carbon',
    name: 'Obsidian Carbon',
    base: '#09090B',
    linear: ['#18181B', '#27272A'],
    blobs: [
      [0.18, 0.16, 0.68, '#3F3F46'],
      [0.82, 0.24, 0.62, '#27272A'],
      [0.74, 0.84, 0.66, '#52525B'],
      [0.22, 0.84, 0.58, '#18181B'],
    ],
  },
  {
    id: 'peach-blossom',
    name: 'Peach Blossom',
    base: '#FDE68A',
    linear: ['#FED7AA', '#FBCFE8'],
    blobs: [
      [0.18, 0.2, 0.66, '#FDBA74'],
      [0.84, 0.2, 0.64, '#F9A8D4'],
      [0.78, 0.84, 0.68, '#FCA5A5'],
      [0.22, 0.82, 0.62, '#FDE68A'],
    ],
  },
  {
    id: 'violet-haze',
    name: 'Violet Haze',
    base: '#2E1065',
    linear: ['#5B21B6', '#7C3AED'],
    blobs: [
      [0.16, 0.18, 0.65, '#C084FC'],
      [0.86, 0.22, 0.64, '#7C3AED'],
      [0.78, 0.84, 0.66, '#EC4899'],
      [0.22, 0.82, 0.6, '#6366F1'],
    ],
  },
  {
    id: 'glacial-mint',
    name: 'Glacial Mint',
    base: '#CCFBF1',
    linear: ['#E0F2FE', '#CCFBF1'],
    blobs: [
      [0.16, 0.2, 0.68, '#99F6E4'],
      [0.84, 0.2, 0.65, '#BAE6FD'],
      [0.76, 0.84, 0.66, '#A5F3FC'],
      [0.22, 0.82, 0.62, '#E0E7FF'],
    ],
  },
  {
    id: 'crimson-glow',
    name: 'Crimson Glow',
    base: '#450A0A',
    linear: ['#7F1D1D', '#BE123C'],
    blobs: [
      [0.18, 0.2, 0.65, '#F43F5E'],
      [0.82, 0.22, 0.62, '#FB923C'],
      [0.78, 0.84, 0.68, '#9F1239'],
      [0.24, 0.8, 0.6, '#E11D48'],
    ],
  },
  {
    id: 'deep-ocean',
    name: 'Deep Ocean',
    base: '#082F49',
    linear: ['#0C4A6E', '#0E7490'],
    blobs: [
      [0.18, 0.18, 0.66, '#22D3EE'],
      [0.84, 0.22, 0.62, '#0284C7'],
      [0.78, 0.82, 0.68, '#0D9488'],
      [0.22, 0.84, 0.6, '#38BDF8'],
    ],
  },
  {
    id: 'lavender-mist',
    name: 'Lavender Mist',
    base: '#EDE9FE',
    linear: ['#EDE9FE', '#FCE7F3'],
    blobs: [
      [0.18, 0.2, 0.66, '#DDD6FE'],
      [0.84, 0.2, 0.64, '#FBCFE8'],
      [0.76, 0.82, 0.66, '#C7D2FE'],
      [0.22, 0.82, 0.62, '#F5D0FE'],
    ],
  },
  {
    id: 'amber-dusk',
    name: 'Amber Dusk',
    base: '#271406',
    linear: ['#78350F', '#B45309'],
    blobs: [
      [0.18, 0.18, 0.65, '#F59E0B'],
      [0.82, 0.24, 0.64, '#EA580C'],
      [0.78, 0.84, 0.68, '#D97706'],
      [0.22, 0.82, 0.58, '#FBBF24'],
    ],
  },
  {
    id: 'sage-paper',
    name: 'Sage Paper',
    base: '#DCFCE7',
    linear: ['#ECFDF5', '#D1FAE5'],
    blobs: [
      [0.18, 0.2, 0.66, '#A7F3D0'],
      [0.84, 0.22, 0.64, '#D9F99D'],
      [0.78, 0.82, 0.68, '#6EE7B7'],
      [0.22, 0.82, 0.6, '#BAE6FD'],
    ],
  },
  {
    id: 'neon-dusk',
    name: 'Neon Dusk',
    base: '#1E1B4B',
    linear: ['#312E81', '#701A75'],
    blobs: [
      [0.16, 0.18, 0.66, '#EC4899'],
      [0.84, 0.2, 0.62, '#6366F1'],
      [0.78, 0.84, 0.68, '#06B6D4'],
      [0.22, 0.82, 0.58, '#A855F7'],
    ],
  },
  {
    id: 'studio-paper',
    name: 'Studio Paper',
    base: '#F4F4F5',
    linear: ['#FFFFFF', '#E4E4E7'],
    blobs: [
      [0.2, 0.18, 0.7, '#FFFFFF'],
      [0.84, 0.22, 0.62, '#F4F4F5'],
      [0.78, 0.84, 0.66, '#E4E4E7'],
      [0.2, 0.82, 0.6, '#FAFAFA'],
    ],
  },
  {
    id: 'arctic-frost',
    name: 'Arctic Frost',
    base: '#0B132B',
    linear: ['#1C2541', '#3A506B'],
    blobs: [
      [0.18, 0.18, 0.65, '#5BC0BE'],
      [0.82, 0.2, 0.62, '#6FFFE9'],
      [0.78, 0.82, 0.66, '#3A506B'],
      [0.24, 0.84, 0.58, '#1C2541'],
    ],
  },
  {
    id: 'velvet-plum',
    name: 'Velvet Plum',
    base: '#1A0B1E',
    linear: ['#3B0764', '#86198F'],
    blobs: [
      [0.2, 0.2, 0.66, '#D946EF'],
      [0.84, 0.22, 0.62, '#A21CAF'],
      [0.76, 0.84, 0.66, '#6366F1'],
      [0.22, 0.8, 0.56, '#F472B6'],
    ],
  },
  {
    id: 'citrus-pop',
    name: 'Citrus Breeze',
    base: '#FEF3C7',
    linear: ['#FEF08A', '#FDBA74'],
    blobs: [
      [0.18, 0.2, 0.65, '#FDE047'],
      [0.82, 0.22, 0.64, '#FB923C'],
      [0.78, 0.82, 0.66, '#A3E635'],
      [0.22, 0.82, 0.6, '#FDBA74'],
    ],
  },
  {
    id: 'graphite-steel',
    name: 'Graphite Steel',
    base: '#18181B',
    linear: ['#27272A', '#3F3F46'],
    blobs: [
      [0.22, 0.18, 0.66, '#64748B'],
      [0.82, 0.24, 0.62, '#475569'],
      [0.74, 0.84, 0.64, '#334155'],
      [0.2, 0.82, 0.56, '#1E293B'],
    ],
  },
  {
    id: 'rose-quartz',
    name: 'Rose Quartz',
    base: '#FFF1F2',
    linear: ['#FFE4E6', '#F5D0FE'],
    blobs: [
      [0.18, 0.2, 0.65, '#FECDD3'],
      [0.84, 0.22, 0.62, '#F5D0FE'],
      [0.78, 0.82, 0.66, '#E0E7FF'],
      [0.2, 0.8, 0.6, '#FFE4E6'],
    ],
  },
  {
    id: 'hyper-cyan',
    name: 'Hyper Cyan',
    base: '#042F2E',
    linear: ['#0E7490', '#2563EB'],
    blobs: [
      [0.18, 0.2, 0.66, '#06B6D4'],
      [0.84, 0.18, 0.64, '#3B82F6'],
      [0.78, 0.84, 0.66, '#2DD4BF'],
      [0.22, 0.8, 0.58, '#818CF8'],
    ],
  },
  {
    id: 'moss-fern',
    name: 'Forest Canopy',
    base: '#052E16',
    linear: ['#14532D', '#166534'],
    blobs: [
      [0.18, 0.2, 0.66, '#22C55E'],
      [0.84, 0.22, 0.62, '#10B981'],
      [0.78, 0.84, 0.66, '#84CC16'],
      [0.22, 0.82, 0.58, '#15803D'],
    ],
  },
  {
    id: 'espresso-bronze',
    name: 'Espresso Bronze',
    base: '#1C1917',
    linear: ['#292524', '#44403C'],
    blobs: [
      [0.18, 0.2, 0.66, '#A8A29E'],
      [0.84, 0.22, 0.62, '#D97706'],
      [0.76, 0.84, 0.66, '#78716C'],
      [0.2, 0.82, 0.58, '#292524'],
    ],
  },
  {
    id: 'sherbet',
    name: 'Sherbet Mesh',
    base: '#FFC7B8',
    linear: ['#FFB4C6', '#FFD9A8'],
    blobs: [
      [0.15, 0.2, 0.6, '#FFB4C6'],
      [0.9, 0.15, 0.55, '#FFD9A8'],
      [0.7, 0.85, 0.65, '#FF9EBB'],
      [0.2, 0.82, 0.55, '#FFE8D6'],
    ],
  },
  {
    id: 'sea-glass',
    name: 'Sea Glass',
    base: '#CDEFE6',
    linear: ['#A9C8FF', '#A6EBCF'],
    blobs: [
      [0.1, 0.1, 0.6, '#A9C8FF'],
      [0.9, 0.2, 0.6, '#A6EBCF'],
      [0.6, 0.95, 0.6, '#E2D9FF'],
    ],
  },
  {
    id: 'bubblegum',
    name: 'Bubblegum Mesh',
    base: '#FFD1E3',
    linear: ['#FF8FC8', '#A9C8FF'],
    blobs: [
      [0.2, 0.3, 0.55, '#FF8FC8'],
      [0.85, 0.7, 0.6, '#A9C8FF'],
      [0.6, 0.05, 0.5, '#FFE9F2'],
    ],
  },
  {
    id: 'candy-silk',
    name: 'Candy Silk',
    base: '#FFD9CF',
    linear: ['#FF9DB8', '#FFB4D0'],
    blobs: [
      [0.05, 0.1, 0.5, '#FF9DB8'],
      [0.55, 0.02, 0.5, '#FFE3B3'],
      [0.95, 0.25, 0.5, '#FFB4D0'],
      [0.35, 0.9, 0.55, '#D7C4FF'],
    ],
  },
  {
    id: 'aurora-pop',
    name: 'Aurora Pop',
    base: '#1E1633',
    linear: ['#8B6CFF', '#FF4F7B'],
    blobs: [
      [0.2, 0.2, 0.6, '#8B6CFF'],
      [0.85, 0.3, 0.55, '#FF4F7B'],
      [0.5, 0.98, 0.6, '#5FD4A8'],
    ],
  },
  {
    id: 'blue-hour',
    name: 'Blue Hour',
    base: '#0F1424',
    linear: ['#2B3A8C', '#1E6E8C'],
    blobs: [
      [0.1, 0.05, 0.55, '#2B3A8C'],
      [0.95, 0.2, 0.5, '#6B3FD6'],
      [0.7, 0.98, 0.6, '#1E6E8C'],
    ],
  },
];

/** Two-stop & diagonal split linear gradient presets. */
const LINEAR_PRESETS: StylePresetDefinition[] = [
  ...([
    ['ray-candy', 'Ray Candy', 135, '#FF6B9D', '#4F46E5'],
    ['ray-sunset', 'Ray Sunset', 120, '#F59E0B', '#EF4444'],
    ['ray-ocean', 'Ray Lagoon', 135, '#06B6D4', '#3B82F6'],
    ['ray-lime', 'Electric Lime', 135, '#84CC16', '#059669'],
    ['ray-chrome', 'Chrome Mist', 145, '#E2E8F0', '#94A3B8'],
    ['ray-ink', 'Nightfall', 140, '#111827', '#1E3A8A'],
    ['lemonade', 'Lemonade', 150, '#FFF6C9', '#FFD84D'],
    ['mint-julep', 'Mint Julep', 135, '#C8F7E1', '#5FD4A8'],
    ['cotton-candy', 'Cotton Candy', 120, '#FFC6DA', '#B9D4FF'],
    ['grape-soda', 'Grape Soda', 160, '#2B2440', '#8B6CFF'],
  ].map(([id, name, angle, c1, c2]) => ({
    id: id as string,
    name: name as string,
    category: 'gradient' as const,
    swatchCss: `linear-gradient(${angle}deg, ${c1}, ${c2})`,
    patch: {
      mode: 'linear' as const,
      presetId: id as string,
      linearAngle: angle as number,
      linearStops: [
        { color: c1 as string, offset: 0 },
        { color: c2 as string, offset: 1 },
      ],
      meshBaseColor: c1 as string,
    },
  }))),
  {
    id: 'split-cherry',
    name: 'Cherry Split',
    category: 'gradient',
    swatchCss: 'linear-gradient(118deg, #FF5E7E 0%, #FF5E7E 51.85%, #FFE9B0 52.15%, #FFE9B0 100%)',
    patch: {
      mode: 'linear',
      presetId: 'split-cherry',
      linearAngle: 118,
      linearStops: [
        { color: '#FF5E7E', offset: 0 },
        { color: '#FF5E7E', offset: 0.5185 },
        { color: '#FFE9B0', offset: 0.5215 },
        { color: '#FFE9B0', offset: 1 },
      ],
      meshBaseColor: '#5A0F22',
    },
  },
  {
    id: 'split-ink',
    name: 'Ink Split',
    category: 'gradient',
    swatchCss: 'linear-gradient(150deg, #1B1520 0%, #1B1520 61.85%, #FF6A8F 62.15%, #FF6A8F 100%)',
    patch: {
      mode: 'linear',
      presetId: 'split-ink',
      linearAngle: 150,
      linearStops: [
        { color: '#1B1520', offset: 0 },
        { color: '#1B1520', offset: 0.6185 },
        { color: '#FF6A8F', offset: 0.6215 },
        { color: '#FF6A8F', offset: 1 },
      ],
      meshBaseColor: '#1B1520',
    },
  },
  {
    id: 'split-mint',
    name: 'Mint Split',
    category: 'gradient',
    swatchCss: 'linear-gradient(200deg, #E9FBF3 0%, #E9FBF3 57.85%, #5FD4A8 58.15%, #5FD4A8 100%)',
    patch: {
      mode: 'linear',
      presetId: 'split-mint',
      linearAngle: 200,
      linearStops: [
        { color: '#E9FBF3', offset: 0 },
        { color: '#E9FBF3', offset: 0.5785 },
        { color: '#5FD4A8', offset: 0.5815 },
        { color: '#5FD4A8', offset: 1 },
      ],
      meshBaseColor: '#1B7B5C',
    },
  },
  {
    id: 'candy-wheel',
    name: 'Candy Wheel',
    category: 'gradient',
    swatchCss: 'conic-gradient(from 200deg at 50% 50%, #FF4F7B, #FF9A3C, #FFD84D, #5FD4A8, #6B5CFF, #FF4F7B)',
    patch: {
      mode: 'conic',
      presetId: 'candy-wheel',
      conicAngle: 200,
      conicCenterX: 0.5,
      conicCenterY: 0.5,
      conicStops: [
        { color: '#FF4F7B', offset: 0 },
        { color: '#FF9A3C', offset: 0.2 },
        { color: '#FFD84D', offset: 0.4 },
        { color: '#5FD4A8', offset: 0.6 },
        { color: '#6B5CFF', offset: 0.8 },
        { color: '#FF4F7B', offset: 1 },
      ],
      meshBaseColor: '#4F46E5',
    },
  },
];

/** Solid single-color studio backdrops expanded from `[id, name, hex]`. */
const SOLID_PRESETS: StylePresetDefinition[] = [
  ['solid-ink', 'Charcoal Ink', '#18181B'],
  ['solid-slate', 'Deep Slate', '#0F172A'],
  ['solid-cobalt', 'Brand Blue', '#2563EB'],
  ['solid-emerald', 'SaaS Emerald', '#059669'],
  ['solid-alabaster', 'Alabaster', '#F8FAFC'],
  ['solid-warm', 'Warm Stone', '#F5F5F4'],
  ['solid-paper', 'Paper Cream', '#FBF7F1'],
  ['solid-tangerine', 'Tangerine', '#FF9A3C'],
  ['solid-lavender', 'Soft Lavender', '#EDE9FE'],
  ['solid-softgrey', 'Soft Grey', '#EFECE8'],
].map(([id, name, hex]) => ({
  id: id!,
  name: name!,
  category: 'solid',
  swatchCss: hex!,
  patch: {
    mode: 'solid',
    presetId: id!,
    solidColor: hex!,
    meshBaseColor: hex!,
  },
}));

/** Procedural tiling pattern presets (`dots`, `grid`, `diagonal`) over a solid base. */
const PATTERN_PRESETS: StylePresetDefinition[] = [
  ['pattern-dots-dark', 'Micro Dots Dark', '#141519', '#FFFFFF', 'dots'],
  ['pattern-grid-dark', 'Blueprint Grid Dark', '#0F172A', '#60A5FA', 'grid'],
  ['pattern-diag-dark', 'Editorial Stripes', '#18181B', '#A1A1AA', 'diagonal'],
  ['pattern-dots-light', 'Dot Matrix Light', '#F4F4F5', '#18181B', 'dots'],
].map(([id, name, bg, fg, type]) => {
  // Synthesize matching mini CSS swatches (7-8px pitch) without touching canvas resources
  const swatchCss =
    type === 'dots'
      ? `radial-gradient(${fg}55 1.3px, ${bg} 1.3px) 0 0 / 7px 7px`
      : type === 'grid'
        ? `linear-gradient(${fg}44 1px, transparent 1px) 0 0 / 8px 8px, linear-gradient(90deg, ${fg}44 1px, ${bg} 1px) 0 0 / 8px 8px`
        : `repeating-linear-gradient(45deg, ${bg}, ${bg} 4px, ${fg}33 4px, ${fg}33 6px)`;
  return {
    id: id!,
    name: name!,
    category: 'pattern',
    swatchCss,
    patch: {
      mode: 'pattern',
      presetId: id!,
      solidColor: bg!,
      meshBaseColor: bg!,
      patternColor: fg!,
      patternType: type as 'dots' | 'grid' | 'diagonal',
      patternOpacity: 0.16,
    },
  };
});

/**
 * Built-in procedural wallpapers drawn deterministically in `engine/backgrounds.ts`
 * (`drawBuiltinWallpaper`) so presets render offline with zero external image fetches.
 */
export const BUILTIN_WALLPAPERS: StylePresetDefinition[] = [
  {
    id: 'wall-sequoia',
    name: 'Sonoma Twilight',
    category: 'wallpaper',
    swatchCss:
      'radial-gradient(circle at 25% 25%, #FB923C, transparent 58%), radial-gradient(circle at 75% 70%, #4F46E5, transparent 62%), linear-gradient(155deg, #1E1B4B, #831843)',
    patch: {
      mode: 'wallpaper',
      presetId: 'wall-sequoia',
      wallpaperId: 'wall-sequoia',
      meshBaseColor: '#1E1B4B',
      vignetteOpacity: 0.16,
    },
  },
  {
    id: 'wall-monterey',
    name: 'Pacific Ridge',
    category: 'wallpaper',
    swatchCss:
      'radial-gradient(circle at 75% 20%, #38BDF8, transparent 55%), linear-gradient(160deg, #082F49, #312E81)',
    patch: {
      mode: 'wallpaper',
      presetId: 'wall-monterey',
      wallpaperId: 'wall-monterey',
      meshBaseColor: '#082F49',
      vignetteOpacity: 0.18,
    },
  },
  {
    id: 'wall-studio-silk',
    name: 'Studio Silk',
    category: 'wallpaper',
    swatchCss:
      'radial-gradient(circle at 30% 20%, #E0E7FF, transparent 58%), linear-gradient(145deg, #F8FAFC, #CBD5E1)',
    patch: {
      mode: 'wallpaper',
      presetId: 'wall-studio-silk',
      wallpaperId: 'wall-studio-silk',
      meshBaseColor: '#E2E8F0',
      vignetteOpacity: 0.08,
    },
  },
  {
    id: 'wall-neon-horizon',
    name: 'Neon Horizon',
    category: 'wallpaper',
    swatchCss:
      'radial-gradient(circle at 50% 80%, #EC4899, transparent 56%), linear-gradient(140deg, #09090B, #3B0764)',
    patch: {
      mode: 'wallpaper',
      presetId: 'wall-neon-horizon',
      wallpaperId: 'wall-neon-horizon',
      meshBaseColor: '#1E1B4B',
      vignetteOpacity: 0.2,
    },
  },
];

/**
 * Expanded mesh presets derived from `RAW_MESHES`. `MESH_PRESETS[0]` (`midnight-indigo`)
 * serves as the cold-start default backdrop in `createInitialDocumentState()`.
 */
export const MESH_PRESETS: StylePresetDefinition[] = RAW_MESHES.map((m) => ({
  id: m.id,
  name: m.name,
  category: 'mesh',
  swatchCss: `radial-gradient(circle at 20% 20%, ${m.blobs[0]![3]}, transparent 62%), radial-gradient(circle at 80% 80%, ${m.blobs[2]![3]}, transparent 62%), linear-gradient(135deg, ${m.base}, ${m.linear[1]})`,
  patch: {
    mode: 'mesh',
    presetId: m.id,
    meshBaseColor: m.base,
    solidColor: m.base,
    linearAngle: 135,
    linearStops: [
      { color: m.linear[0], offset: 0 },
      { color: m.linear[1], offset: 1 },
    ],
    meshPoints: m.blobs.map(([x, y, radius, color]) => ({ x, y, radius, color })),
  },
}));

/** Unified gallery list across all five background style categories. */
export const ALL_STYLE_PRESETS: StylePresetDefinition[] = [
  ...MESH_PRESETS,
  ...LINEAR_PRESETS,
  ...SOLID_PRESETS,
  ...PATTERN_PRESETS,
  ...BUILTIN_WALLPAPERS,
];

/**
 * Resolves a curated backdrop preset by `id`, falling back cleanly to the first mesh
 * preset (`midnight-indigo`) if `id` is missing or unrecognized.
 */
export function getStylePresetById(id: string): StylePresetDefinition {
  return ALL_STYLE_PRESETS.find((p) => p.id === id) ?? ALL_STYLE_PRESETS[0]!;
}
