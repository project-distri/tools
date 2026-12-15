/**
 * Photorealistic Hardware Mockup Frame Registry & Card-Unit Metrics
 *
 * Role in DistriDash Screenshot Beautifier:
 * Defines the catalog of bundled photorealistic PNG device mockups (`hw:<id>`), maps
 * synthetic `hw-body:` and `hw-mask:` asset IDs to public PNG/mask URLs, and computes
 * deterministic card-unit (`cu`) bounding geometry for layout and rendering.
 *
 * Architectural pipeline position:
 * Queried by `sceneAssetIds` (`assets/types.ts` & `scene/patch.ts`) to preload PNGs,
 * `computeCardGeometry` (`layout/layout.ts`) to position the card, and `drawHardwareCard`
 * (`render/card.ts`) to composite the screenshot behind the `-screen-mask.png` and chassis.
 *
 * Coordinate systems & invariants:
 * - Each mockup entry specifies normalized `[0..1]` display bounds (`screen`) relative to
 *   the full PNG body dimensions, plus optional `maskScreen` when the alpha cutout PNG
 *   uses tighter pixel bounds than the visible screen rectangle.
 * - `hardwareMetrics()` scales every device so its longer axis equals `1140 cu`
 *   (`1040 cu` for `watch`), ensuring consistent visual weight across screenshots of
 *   varying native resolutions.
 *
 * Primary exports:
 * {@link HardwareFamily}, {@link NormalizedRect}, {@link HardwareMockupSpec},
 * {@link HARDWARE_FRAME_PREFIX}, {@link HARDWARE_MOCKUPS}, {@link isHardwareFrameId},
 * {@link resolveHardwareFrame}, {@link resolveHardwareAssetUrl},
 * {@link HardwareCardMetrics}, {@link hardwareMetrics}.
 */
import type { Radii, Rect, Size } from "../math/geometry";

/** Device category supported by photorealistic PNG hardware mockups. */
export type HardwareFamily = "phone" | "laptop" | "watch";

/** Axis-aligned rectangle whose coordinates and extents are normalized to `[0..1]` of the PNG body. */
export interface NormalizedRect {
  /** Normalized left edge `[0..1]`. */
  x: number;
  /** Normalized top edge `[0..1]`. */
  y: number;
  /** Normalized width `(0..1]`. */
  width: number;
  /** Normalized height `(0..1]`. */
  height: number;
}

/**
 * Metadata, asset URLs, and normalized screen coordinates for a bundled PNG hardware frame.
 */
export interface HardwareMockupSpec {
  /** Prefixed frame ID stored in `scene.card.frame.id` (e.g., `hw:iphone-17-pro-front`). */
  frameId: string;
  /** Bare asset ID slug matching `./device-mockups/<id>.png`. */
  id: string;
  /** Full display name shown in frame details and tooltips. */
  label: string;
  /** Compact pill label used inside inspector grids. */
  shortLabel: string;
  /** Hardware family controlling baseline `cu` sizing and corner fallback. */
  family: HardwareFamily;
  /** Chassis color finish hint (`"dark"`, `"light"`, or `"graphite"`). */
  finish: "dark" | "light" | "graphite";
  /** View angle of the device photograph (`"front"` or angled `"right"`). */
  perspective: "front" | "right";
  /** Device PNG aspect ratio (`width / height`). */
  aspectRatio: number;
  /** Normalized content viewport inside the PNG body `[0..1]`. */
  screen: NormalizedRect;
  /** Optional normalized mask bounding box when different from `screen`. */
  maskScreen?: NormalizedRect;
  /** Relative URL to the outer chassis PNG containing transparent screen pixels. */
  bodySrc: string;
  /** Relative URL to the alpha screen-cutout mask PNG (`destination-in` composite). */
  maskSrc: string;
  /** Synthetic content-addressed asset key for the chassis PNG (`hw-body:<id>`). */
  bodyAssetId: string;
  /** Synthetic content-addressed asset key for the screen mask PNG (`hw-mask:<id>`). */
  maskAssetId: string;
}

/** Prefix distinguishing photorealistic PNG hardware frames from vector frame IDs. */
export const HARDWARE_FRAME_PREFIX = "hw:";

// Expand concise mockup declarations into full specs with derived URLs and asset keys.
const makeSpec = (
  raw: Omit<HardwareMockupSpec, "frameId" | "bodySrc" | "maskSrc" | "bodyAssetId" | "maskAssetId">,
): HardwareMockupSpec => ({
  ...raw,
  frameId: `${HARDWARE_FRAME_PREFIX}${raw.id}`,
  bodySrc: `./device-mockups/${raw.id}.png`,
  maskSrc: `./device-mockups/${raw.id}-screen-mask.png`,
  bodyAssetId: `hw-body:${raw.id}`,
  maskAssetId: `hw-mask:${raw.id}`,
});

