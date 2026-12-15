/**
 * @module state/presets/devices
 *
 * Declarative hardware device frame specifications for phones, tablets, laptops,
 * and a user-configurable generic bezel.
 *
 * Role in app pipeline:
 * - Consumed by `engine/geometry.ts` (`computeSubjectLayout`) to derive natural frame
 *   dimensions, screen aperture rectangles, and concentric corner radii.
 * - Consumed by `engine/frames.ts` (`drawWindowAndDeviceShell`, `drawDeviceForegroundOverlay`)
 *   to paint metallic outer rims, dark glass bezels, and foreground sensor cutouts.
 * - Consumed by `engine/renderer2d.ts` (`renderMultiSubjectsFallback`) for multi-device spreads.
 *
 * Critical Invariants & Gotchas:
 * - `normalizedScreenRect` values are `[0, 1]` fractions of the outer frame box; thus
 *   `x + w <= 1` and `y + h <= 1` (symmetrical left/right bezels satisfy `2*x + w === 1`).
 * - Corner ratios (`outerCornerRatio`, `screenCornerRatio`) scale against
 *   `min(frameWidth, frameHeight)` so corners remain proportional across export scales.
 * - `'device-generic'` is special-cased in `geometry.ts` and `frames.ts`: instead of locking
 *   to `frameAspect`, its bezel thickness and outer color read `subject.genericBezelWidth`
 *   and `subject.genericBezelColor`.
 */
import type { DeviceFrameSpec, FrameStyle, HardwareFinishId } from '../../types/studio';

/**
 * Curated metallic alloy finishes applied cleanly across both 2D device shells (`frames.ts`)
 * and extruded 3D WebGL2 bevel edges (`webglTilt.ts`).
 */
export const HARDWARE_FINISH_PALETTES: Record<
  HardwareFinishId,
  { id: HardwareFinishId; label: string; shellColor: string; bezelRim: string; extrudeHex: string }
> = {
  default: {
    id: 'default',
    label: 'Studio Alloy',
    shellColor: '#2B2D33',
    bezelRim: 'rgba(255, 255, 255, 0.18)',
    extrudeHex: '#353842',
  },
  titanium: {
    id: 'titanium',
    label: 'Natural Titanium',
    shellColor: '#8F8B82',
    bezelRim: 'rgba(255, 248, 236, 0.38)',
    extrudeHex: '#ACA79D',
  },
  'space-black': {
    id: 'space-black',
    label: 'Space Black',
    shellColor: '#191A1F',
    bezelRim: 'rgba(255, 255, 255, 0.16)',
    extrudeHex: '#25272E',
  },
  silver: {
    id: 'silver',
    label: 'Silver Alloy',
    shellColor: '#D4D8DF',
    bezelRim: 'rgba(255, 255, 255, 0.68)',
    extrudeHex: '#C2C7D0',
  },
  gold: {
    id: 'gold',
    label: 'Desert Gold',
    shellColor: '#C5A480',
    bezelRim: 'rgba(255, 244, 224, 0.5)',
    extrudeHex: '#D1B392',
  },
  cobalt: {
    id: 'cobalt',
    label: 'Deep Cobalt',
    shellColor: '#2D4F8A',
    bezelRim: 'rgba(147, 197, 253, 0.44)',
    extrudeHex: '#3B64AA',
  },
};

/**
 * Lookup map of procedural hardware shell blueprints keyed by `FrameStyle`.
 * Non-hardware window chrome styles (`'macos-dark'`, `'windows11-light'`, etc.) are omitted.
 */
