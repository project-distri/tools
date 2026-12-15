/**
 * @fileoverview Neutral UI Skeleton ("Ghost") Placeholder Screenshot
 *
 * Generates an inline SVG wireframe mockup of a SaaS analytics dashboard and rasterizes
 * it into a half-resolution `ImageBitmap` (`720x450`) for style thumbnails and Preset Gallery
 * previews before the user drops or pastes an actual screenshot.
 *
 * Primary exports:
 * - {@link GHOST_ID}: Synthetic asset identifier registered in the asset resolver.
 * - {@link GHOST_W}, {@link GHOST_H}: Canonical 16:10 logical dimensions (`1440x900`).
 * - {@link buildGhostSvg}: Produces the light or dark SVG skeleton markup.
 * - {@link loadGhost}: Decodes the SVG into a transferable `ImageBitmap` (browser only).
 */

/** Canonical asset ID used to bind the ghost dashboard skeleton inside preview scenes. */
export const GHOST_ID = "ghost:screenshot";

/** Canonical logical width of the ghost dashboard mockup in pixels. */
export const GHOST_W = 1440;

/** Canonical logical height of the ghost dashboard mockup in pixels (16:10 aspect). */
export const GHOST_H = 900;

/**
 * Builds an inline SVG skeleton depicting a sidebar, KPI cards, and chart panels.
 *
 * @param dark - When `true`, renders warm dark surfaces instead of light cream surfaces.
 * @returns Self-contained `1440x900` SVG document string.
 */
export function buildGhostSvg(dark = false): string {
  const bg = dark ? "#2F2520" : "#FBF8F3";
  const side = dark ? "#3A2E27" : "#F1EBE2";
  const block = dark ? "#4A3B32" : "#E6DDD1";
  const accent = "#FF4F7B";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900"><rect width="1440" height="900" fill="${bg}"/><rect width="220" height="900" fill="${side}"/><rect x="28" y="34" width="110" height="22" rx="8" fill="${accent}" opacity="0.82"/><g fill="${block}"><rect x="28" y="96" width="160" height="16" rx="6"/><rect x="28" y="130" width="140" height="16" rx="6"/><rect x="28" y="164" width="150" height="16" rx="6"/><rect x="268" y="40" width="300" height="34" rx="10"/><rect x="268" y="110" width="250" height="120" rx="18"/><rect x="540" y="110" width="250" height="120" rx="18"/><rect x="812" y="110" width="250" height="120" rx="18"/><rect x="1084" y="110" width="310" height="120" rx="18"/><rect x="268" y="260" width="1126" height="330" rx="20"/><rect x="268" y="620" width="700" height="240" rx="20"/><rect x="996" y="620" width="398" height="240" rx="20"/></g></svg>`;
}

/**
 * Rasterizes the light-mode ghost SVG into a `720x450` `ImageBitmap` suitable for
 * thumbnail previews and worker transfer.
 *
 * @returns Decoded `ImageBitmap`, or `null` in non-DOM/headless environments or on decode error.
 */
export async function loadGhost(): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== "function" || typeof Image === "undefined") return null;
  try {
    const blob = new Blob([buildGhostSvg(false)], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    // Pre-scale to 720x450 (0.5x) so thumbnail rendering avoids full 1440x900 SVG rasterization cost.
    const bmp = await createImageBitmap(img, { resizeWidth: 720, resizeHeight: 450 });
    URL.revokeObjectURL(url);
    return bmp;
  } catch {
    return null;
  }
}
