/**
 * Curated CSS Gradient, Multi-Point Mesh & Dark Magic Glow Collections
 *
 * Role in DistriDash Screenshot Beautifier:
 * Provides pre-authored CSS gradient background strings (`linear-gradient`,
 * layered `radial-gradient`, `conic-gradient`, and `repeating-linear-gradient`)
 * across three curated visual families.
 *
 * Architectural pipeline position:
 * Imported by `src/engine/presets/backgrounds.ts` to populate the `gradient`,
 * `mesh`, and `magic` categories of {@link ALL_BACKGROUNDS}, and interpreted on
 * Canvas 2D by the CSS gradient parser in `src/engine/render/background.ts`.
 *
 * Primary exports:
 * {@link gradientColors}, {@link meshGradients}, {@link magicGradients}.
 */

/**
 * Curated 2- and 3-stop directional linear gradients ranging from high-contrast
 * studio highlights to soft editorial pastels.
 */
export const gradientColors: Record<string, string> = {
  store_raycast: "linear-gradient(145deg, #090A0C, #F43F5E)",
  store_midnight: "linear-gradient(155deg, #111827, #312E81)",
  store_ocean: "linear-gradient(145deg, #0C4A6E, #38BDF8)",
  store_mint: "linear-gradient(160deg, #D1FAE5, #F8FAFC)",
  store_peach: "linear-gradient(155deg, #FED7AA, #FFF7ED)",
  store_paper: "linear-gradient(180deg, #F8FAFC, #E2E8F0)",
  store_graphite: "linear-gradient(150deg, #18181B, #3F3F46)",
  store_berry: "linear-gradient(145deg, #831843, #F472B6)",
  vibrant_orange_pink: "linear-gradient(135deg, rgb(255, 100, 50) 12.8%, rgb(255, 0, 101) 43.52%, rgb(123, 46, 255) 84.34%)",
  peach_pink_purple: "linear-gradient(135deg, rgb(255, 177, 122) 12.8%, rgb(233, 107, 189) 43.52%, rgb(123, 79, 255) 84.34%)",
  cyan_blue_purple: "linear-gradient(135deg, rgb(0, 255, 229) 12.8%, rgb(75, 108, 255) 43.52%, rgb(156, 31, 217) 84.34%)",
  orange_pink_dark: "linear-gradient(135deg, rgb(255, 184, 107) 12.8%, rgb(255, 69, 133) 43.52%, rgb(47, 28, 150) 84.34%)",
  green_teal_navy: "linear-gradient(135deg, rgb(71, 246, 132) 12.8%, rgb(0, 184, 169) 43.52%, rgb(24, 78, 104) 84.34%)",
  pink_red_yellow: "linear-gradient(135deg, rgb(255, 97, 230) 12.8%, rgb(255, 51, 51) 43.52%, rgb(255, 184, 0) 84.34%)",
  cyan_blue_violet: "linear-gradient(135deg, rgb(0, 255, 224) 12.8%, rgb(0, 102, 255) 43.52%, rgb(102, 0, 255) 84.34%)",
  peach_pink_lavender: "linear-gradient(135deg, rgb(255, 177, 122) 12.8%, rgb(255, 77, 109) 43.52%, rgb(132, 94, 194) 84.34%)",
  blue_pink: "linear-gradient(135deg, rgb(52, 148, 230), rgb(236, 110, 173))",
  pink_orange: "linear-gradient(135deg, rgb(238, 9, 121), rgb(255, 106, 0))",
  teal_navy: "linear-gradient(135deg, rgb(67, 198, 172), rgb(25, 22, 84))",
  mint_sky: "linear-gradient(135deg, rgb(132, 250, 176), rgb(143, 211, 244))",
  lavender_pink: "linear-gradient(135deg, rgb(166, 192, 254), rgb(246, 128, 132))",
  purple_sky: "linear-gradient(135deg, rgb(224, 195, 252), rgb(142, 197, 252))",
  pink_purple_blue: "linear-gradient(135deg, rgb(255, 60, 172), rgb(120, 75, 160), rgb(43, 134, 197))",
  blue_pink_yellow: "linear-gradient(135deg, rgb(65, 88, 208), rgb(200, 80, 192), rgb(255, 204, 112))",
  peach_coral: "linear-gradient(135deg, rgb(255, 154, 158), rgb(250, 208, 196))",
  peach_purple: "linear-gradient(135deg, rgb(246, 211, 101), rgb(253, 160, 133))",
  navy_cyan: "linear-gradient(135deg, rgb(15, 12, 41), rgb(48, 43, 99), rgb(36, 36, 62))",
  teal_green: "linear-gradient(135deg, rgb(26, 41, 128), rgb(38, 208, 206))",
  blue_yellow: "linear-gradient(135deg, rgb(252, 92, 125), rgb(106, 130, 251))",
  sunset_orange: "linear-gradient(135deg, rgb(255, 81, 47), rgb(221, 36, 118))",
  soft_cream: "linear-gradient(135deg, rgb(255, 236, 210), rgb(252, 182, 159))",
  deep_slate: "linear-gradient(135deg, rgb(22, 34, 42), rgb(58, 96, 115))",
};

