import type { CornerDotType, CornerSquareType, DotType } from 'qr-code-styling';
import type { ColorPreset, QrToolState, UtmSurfacePreset } from '../types/qr';

export const UTM_SURFACE_PRESETS: UtmSurfacePreset[] = [
  {
    id: 'conference',
    label: 'Conference Slide',
    source: 'conference',
    medium: 'slides',
    content: 'qr_slide',
  },
  {
    id: 'flyer',
    label: 'Print Flyer / Sticker',
    source: 'print',
    medium: 'flyer',
    content: 'qr_flyer',
  },
  {
    id: 'video',
    label: 'YouTube / Video',
    source: 'youtube',
    medium: 'video',
    content: 'qr_overlay',
  },
  {
    id: 'booth',
    label: 'Booth / Packaging',
    source: 'offline',
    medium: 'packaging',
    content: 'qr_box',
  },
];

export const QR_COLOR_PRESETS: ColorPreset[] = [
  {
    id: 'classic-ink',
    name: 'Classic Ink',
    fgColor: '#09090b',
    fgGradientEnabled: false,
    fgColor2: '#27272a',
    bgColor: '#ffffff',
  },
  {
    id: 'indigo-gradient',
    name: 'Indigo Brand',
    fgColor: '#4f46e5',
    fgGradientEnabled: true,
    fgColor2: '#7c3aed',
    bgColor: '#ffffff',
  },
  {
    id: 'emerald-clean',
    name: 'Emerald Ink',
    fgColor: '#065f46',
    fgGradientEnabled: true,
    fgColor2: '#059669',
    bgColor: '#ffffff',
  },
  {
    id: 'ocean-slate',
    name: 'Ocean Slate',
    fgColor: '#0f172a',
    fgGradientEnabled: true,
    fgColor2: '#0284c7',
    bgColor: '#ffffff',
  },
  {
    id: 'sunset-ember',
    name: 'Sunset Coral',
    fgColor: '#7c2d12',
    fgGradientEnabled: true,
    fgColor2: '#ea580c',
    bgColor: '#fffbf7',
  },
  {
    id: 'dark-card',
    name: 'Dark Card',
    fgColor: '#f8fafc',
    fgGradientEnabled: false,
    fgColor2: '#e2e8f0',
    bgColor: '#09090b',
  },
  {
    id: 'midnight-violet',
    name: 'Midnight Violet',
    fgColor: '#c4b5fd',
    fgGradientEnabled: true,
    fgColor2: '#38bdf8',
    bgColor: '#0f172a',
  },
  {
    id: 'warm-paper',
    name: 'Warm Paper',
    fgColor: '#1c1917',
    fgGradientEnabled: false,
    fgColor2: '#44403c',
    bgColor: '#fafaf9',
  },
];

export const DOT_STYLE_OPTIONS: Array<{ id: DotType; label: string }> = [
  { id: 'rounded', label: 'Rounded' },
  { id: 'dots', label: 'Dots' },
  { id: 'classy-rounded', label: 'Smooth' },
  { id: 'square', label: 'Sharp' },
  { id: 'extra-rounded', label: 'Soft' },
];

export const CORNER_STYLE_OPTIONS: Array<{
  id: string;
  label: string;
  square: CornerSquareType;
  dot: CornerDotType;
}> = [
  { id: 'rounded', label: 'Rounded', square: 'extra-rounded', dot: 'dot' },
  { id: 'square', label: 'Square', square: 'square', dot: 'square' },
  { id: 'dot', label: 'Circle', square: 'dot', dot: 'dot' },
];

export const SAMPLE_PREVIEW_URL = 'https://yourdomain.com';

export function createInitialToolState(): QrToolState {
  return {
    destinationUrl: '',
    utm: {
      enabled: false,
      campaign: '',
      source: '',
      medium: '',
      content: '',
    },
    style: {
      fgColor: '#09090b',
      fgGradientEnabled: false,
      fgColor2: '#4f46e5',
      bgColor: '#ffffff',
      dotType: 'rounded',
      cornerSquareType: 'extra-rounded',
      cornerDotType: 'dot',
      logoMode: 'none',
      uploadedLogoDataUrl: '',
      logoScale: 0.32,
      marginPreset: 'standard',
    },
    exportSize: 1024,
    downloadFilename: 'qr-code',
  };
}

export function createExampleToolState(): QrToolState {
  return {
    destinationUrl: 'https://launchflow.dev/demo#signup',
    utm: {
      enabled: true,
      campaign: 'saas-conf-2026',
      source: 'conference',
      medium: 'slides',
      content: 'qr_slide',
    },
    style: {
      fgColor: '#4f46e5',
      fgGradientEnabled: true,
      fgColor2: '#7c3aed',
      bgColor: '#ffffff',
      dotType: 'rounded',
      cornerSquareType: 'extra-rounded',
      cornerDotType: 'dot',
      logoMode: 'sample',
      uploadedLogoDataUrl: '',
      logoScale: 0.32,
      marginPreset: 'standard',
    },
    exportSize: 1024,
    downloadFilename: 'launchflow-slide-qr',
  };
}
