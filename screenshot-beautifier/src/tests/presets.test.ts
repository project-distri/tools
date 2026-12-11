import { describe, expect, it } from 'vitest';
import { DEVICE_FRAME_SPECS, isHardwareDeviceFrame } from '../state/presets/devices';
import { findPlatformPreset, PLATFORM_PRESETS } from '../state/presets/platforms';
import { ALL_STYLE_PRESETS, BUILTIN_WALLPAPERS, MESH_PRESETS } from '../state/presets/styles';

describe('Preset Registries Integrity (Styles, Platforms, Devices)', () => {
  it('contains >= 40 curated style presets with unique IDs and valid gradient/mesh geometry', () => {
    expect(ALL_STYLE_PRESETS.length).toBeGreaterThanOrEqual(44);
    expect(MESH_PRESETS.length).toBeGreaterThanOrEqual(24);
    expect(BUILTIN_WALLPAPERS.length).toBeGreaterThanOrEqual(4);

    const ids = new Set<string>();
    for (const p of ALL_STYLE_PRESETS) {
      expect(ids.has(p.id)).toBe(false);
      ids.add(p.id);
      expect(p.swatchCss.length).toBeGreaterThan(3);

      if (p.patch.meshPoints) {
        for (const blob of p.patch.meshPoints) {
          expect(blob.x).toBeGreaterThanOrEqual(0);
          expect(blob.x).toBeLessThanOrEqual(1);
          expect(blob.y).toBeGreaterThanOrEqual(0);
          expect(blob.y).toBeLessThanOrEqual(1);
          expect(blob.radius).toBeGreaterThan(0);
          expect(blob.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
        }
      }

      if (p.patch.linearStops) {
        for (const stop of p.patch.linearStops) {
          expect(stop.offset).toBeGreaterThanOrEqual(0);
          expect(stop.offset).toBeLessThanOrEqual(1);
          expect(stop.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
        }
      }
    }
  });

  it('defines all 16 2026 Platform Presets with store alpha compliance and bounded Safe-Zones', () => {
    expect(PLATFORM_PRESETS.length).toBe(16);
    const ids = new Set<string>();

    for (const p of PLATFORM_PRESETS) {
      expect(ids.has(p.id)).toBe(false);
      ids.add(p.id);
      expect(p.width).toBeGreaterThanOrEqual(0);
      expect(p.height).toBeGreaterThanOrEqual(0);

      if (p.category === 'App Stores') {
        expect(p.requireNoAlpha).toBe(true);
      }
      if (p.safeZones) {
        for (const z of p.safeZones) {
          expect(z.xPct).toBeGreaterThanOrEqual(0);
          expect(z.yPct).toBeGreaterThanOrEqual(0);
          expect(z.xPct + z.wPct).toBeLessThanOrEqual(1.0001);
          expect(z.yPct + z.hPct).toBeLessThanOrEqual(1.0001);
        }
      }
    }

    expect(findPlatformPreset('google-play-feature').warnDeviceFrames).toBe(true);
    expect(findPlatformPreset('nonexistent-fallback').id).toBe(PLATFORM_PRESETS[0]!.id);
  });

  it('validates all 6 declarative device frame specifications', () => {
    const specs = Object.values(DEVICE_FRAME_SPECS);
    expect(specs.length).toBe(6);

    for (const spec of specs) {
      expect(spec).toBeDefined();
      if (!spec) continue;
      expect(isHardwareDeviceFrame(spec.id)).toBe(true);
      const { x, y, w, h } = spec.normalizedScreenRect;
      expect(x).toBeGreaterThan(0);
      expect(y).toBeGreaterThan(0);
      expect(x + w).toBeLessThan(1);
      expect(y + h).toBeLessThan(1);
      expect(spec.outerCornerRatio).toBeGreaterThan(spec.screenCornerRatio);
    }

    expect(isHardwareDeviceFrame('macos-dark')).toBe(false);
    expect(isHardwareDeviceFrame('none')).toBe(false);
  });
});
