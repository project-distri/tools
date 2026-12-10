import type { DeviceFrameSpec, FrameStyle } from '../../types/studio';

export const DEVICE_FRAME_SPECS: Partial<Record<FrameStyle, DeviceFrameSpec>> = {
  'device-iphone-16-pro': {
    id: 'device-iphone-16-pro',
    label: 'iPhone 16 Pro',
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
    frameAspect: 16 / 10.6,
    normalizedScreenRect: { x: 0.068, y: 0.042, w: 0.864, h: 0.848 },
    outerCornerRatio: 0.032,
    screenCornerRatio: 0.022,
    shellColor: '#27292E',
    bezelColor: '#09090B',
    cutout: 'notch',
  },
  'device-generic': {
    id: 'device-generic',
    label: 'Generic Bezel',
    frameAspect: 16 / 10,
    normalizedScreenRect: { x: 0.03, y: 0.03, w: 0.94, h: 0.94 },
    outerCornerRatio: 0.04,
    screenCornerRatio: 0.028,
    shellColor: '#23252A',
    bezelColor: '#121214',
    cutout: 'none',
  },
};

export function isHardwareDeviceFrame(style: FrameStyle): boolean {
  return style.startsWith('device-');
}
