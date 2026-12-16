/**
 * @module __tests__/photoOptionsAndCardCopy
 * Verifies opt-in Photo QR border bleed / micro-dot rendering toggles and editable Slide/Print Card copy.
 */
import { describe, expect, it, vi } from 'vitest';
import { createExampleToolState, createInitialToolState } from '../../data/presets';
import { formatCardTemplateText } from '../export';
import { renderPhotoQrToCanvas } from '../halftoneQrRenderer';
import { loadInitialToolState } from '../storage';

function createMockCanvasContext() {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  const grad = { addColorStop: vi.fn() };
  const ctx = {
    fillStyle: '#ffffff',
    strokeStyle: '#000000',
    globalAlpha: 1,
    save: vi.fn(() => calls.push({ op: 'save', args: [] })),
    restore: vi.fn(() => calls.push({ op: 'restore', args: [] })),
    clip: vi.fn(() => calls.push({ op: 'clip', args: [] })),
    translate: vi.fn((x: number, y: number) => calls.push({ op: 'translate', args: [x, y] })),
    fillRect: vi.fn((x: number, y: number, w: number, h: number) =>
      calls.push({ op: 'fillRect', args: [x, y, w, h] })
    ),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    arc: vi.fn((x: number, y: number, r: number) =>
      calls.push({ op: 'arc', args: [x, y, r] })
    ),
    drawImage: vi.fn(),
    createLinearGradient: vi.fn(() => grad),
    createRadialGradient: vi.fn(() => grad),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('Opt-in Photo QR visibility modes & card copy state', () => {
  it('keeps photoBleedMargin and photoClearDots off by default while hydrating legacy drafts', () => {
    const initial = createInitialToolState();
    expect(initial.style.photoBleedMargin).toBe(false);
    expect(initial.style.photoClearDots).toBe(false);
    expect(initial.cardCopy.slideHeadline).toBe('Try the live demo right now');

    const example = createExampleToolState();
    expect(example.style.photoBleedMargin).toBe(false);
    expect(example.style.photoClearDots).toBe(false);
    expect(example.cardCopy.slideBadge).toBe('DistriDash Launch Demo');

    const loaded = loadInitialToolState();
    expect(loaded.style.photoBleedMargin).toBe(false);
    expect(loaded.style.photoClearDots).toBe(false);
    expect(loaded.cardCopy.flyerBadge.length).toBeGreaterThan(0);
  });

  it('interpolates {domain} cleanly in Slide Deck and Print Card template copy', () => {
    expect(formatCardTemplateText('Point camera to open {domain}', 'distridash.com')).toBe(
      'Point camera to open distridash.com'
    );
    expect(formatCardTemplateText('Custom headline without token', 'distridash.com')).toBe(
      'Custom headline without token'
    );
  });

  it('renders full-bleed backdrop when photoBleedMargin=true and circular micro-dots when photoClearDots=true', () => {
    const base = createInitialToolState();

    // Default (clipped inside matrix) emits clip() call around backdrop
    const defaultMock = createMockCanvasContext();
    renderPhotoQrToCanvas(defaultMock.ctx, {
      encodedData: 'https://distridash.com',
      style: { ...base.style, renderMode: 'photo' },
      sizePx: 400,
    });
    expect(defaultMock.calls.some((c) => c.op === 'clip')).toBe(true);

    // Full-bleed margin + Micro-Dots skips matrix clip (draws full canvas) and renders all dots via arc()
    const optInMock = createMockCanvasContext();
    renderPhotoQrToCanvas(optInMock.ctx, {
      encodedData: 'https://distridash.com',
      style: {
        ...base.style,
        renderMode: 'photo',
        halftoneShape: 'square',
        photoBleedMargin: true,
        photoClearDots: true,
      },
      sizePx: 400,
    });
    expect(optInMock.calls.some((c) => c.op === 'clip')).toBe(false);
    const arcs = optInMock.calls.filter((c) => c.op === 'arc');
    expect(arcs.length).toBeGreaterThan(100);
    // Micro-dot radius stays strictly smaller than classic square cell radius
    const maxDataDotRadius = Math.max(...arcs.map((a) => Number(a.args[2] ?? 0)));
    expect(maxDataDotRadius).toBeLessThan(7);
  });
});
