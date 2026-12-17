/**
 * @module tests/platformsAndStore
 * Unit tests for 2026 platform dimensions/safe zones, PDF size budgets, UTM CTA URL generation,
 * `?preset=` spoke booting, and undoable Zustand deck state transitions.
 */
import { describe, expect, it } from 'vitest';
import { estimatePdfSizeMb } from '../engine/exporter';
import { buildTrackedCtaUrl, formatDisplayCtaUrl, generateQrMatrix } from '../engine/qrHelper';
import { getPlatformSpec, PLATFORM_SPECS } from '../presets/platforms';
import { DECK_BLUEPRINTS } from '../presets/starterDeck';
import { resolveBootPreset } from '../state/bootPresets';
import { useCarouselStore } from '../state/store';

describe('Platform Specifications, Attribution URLs, SEO Spokes & Undoable Store', () => {
  it('enforces exact 2026 platform dimensions, IG 3:4 / X 2:1 safe zones, and < 100 MB LinkedIn PDF budget', () => {
    expect(PLATFORM_SPECS.length).toBe(6);

    const li = getPlatformSpec('linkedin-4x5');
    expect(li.width).toBe(1080);
    expect(li.height).toBe(1350);
    expect(li.safeZone.gridCropSidePx).toBe(34);

    const ig34 = getPlatformSpec('instagram-3x4');
    expect(ig34.width).toBe(1080);
    expect(ig34.height).toBe(1440);
    expect(ig34.safeZone.gridCropSidePx).toBe(0);

    const xGrid = getPlatformSpec('x-grid-2x1');
    expect(xGrid.width).toBe(1200);
    expect(xGrid.height).toBe(600);
    expect(xGrid.safeZone.verticalCenterLock).toBe(true);

    // 20-slide 2x JPEG 0.92 estimate remains cleanly well under LinkedIn's 100 MB cap
    expect(estimatePdfSizeMb(10)).toBeLessThan(6);
    expect(estimatePdfSizeMb(20)).toBeLessThan(15);
  });

  it('appends GA4/DistriDash UTMs only when explicit attribution toggle is enabled', async () => {
    expect(buildTrackedCtaUrl('', 'linkedin-4x5', 'Launch Guide', true)).toBe('');
    expect(formatDisplayCtaUrl('https://distridash.com/?utm_source=linkedin&utm_medium=carousel')).toBe(
      'distridash.com'
    );

    const qr = await generateQrMatrix('https://distridash.com');
    expect(qr).not.toBeNull();
    expect(qr!.size).toBeGreaterThanOrEqual(21);
    expect(qr!.modules.length).toBe(qr!.size * qr!.size);

    const clean = buildTrackedCtaUrl('https://acme.io/demo', 'linkedin-4x5', 'Launch Guide', false);
    expect(clean).toBe('https://acme.io/demo');

    const tracked = buildTrackedCtaUrl('acme.io/demo', 'x-thread', 'My Launch Guide', true);
    expect(tracked).toContain('https://acme.io/demo?');
    expect(tracked).toContain('utm_source=x');
    expect(tracked).toContain('utm_medium=carousel');
    expect(tracked).toContain('utm_campaign=my_launch_guide');
  });

  it('boots pre-configured SEO micro-tool spokes cleanly from URL ?preset= query param', () => {
    expect(resolveBootPreset('?preset=markdown').openMarkdownImporter).toBe(true);
    expect(resolveBootPreset('?preset=instagram-3x4').deckPatch.platformId).toBe('instagram-3x4');
    expect(resolveBootPreset('?preset=x-grid').deckPatch.platformId).toBe('x-grid-2x1');
    expect(resolveBootPreset('?preset=safe-zone-checker').deckPatch.showMockPlatformUi).toBe(true);
  });

  it('starts clean without annoying prefilled copy, loads DistriDash example on demand, and supports undo/hide', () => {
    const store = useCarouselStore.getState();
    store.resetDeck();
    useCarouselStore.temporal.getState().clear();

    // Default state starts with 5 completely clean blank slides (0 prefilled words)
    expect(useCarouselStore.getState().deck.slides.length).toBe(5);
    expect(useCarouselStore.getState().deck.slides[0]!.headline).toBe('');
    expect(useCarouselStore.getState().deck.slides[1]!.indexLabel).toBe('');
    expect(useCarouselStore.getState().deck.slides[1]!.mythLabel).toBe('');
    expect(useCarouselStore.getState().deck.captionText).toBe('');

    // Clicking "Try Example" populates 8 realistic DistriDash slides and restores cleanly on Undo
    store.loadExampleDeck();
    expect(useCarouselStore.getState().deck.slides.length).toBe(8);
    expect(useCarouselStore.getState().deck.slides[7]!.ctaUrl).toBe('https://distridash.com');
    useCarouselStore.temporal.getState().undo();
    expect(useCarouselStore.getState().deck.slides.length).toBe(5);
    expect(useCarouselStore.getState().deck.slides[0]!.headline).toBe('');

    // Switching CarouselTemplate changes visual style without altering any slide copy
    store.updateActiveSlide({ headline: 'Keep This Exact Copy' });
    store.applyTemplate('swiss-bold');
    expect(useCarouselStore.getState().deck.templateId).toBe('swiss-bold');
    expect(useCarouselStore.getState().brandKits[0]!.backgroundColor).toBe('#F4F4F0');
    expect(useCarouselStore.getState().deck.slides[0]!.headline).toBe('Keep This Exact Copy');

    // Unlimited slide creation beyond freemium 5-slide caps (clean blank slides)
    for (let i = 0; i < 6; i++) {
      store.addSlide();
    }
    expect(useCarouselStore.getState().deck.slides.length).toBe(11);
    expect(useCarouselStore.getState().deck.slides[10]!.headline).toBe('');

    // Blueprint deck assembly
    const bp = DECK_BLUEPRINTS[0]!;
    store.applyBlueprint(bp.buildSlides(false));
    expect(useCarouselStore.getState().deck.slides.length).toBe(bp.slidesCount);
    expect(useCarouselStore.getState().deck.slides[0]!.archetype).toBe('cover-hook');
    expect(useCarouselStore.getState().deck.slides[bp.slidesCount - 1]!.archetype).toBe('cta-qr');

    // Reorder + Hide + Undo verification
    const firstId = useCarouselStore.getState().deck.slides[0]!.id;
    store.reorderSlides(0, 2);
    expect(useCarouselStore.getState().deck.slides[2]!.id).toBe(firstId);

    useCarouselStore.temporal.getState().undo();
    expect(useCarouselStore.getState().deck.slides[0]!.id).toBe(firstId);

    store.toggleHideSlide(firstId);
    expect(useCarouselStore.getState().deck.slides[0]!.hidden).toBe(true);

    store.resetDeck();
  });
});