export const DEVICE_FRAME_SPECS: Partial<Record<FrameStyle, DeviceFrameSpec>> = {
  'device-iphone-16-pro': {
    id: 'device-iphone-16-pro',
    label: 'iPhone 16 Pro',
    // Physical outer chassis ratio (~1296x2660 at 3x reference geometry)
    frameAspect: 1296 / 2660,
    normalizedScreenRect: { x: 0.044, y: 0.022, w: 0.912, h: 0.956 },
    outerCornerRatio: 0.14,
    screenCornerRatio: 0.115,
    shellColor: '#2B2927',
    bezelColor: '#0A0A0C',
    cutout: 'dynamic-island',
  },
  'device-iphone-17-pro': {
    id: 'device-iphone-17-pro',
    label: 'iPhone 17 Pro',
    frameAspect: 1300 / 2700,
    normalizedScreenRect: { x: 0.042, y: 0.021, w: 0.916, h: 0.958 },
    outerCornerRatio: 0.145,
    screenCornerRatio: 0.12,
    shellColor: '#3A3A3D',
    bezelColor: '#0B0B0D',
    cutout: 'dynamic-island',
  },
  'device-iphone-18-pro': {
    id: 'device-iphone-18-pro',
    label: 'iPhone 18 Pro',
    frameAspect: 1290 / 2690,
    normalizedScreenRect: { x: 0.04, y: 0.02, w: 0.92, h: 0.96 },
    outerCornerRatio: 0.15,
    screenCornerRatio: 0.125,
    shellColor: '#48494D',
    bezelColor: '#0B0B0D',
    cutout: 'dynamic-island',
  },
  'device-ipad-pro-13': {
    id: 'device-ipad-pro-13',
    label: 'iPad Pro 13"',
    // Tandem-OLED 13" M4 portrait proportion with uniform bezel margins
    frameAspect: 2210 / 2900,
    normalizedScreenRect: { x: 0.036, y: 0.028, w: 0.928, h: 0.944 },
    outerCornerRatio: 0.055,
    screenCornerRatio: 0.04,
    shellColor: '#2C2E33',
    bezelColor: '#0C0C0E',
    cutout: 'camera-dot',
  },
  'device-macbook-pro-14': {
    id: 'device-macbook-pro-14',
    label: 'MacBook Pro 14"',
    // Lid aspect plus thicker bottom hinge/chin allowance (`y + h = 0.89 < 1`)
    frameAspect: 16 / 10.6,
    normalizedScreenRect: { x: 0.068, y: 0.042, w: 0.864, h: 0.848 },
    outerCornerRatio: 0.032,
    screenCornerRatio: 0.022,
    shellColor: '#27292E',
    bezelColor: '#09090B',
    cutout: 'notch',
  },
  'device-studio-display': {
    id: 'device-studio-display',
    label: 'Studio Display',
    // Clean 16:9 desktop monitor shell with uniform slim aluminum perimeter & bottom chin reveal
    frameAspect: 16 / 9.75,
    normalizedScreenRect: { x: 0.024, y: 0.03, w: 0.952, h: 0.92 },
    outerCornerRatio: 0.028,
    screenCornerRatio: 0.012,
    shellColor: '#C9CDD4',
    bezelColor: '#0D0E12',
    cutout: 'camera-dot',
  },
  'device-watch-ultra': {
    id: 'device-watch-ultra',
    label: 'Watch Ultra',
    // Chunky titanium wearable frame with generous rounded square corners (`0.24 > 0.19`)
    frameAspect: 0.82,
    normalizedScreenRect: { x: 0.115, y: 0.095, w: 0.77, h: 0.81 },
    outerCornerRatio: 0.24,
    screenCornerRatio: 0.18,
    shellColor: '#8F8B82',
    bezelColor: '#09090B',
    cutout: 'none',
  },
  'device-generic': {
    id: 'device-generic',
    label: 'Generic Bezel',
    // Nominal 16:10 reference; actual bounds wrap cropped screenshot + `genericBezelWidth`
    frameAspect: 16 / 10,
    normalizedScreenRect: { x: 0.03, y: 0.03, w: 0.94, h: 0.94 },
    outerCornerRatio: 0.04,
    screenCornerRatio: 0.028,
    shellColor: '#23252A',
    bezelColor: '#121214',
    cutout: 'none',
  },
};

/**
 * Type/pipeline predicate checking whether a `FrameStyle` uses hardware shell layout
 * (`titleBarHeight === 0` and bezel spec lookup) rather than desktop window chrome.
 */
export function isHardwareDeviceFrame(style: FrameStyle): boolean {
  return style.startsWith('device-');
}