/** Ordered catalog of all bundled photorealistic PNG hardware mockups. */
export const HARDWARE_MOCKUPS: readonly HardwareMockupSpec[] = [
  makeSpec({
    id: "iphone-17-pro-front",
    label: "iPhone 17 Pro",
    shortLabel: "iPhone 17 Pro",
    family: "phone",
    finish: "dark",
    perspective: "front",
    aspectRatio: 0.485446,
    screen: { x: 0.043037, y: 0.017606, width: 0.913926, height: 0.964789 },
    maskScreen: { x: 44 / 1165, y: 36 / 2400, width: 1077 / 1165, height: 2327 / 2400 },
  }),
  makeSpec({
    id: "iphone-15-perspective",
    label: "iPhone 15 Angled",
    shortLabel: "iPhone 15 3D",
    family: "phone",
    finish: "dark",
    perspective: "right",
    aspectRatio: 0.797583,
    screen: { x: 0.051948, y: 0.014674, width: 0.945887, height: 0.941303 },
  }),
  makeSpec({
    id: "iphone-14-pro-landscape",
    label: "iPhone 14 Pro Landscape",
    shortLabel: "iPhone Wide",
    family: "phone",
    finish: "dark",
    perspective: "right",
    aspectRatio: 2.888345,
    screen: { x: 0.036623, y: 0.029383, width: 0.929807, height: 0.735553 },
  }),
  makeSpec({
    id: "macbook-pro-studio-front",
    label: "MacBook Pro Studio",
    shortLabel: "MacBook Pro",
    family: "laptop",
    finish: "dark",
    perspective: "front",
    aspectRatio: 1.6598,
    screen: { x: 0.088896, y: 0.058463, width: 0.817846, height: 0.841314 },
  }),
  makeSpec({
    id: "macbook-pro-14-front",
    label: "MacBook Pro 14-inch",
    shortLabel: "MacBook 14″",
    family: "laptop",
    finish: "dark",
    perspective: "front",
    aspectRatio: 1.652893,
    screen: { x: 0.104712, y: 0.027682, width: 0.790576, height: 0.847751 },
  }),
  makeSpec({
    id: "apple-watch-ultra-trail-loop",
    label: "Apple Watch Ultra",
    shortLabel: "Watch Ultra",
    family: "watch",
    finish: "graphite",
    perspective: "front",
    aspectRatio: 0.63048,
    screen: { x: 0.139073, y: 0.23382, width: 0.662252, height: 0.521921 },
  }),
];

const byFrameId = new Map<string, HardwareMockupSpec>(
  HARDWARE_MOCKUPS.map((m) => [m.frameId, m]),
);
const byBareId = new Map<string, HardwareMockupSpec>(
  HARDWARE_MOCKUPS.map((m) => [m.id, m]),
);

/**
 * Determine whether a frame identifier refers to a photorealistic hardware mockup
 * (either prefixed with `hw:` or matching a known bare hardware slug).
 *
 * @param id Frame identifier from `scene.card.frame.id`.
 * @returns `true` if `id` targets the hardware mockup pipeline.
 */
export function isHardwareFrameId(id: string): boolean {
  return id.startsWith(HARDWARE_FRAME_PREFIX) || byBareId.has(id);
}

/**
 * Resolve a prefixed (`hw:<id>`) or bare hardware frame ID into its {@link HardwareMockupSpec}.
 *
 * @param id Hardware frame identifier.
 * @returns Matching mockup specification, or `null` when unknown.
 */
export function resolveHardwareFrame(id: string): HardwareMockupSpec | null {
  return byFrameId.get(id) ?? byBareId.get(id) ?? null;
}

/**
 * Map a synthetic hardware asset ID (`hw-body:<id>` or `hw-mask:<id>`) to its public PNG URL.
 *
 * @param assetId Asset key returned by `sceneAssetIds()`.
 * @returns Relative URL to the PNG asset, or `null` if `assetId` is not a hardware asset key.
 */
export function resolveHardwareAssetUrl(assetId: string): string | null {
  if (assetId.startsWith("hw-body:")) {
    const spec = byBareId.get(assetId.slice("hw-body:".length));
    return spec?.bodySrc ?? null;
  }
  if (assetId.startsWith("hw-mask:")) {
    const spec = byBareId.get(assetId.slice("hw-mask:".length));
    return spec?.maskSrc ?? null;
  }
  return null;
}

/**
 * Card-unit (`cu`) layout bounds derived from a {@link HardwareMockupSpec}.
 */
export interface HardwareCardMetrics {
  /** Resolved mockup metadata and asset references. */
  spec: HardwareMockupSpec;
  /** Full hardware chassis dimensions in card units (`cu`). */
  size: Size;
  /** Target display rectangle in `cu` where the screenshot is fitted. */
  screen: Rect;
  /** Target screen-mask bounding box in `cu` used for `destination-in` alpha clipping. */
  maskScreen: Rect;
  /** Approximate silhouette corner radii in `cu` used for projected card drop shadows. */
  outlineRadii: Radii;
}

/**
 * Compute deterministic card-unit bounds (`cu`) for a photo hardware mockup.
 * Scaled so the longer device axis is proportional (~1140 cu, or 1040 cu for watches)
 * regardless of the underlying screenshot pixel dimensions.
 *
 * @param spec Hardware mockup specification to measure.
 * @returns Deterministic {@link HardwareCardMetrics} in `cu`.
 */
export function hardwareMetrics(spec: HardwareMockupSpec): HardwareCardMetrics {
  const longCu = spec.family === "watch" ? 1040 : 1140;
  // Derive width & height from PNG aspect ratio while keeping the long axis pinned to `longCu`.
  const width = spec.aspectRatio >= 1 ? longCu : longCu * spec.aspectRatio;
  const height = spec.aspectRatio >= 1 ? longCu / spec.aspectRatio : longCu;

  const toRect = (r: NormalizedRect): Rect => ({
    x: r.x * width,
    y: r.y * height,
    width: r.width * width,
    height: r.height * height,
  });

  const screen = toRect(spec.screen);
  // Fall back to `screen` when a mockup does not declare a separate `maskScreen` box.
  const maskScreen = toRect(spec.maskScreen ?? spec.screen);
  // Approximate outer silhouette corners so projected drop shadows hug rounded phone bezels.
  const corner = spec.family === "phone" ? Math.min(screen.width, screen.height) * 0.14 : 24;

  return {
    spec,
    size: { width, height },
    screen,
    maskScreen,
    outlineRadii: [corner, corner, corner, corner],
  };
}
