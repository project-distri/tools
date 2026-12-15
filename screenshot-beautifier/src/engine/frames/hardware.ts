/**
 * Photo Hardware Mockup Frame Registry & Geometry
 * Mockup PNGs, screen masks, and normalized screen rects adapted from
 * Screenshot Studio (Apache 2.0 License, Copyright 2026 Screenshot Studio Contributors).
 * See THIRD_PARTY_NOTICES.md for full attribution.
 */
import type { Radii, Rect, Size } from "../math/geometry";

export type HardwareFamily = "phone" | "laptop" | "watch";

export interface NormalizedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HardwareMockupSpec {
  /** Prefixed frame ID stored in `scene.card.frame.id` (e.g., `hw:iphone-17-pro-front`). */
  frameId: string;
  /** Bare asset ID slug matching `/device-mockups/<id>.png`. */
  id: string;
  label: string;
  shortLabel: string;
  family: HardwareFamily;
  finish: "dark" | "light" | "graphite";
  perspective: "front" | "right";
  /** Device PNG aspect ratio (`width / height`). */
  aspectRatio: number;
  /** Normalized content viewport inside the PNG body `[0..1]`. */
  screen: NormalizedRect;
  /** Optional normalized mask bounding box when different from `screen`. */
  maskScreen?: NormalizedRect;
  bodySrc: string;
  maskSrc: string;
  bodyAssetId: string;
  maskAssetId: string;
}

export const HARDWARE_FRAME_PREFIX = "hw:";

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

export function isHardwareFrameId(id: string): boolean {
  return id.startsWith(HARDWARE_FRAME_PREFIX) || byBareId.has(id);
}

export function resolveHardwareFrame(id: string): HardwareMockupSpec | null {
  return byFrameId.get(id) ?? byBareId.get(id) ?? null;
}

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

export interface HardwareCardMetrics {
  spec: HardwareMockupSpec;
  size: Size;
  screen: Rect;
  maskScreen: Rect;
  outlineRadii: Radii;
}

/**
 * Compute deterministic card-unit bounds (`cu`) for a photo hardware mockup.
 * Scaled so the longer device axis is proportional (~1140 cu) regardless of screenshot size.
 */
export function hardwareMetrics(spec: HardwareMockupSpec): HardwareCardMetrics {
  const longCu = spec.family === "watch" ? 1040 : 1140;
  const width = spec.aspectRatio >= 1 ? longCu : longCu * spec.aspectRatio;
  const height = spec.aspectRatio >= 1 ? longCu / spec.aspectRatio : longCu;

  const toRect = (r: NormalizedRect): Rect => ({
    x: r.x * width,
    y: r.y * height,
    width: r.width * width,
    height: r.height * height,
  });

  const screen = toRect(spec.screen);
  const maskScreen = toRect(spec.maskScreen ?? spec.screen);
  const corner = spec.family === "phone" ? Math.min(screen.width, screen.height) * 0.14 : 24;

  return {
    spec,
    size: { width, height },
    screen,
    maskScreen,
    outlineRadii: [corner, corner, corner, corner],
  };
}