/**
 * Multi-layered radial CSS mesh gradients layered over light or dark base sweeps.
 */
export const meshGradients: Record<string, string> = {
  mesh_aurora:
    "radial-gradient(at 40% 20%, rgb(255, 128, 191) 0%, transparent 55%), radial-gradient(at 80% 0%, rgb(128, 234, 255) 0%, transparent 55%), radial-gradient(at 0% 50%, rgb(191, 128, 255) 0%, transparent 55%), radial-gradient(at 80% 50%, rgb(255, 211, 128) 0%, transparent 55%), radial-gradient(at 0% 100%, rgb(128, 191, 255) 0%, transparent 55%), linear-gradient(135deg, #fff1f5 0%, #eff6ff 100%)",
  mesh_sunset:
    "radial-gradient(at 0% 0%, rgb(242, 90, 103) 0%, transparent 55%), radial-gradient(at 100% 0%, rgb(255, 191, 128) 0%, transparent 55%), radial-gradient(at 100% 100%, rgb(199, 43, 238) 0%, transparent 55%), radial-gradient(at 0% 100%, rgb(255, 102, 51) 0%, transparent 55%), linear-gradient(135deg, #431407 0%, #3b0764 100%)",
  mesh_ocean:
    "radial-gradient(at 50% 0%, rgb(128, 213, 255) 0%, transparent 55%), radial-gradient(at 100% 50%, rgb(51, 221, 255) 0%, transparent 55%), radial-gradient(at 0% 50%, rgb(77, 255, 255) 0%, transparent 55%), linear-gradient(180deg, #0c4a6e 0%, #0284c7 100%)",
  mesh_forest:
    "radial-gradient(at 40% 40%, rgb(71, 235, 71) 0%, transparent 55%), radial-gradient(at 80% 20%, rgb(191, 236, 147) 0%, transparent 55%), radial-gradient(at 20% 80%, rgb(23, 207, 115) 0%, transparent 55%), linear-gradient(135deg, #052e16 0%, #14532d 100%)",
  mesh_candy:
    "radial-gradient(at 30% 30%, rgb(255, 128, 170) 0%, transparent 55%), radial-gradient(at 70% 20%, rgb(213, 128, 255) 0%, transparent 55%), radial-gradient(at 20% 70%, rgb(255, 229, 153) 0%, transparent 55%), linear-gradient(135deg, #fff1f2 0%, #fae8ff 100%)",
  mesh_cosmic:
    "radial-gradient(at 10% 10%, rgb(68, 0, 204) 0%, transparent 55%), radial-gradient(at 90% 10%, rgb(255, 0, 255) 0%, transparent 55%), radial-gradient(at 90% 90%, rgb(51, 221, 255) 0%, transparent 55%), linear-gradient(135deg, #090d16 0%, #1e1b4b 100%)",
  mesh_peach:
    "radial-gradient(at 0% 0%, rgb(255, 211, 179) 0%, transparent 55%), radial-gradient(at 100% 0%, rgb(255, 179, 204) 0%, transparent 55%), radial-gradient(at 100% 100%, rgb(255, 191, 128) 0%, transparent 55%), linear-gradient(135deg, #fff7ed 0%, #fce7f3 100%)",
  mesh_lavender:
    "radial-gradient(at 20% 20%, rgb(218, 163, 245) 0%, transparent 55%), radial-gradient(at 80% 20%, rgb(207, 182, 252) 0%, transparent 55%), radial-gradient(at 50% 80%, rgb(235, 147, 235) 0%, transparent 55%), linear-gradient(135deg, #faf5ff 0%, #f3e8ff 100%)",
  mesh_mint:
    "radial-gradient(at 40% 20%, rgb(140, 242, 208) 0%, transparent 55%), radial-gradient(at 80% 60%, rgb(168, 240, 240) 0%, transparent 55%), radial-gradient(at 0% 80%, rgb(117, 240, 158) 0%, transparent 55%), linear-gradient(135deg, #ecfdf5 0%, #f0fdfa 100%)",
  mesh_rose:
    "radial-gradient(at 30% 30%, rgb(250, 158, 174) 0%, transparent 55%), radial-gradient(at 70% 70%, rgb(242, 140, 191) 0%, transparent 55%), radial-gradient(at 70% 30%, rgb(252, 187, 177) 0%, transparent 55%), linear-gradient(135deg, #fff1f2 0%, #ffe4e6 100%)",
  mesh_electric:
    "radial-gradient(at 0% 50%, rgb(0, 255, 255) 0%, transparent 55%), radial-gradient(at 100% 50%, rgb(221, 51, 255) 0%, transparent 55%), radial-gradient(at 50% 0%, rgb(102, 204, 255) 0%, transparent 55%), linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%)",
  mesh_warm:
    "radial-gradient(at 20% 30%, rgb(255, 191, 102) 0%, transparent 55%), radial-gradient(at 80% 30%, rgb(255, 121, 77) 0%, transparent 55%), radial-gradient(at 50% 80%, rgb(255, 223, 128) 0%, transparent 55%), linear-gradient(135deg, #fffbeb 0%, #ffedd5 100%)",
};

