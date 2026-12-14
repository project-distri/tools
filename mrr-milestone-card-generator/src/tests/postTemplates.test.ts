/**
 * @module tests/postTemplates
 * Unit tests for the 3-framework Companion Milestone Post Writer, mini SaaS ARR/customers/LTV
 * calculators, and PNG export filename sanitization.
 */
import { describe, expect, it } from 'vitest';
import { buildCompanionPosts, computeMiniSaasCalcs } from '../engine/postTemplates';
import { sanitizeExportFilename } from '../lib/export';
import { createExampleCardState, createInitialCardState } from '../presets/milestones';

describe('Companion Milestone Post Writer', () => {
  it('generates 3 distinct frameworks referencing active card metrics and normalized channels', () => {
    const state = createExampleCardState();
    const drafts = buildCompanionPosts(state);

    expect(drafts.map((d) => d.id)).toEqual(['timeline', 'channel-breakdown', 'lesson']);
    expect(drafts[0]?.text).toContain('$2,450 MRR');
    expect(drafts[0]?.text).toContain('DistriDash');
    expect(drafts[1]?.text).toContain('X Threads: 44%');
    expect(drafts[1]?.text).toContain('Reddit (r/SaaS): 36%');
    expect(drafts[1]?.text).toContain('Show HN & Search: 20%');
  });

  it('uses clean neutral fallbacks when initial card state is blank', () => {
    const blank = createInitialCardState();
    const drafts = buildCompanionPosts(blank);
    expect(drafts).toHaveLength(3);
    expect(drafts[0]?.text).toContain('our SaaS');
    expect(drafts[0]?.text).not.toContain('undefined');
  });
});

describe('Mini SaaS calculators & PNG export filename sanitizer', () => {
  it('computes ARR, customers required to reach target MRR, lifespan, and LTV accurately', () => {
    const res = computeMiniSaasCalcs({
      currentMrr: 2500,
      targetMrr: 10000,
      arpu: 49,
      monthlyChurnPct: 4,
    });
    expect(res.arr).toBe(30000);
    // (10000 - 2500) / 49 = 153.06 -> ceil = 154
    expect(res.customersNeeded).toBe(154);
    // 100 / 4 = 25 months; 25 * 49 = 1225
    expect(res.avgLifespanMonths).toBe(25);
    expect(res.impliedLtv).toBe(1225);
  });

  it('handles zero churn gracefully with null lifespan/LTV and clamps negative goals', () => {
    const res = computeMiniSaasCalcs({
      currentMrr: 5000,
      targetMrr: 3000,
      arpu: 29,
      monthlyChurnPct: 0,
    });
    expect(res.customersNeeded).toBe(0);
    expect(res.avgLifespanMonths).toBeNull();
    expect(res.impliedLtv).toBeNull();
  });

  it('sanitizes arbitrary metric strings into safe lowercase PNG filenames', () => {
    expect(sanitizeExportFilename('$10,000 MRR! 🚀 (2026)')).toBe('10-000-mrr-2026');
    expect(sanitizeExportFilename('   ')).toBe('milestone-card');
  });
});
