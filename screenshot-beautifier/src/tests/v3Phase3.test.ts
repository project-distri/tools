import { describe, expect, it, vi } from 'vitest';
import { drawVfxOverlay } from '../engine/backgrounds';
import { resolveEffectiveTheme } from '../engine/frames';
import { computeSubjectLayout, getTitleBarHeight } from '../engine/geometry';
import { resolveExtrudeEdgeRgb } from '../engine/webglTilt';
import {
  DEVICE_FRAME_SPECS,
  HARDWARE_FINISH_PALETTES,
  isHardwareDeviceFrame,
} from '../state/presets/devices';
import { createDefaultSubject, createInitialDocumentState } from '../state/store';

describe('v3 Phase 3: Extruded 3D Depth, Finishes, New Frames & VFX', () => {
  it('supports Arc Browser light/dark, Studio Display, and Watch Ultra frames cleanly', () => {
    const doc = createInitialDocumentState();
    const arcLight = createDefaultSubject({ frameStyle: 'arc-light' });
    const arcDark = createDefaultSubject({ frameStyle: 'arc-dark' });
    expect(getTitleBarHeight(arcLight)).toBe(44);
    expect(resolveEffectiveTheme(arcLight, '#18181B').isDark).toBe(false);
    expect(resolveEffectiveTheme(arcDark, '#FFFFFF').isDark).toBe(true);

    expect(isHardwareDeviceFrame('device-studio-display')).toBe(true);
    expect(isHardwareDeviceFrame('device-watch-ultra')).toBe(true);
    expect(DEVICE_FRAME_SPECS['device-watch-ultra']!.outerCornerRatio).toBe(0.24);

    const watchSub = createDefaultSubject({ frameStyle: 'device-watch-ultra', hardwareFinish: 'titanium' });
    const box = computeSubjectLayout(watchSub, doc, 1);
    expect(box.screenWidth).toBeGreaterThan(0);
    expect(box.screenHeight).toBeGreaterThan(box.screenWidth);
  });

  it('maps metallic HardwareFinishes cleanly for 3D extruded bevel RGB uniforms', () => {
    for (const finishId of Object.keys(HARDWARE_FINISH_PALETTES) as Array<keyof typeof HARDWARE_FINISH_PALETTES>) {
      const sub = createDefaultSubject({ hardwareFinish: finishId });
      const [r, g, b] = resolveExtrudeEdgeRgb(sub);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThanOrEqual(1);
    }

    const goldSub = createDefaultSubject({ hardwareFinish: 'gold' });
    const [gr, gg, gb] = resolveExtrudeEdgeRgb(goldSub);
    // Warm gold has higher red channel than blue
    expect(gr).toBeGreaterThan(gb);
    expect(gg).toBeGreaterThan(gb);
  });

  it('executes procedural VFX overlays without touching uninitialized resources', () => {
    const mockGrad = { addColorStop: vi.fn() };
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      arc: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn(),
      createRadialGradient: vi.fn(() => mockGrad),
      createLinearGradient: vi.fn(() => mockGrad),
      globalCompositeOperation: 'source-over',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D;

    for (const fx of ['light-leak', 'spotlight-beam', 'floor-grid', 'halftone'] as const) {
      drawVfxOverlay(ctx, 1600, 900, fx, 0.7);
    }

    expect(ctx.createRadialGradient).toHaveBeenCalled();
    expect(ctx.createLinearGradient).toHaveBeenCalled();
    expect(ctx.arc).toHaveBeenCalled();
    expect(ctx.stroke).toHaveBeenCalled();
  });
});