/**
 * High-contrast dark-studio radial, conic, nebula, and luminous grid CSS backdrops.
 */
export const magicGradients: Record<string, string> = {
  magic_gold_center: "radial-gradient(circle, rgb(172, 116, 42) 0%, transparent 50%, black 100%)",
  magic_amber_center: "radial-gradient(circle, rgb(255, 184, 44) 0%, transparent 50%, black 100%)",
  magic_silver_center: "radial-gradient(circle, rgb(220, 220, 223) 0%, transparent 50%, black 100%)",
  magic_cyan_center: "radial-gradient(circle, rgb(98, 185, 220) 0%, transparent 50%, black 100%)",
  magic_olive_center: "radial-gradient(circle, rgb(188, 189, 125) 0%, transparent 50%, black 100%)",
  magic_teal_center: "radial-gradient(circle, rgb(0, 132, 91) 0%, transparent 50%, black 100%)",
  magic_mint_center: "radial-gradient(circle, rgb(0, 233, 161) 0%, transparent 50%, black 100%)",
  magic_gold_ring: "radial-gradient(circle, transparent 0%, rgb(172, 116, 42) 50%, transparent 70%, black 100%)",
  magic_mint_ring: "radial-gradient(circle, transparent 0%, rgb(0, 233, 161) 50%, transparent 70%, black 100%)",
  magic_orange_ring: "radial-gradient(circle, transparent 0%, rgb(255, 77, 0) 50%, transparent 70%, black 100%)",
  magic_orange_glow: "radial-gradient(rgb(255, 77, 0) 0%, black 80%)",
  magic_cyan_glow: "radial-gradient(rgb(98, 185, 220) 0%, black 80%)",
  magic_cyan_topright: "radial-gradient(circle at 70% 30%, rgb(98, 185, 220) 0%, black 100%)",
  magic_amber_topright: "radial-gradient(circle at 70% 30%, rgb(255, 184, 44) 0%, black 100%)",
  magic_silver_bottomleft: "radial-gradient(circle at 30% 70%, rgb(220, 220, 223) 0%, black 100%)",
  magic_mint_left: "radial-gradient(circle at 30% 50%, rgb(0, 233, 161) 0%, black 75%)",
  magic_amber_below: "radial-gradient(circle at 50% 120%, rgb(255, 184, 44) 0%, black 75%)",
  magic_gold_diagonal:
    "radial-gradient(circle at 25% 25%, rgb(172, 116, 42) 0%, transparent 50%), radial-gradient(circle at 75% 75%, rgb(172, 116, 42) 0%, transparent 50%), linear-gradient(135deg, rgb(7, 7, 7) 0%, rgb(12, 12, 12) 100%)",
  magic_amber_diagonal:
    "radial-gradient(circle at 25% 25%, rgb(255, 184, 44) 0%, transparent 50%), radial-gradient(circle at 75% 75%, rgb(255, 184, 44) 0%, transparent 50%), linear-gradient(135deg, rgb(7, 7, 7) 0%, rgb(12, 12, 12) 100%)",
  magic_cyan_diagonal:
    "radial-gradient(circle at 25% 25%, rgb(98, 185, 220) 0%, transparent 50%), radial-gradient(circle at 75% 75%, rgb(98, 185, 220) 0%, transparent 50%), linear-gradient(135deg, rgb(7, 7, 7) 0%, rgb(12, 12, 12) 100%)",
  magic_orange_vertical:
    "radial-gradient(at 50% 0%, rgb(255, 77, 0) 0%, transparent 70%), radial-gradient(at 50% 100%, rgb(255, 77, 0) 0%, transparent 70%), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_mint_vertical:
    "radial-gradient(at 50% 0%, rgb(0, 233, 161) 0%, transparent 70%), radial-gradient(at 50% 100%, rgb(0, 233, 161) 0%, transparent 70%), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_cyan_vertical:
    "radial-gradient(at 50% 0%, rgb(98, 185, 220) 0%, transparent 70%), radial-gradient(at 50% 100%, rgb(98, 185, 220) 0%, transparent 70%), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_amber_teal:
    "radial-gradient(circle at 30% 70%, rgb(255, 184, 44) 0%, transparent 50%), radial-gradient(circle at 70% 30%, rgb(0, 132, 91) 0%, transparent 50%), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_orange_cyan_gold:
    "radial-gradient(circle at 20% 80%, rgb(255, 77, 0) 0%, transparent 50%), radial-gradient(circle at 50% 30%, rgb(98, 185, 220) 0%, transparent 50%), radial-gradient(circle at 80% 70%, rgb(172, 116, 42) 0%, transparent 50%), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_dark_amber_mint:
    "radial-gradient(circle at 20% 80%, rgb(42, 42, 46) 0%, transparent 50%), radial-gradient(circle at 50% 30%, rgb(255, 184, 44) 0%, transparent 50%), radial-gradient(circle at 80% 70%, rgb(0, 233, 161) 0%, transparent 50%), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_mint_nebula:
    "radial-gradient(circle at 20% 20%, rgba(50, 255, 211, 0.7) 0%, transparent 35%), radial-gradient(circle at 40% 60%, rgba(0, 183, 111, 0.8) 0%, transparent 45%), radial-gradient(circle at 60% 30%, rgba(50, 255, 211, 0.7) 0%, transparent 35%), radial-gradient(circle at 80% 70%, rgba(0, 183, 111, 0.8) 0%, transparent 30%), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_gold_nebula:
    "radial-gradient(circle at 20% 20%, rgba(222, 166, 92, 0.7) 0%, transparent 35%), radial-gradient(circle at 40% 60%, rgba(122, 66, 0, 0.8) 0%, transparent 45%), radial-gradient(circle at 60% 30%, rgba(222, 166, 92, 0.7) 0%, transparent 35%), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_amber_corners:
    "conic-gradient(from 0deg at 25% 25%, rgb(255, 184, 44) 0deg, black 90deg, transparent 180deg), conic-gradient(from 90deg at 75% 25%, rgb(255, 184, 44) 0deg, black 90deg, transparent 180deg), conic-gradient(from 180deg at 75% 75%, rgb(255, 184, 44) 0deg, black 90deg, transparent 180deg), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_mint_gold_teal:
    "conic-gradient(from 0deg at 50% 50%, rgb(0, 233, 161) 0deg, transparent 60deg, rgb(172, 116, 42) 120deg, transparent 180deg, rgb(0, 132, 91) 240deg, transparent 300deg, rgb(0, 233, 161) 360deg), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_mint_grid:
    "repeating-linear-gradient(0deg, transparent, transparent 14px, rgba(0, 233, 161, 0.45) 14px, rgba(0, 233, 161, 0.45) 15px), repeating-linear-gradient(90deg, transparent, transparent 14px, rgba(0, 233, 161, 0.45) 14px, rgba(0, 233, 161, 0.45) 15px), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_gold_grid:
    "repeating-linear-gradient(0deg, transparent, transparent 14px, rgba(172, 116, 42, 0.5) 14px, rgba(172, 116, 42, 0.5) 15px), repeating-linear-gradient(90deg, transparent, transparent 14px, rgba(172, 116, 42, 0.5) 14px, rgba(172, 116, 42, 0.5) 15px), linear-gradient(135deg, rgb(10, 10, 10) 0%, rgb(10, 10, 10) 100%)",
  magic_cyan_starfield:
    "radial-gradient(circle at 12% 14%, rgba(98, 185, 220, 0.4) 0%, transparent 18%), radial-gradient(circle at 75% 25%, rgba(98, 185, 220, 0.35) 0%, transparent 22%), radial-gradient(circle at 45% 68%, rgba(98, 185, 220, 0.25) 0%, transparent 28%), radial-gradient(circle at 85% 80%, rgba(98, 185, 220, 0.3) 0%, transparent 20%), linear-gradient(135deg, rgb(8, 10, 14) 0%, rgb(15, 18, 25) 100%)",
};
