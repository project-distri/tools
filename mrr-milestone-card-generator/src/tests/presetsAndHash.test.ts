/**
 * @module tests/presetsAndHash
 * Unit tests verifying the 12 SaaS milestone presets, clean blank cold-start defaults,
 * explicit DistriDash example hydration, SEO `?preset=` spoke resolution, and `#mrr=` hash state.
 */
import { describe, expect, it } from 'vitest';
import {
  decodeCardStateFromHash,
  encodeCardStateToHash,
  loadInitialCardState,
} from '../lib/storage';
import {
  createExampleCardState,
  createInitialCardState,
  MILESTONE_TEMPLATES,
  resolveMilestonePresetQuery,
} from '../presets/milestones';
import { RATIO_SPECS } from '../presets/ratios';
import { CARD_THEMES } from '../presets/themes';

describe('milestone presets and clean cold-start invariants', () => {
  it('ships 12 unique milestone presets with unique SEO slugs', () => {
    expect(MILESTONE_TEMPLATES).toHaveLength(12);
    const ids = new Set(MILESTONE_TEMPLATES.map((t) => t.id));
    const slugs = new Set(MILESTONE_TEMPLATES.map((t) => t.seoSlug));
    expect(ids.size).toBe(12);
    expect(slugs.size).toBe(12);

    // Ensure key DistriDash signature & milestone presets exist
    expect(ids.has('channel-attribution')).toBe(true);
    expect(ids.has('first-dollar')).toBe(true);
    expect(ids.has('1k-mrr')).toBe(true);
    expect(ids.has('v2-shipped')).toBe(true);
  });

  it('starts cleanly blank on cold boot with no forced DistriDash copy and watermark disabled', () => {
    const initial = createInitialCardState();
    expect(initial.heroMetric).toBe('');
    expect(initial.milestoneBadge).toBe('');
    expect(initial.productName).toBe('');
    expect(initial.productHandle).toBe('');
    expect(initial.showMadeWithDistriDash).toBe(false);
    expect(initial.ratioId).toBe('16:9-hd');
  });

  it('populates DistriDash attribution card only when createExampleCardState is invoked', () => {
    const example = createExampleCardState();
    expect(example.productName).toBe('DistriDash');
    expect(example.productHandle).toBe('distridash.com');
    expect(example.layoutMode).toBe('attribution');
    expect(example.channels.length).toBeGreaterThanOrEqual(3);
  });

  it('ships expected canvas ratios (16:9 HD, 16:9 X, 1:1, 4:5) and visual themes', () => {
    expect(RATIO_SPECS.map((r) => r.id)).toEqual(['16:9-hd', '16:9-x', '1:1', '4:5']);
    expect(CARD_THEMES.length).toBeGreaterThanOrEqual(5);
  });

  it('resolves SEO spoke query parameters by both full seoSlug and short template id', () => {
    const bySlug = resolveMilestonePresetQuery('?preset=1k-mrr-card-generator');
    expect(bySlug?.id).toBe('1k-mrr');

    const byId = resolveMilestonePresetQuery('?preset=first-dollar');
    expect(byId?.seoSlug).toBe('first-dollar-milestone-card');

    expect(resolveMilestonePresetQuery('?preset=does-not-exist')).toBeNull();
  });
});

describe('bookmark #mrr= hash round-trip and SEO query loading', () => {
  it('encodes card state into #mrr= hash while stripping large uploaded base64 logos', () => {
    const base = createExampleCardState();
    base.logoMode = 'uploaded';
    base.uploadedLogoDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA';

    const hash = encodeCardStateToHash(base);
    expect(hash.startsWith('#mrr=')).toBe(true);

    const decoded = decodeCardStateFromHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded?.heroMetric).toBe('$2,450 MRR');
    expect(decoded?.uploadedLogoDataUrl).toBe('');
    expect(decoded?.logoMode).toBe('monogram');
  });

  it('hydrates bookmark hash before SEO query parameter when both exist', () => {
    const customState = {
      ...createInitialCardState(),
      heroMetric: '$8,200 MRR',
      productName: 'AcmeMetrics',
    };
    const hash = encodeCardStateToHash(customState);
    const loaded = loadInitialCardState('?preset=1k-mrr-card-generator', hash);
    expect(loaded.heroMetric).toBe('$8,200 MRR');
    expect(loaded.productName).toBe('AcmeMetrics');

    const seoLoaded = loadInitialCardState('?preset=1k-mrr-card-generator', '');
    expect(seoLoaded.milestoneTemplateId).toBe('1k-mrr');
    expect(seoLoaded.milestoneBadge).toBe('$1,000 MRR Milestone');
    expect(seoLoaded.heroMetric).toBe('$1,040');
  });
});
