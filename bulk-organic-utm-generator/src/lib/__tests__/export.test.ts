/**
 * @module lib/__tests__/export.test
 * @description Unit tests covering RFC-4180 CSV escaping, formula-injection neutralization,
 * CSV table serialization, and bulk clipboard formatting (`urls`, `markdown`, `tsv`).
 */

import { describe, expect, it } from 'vitest';
import type { GeneratedUtmLink } from '../../types/utm';
import { buildCsvContent, escapeCsvCell, formatCopyAll } from '../export';

const SAMPLE_LINKS: GeneratedUtmLink[] = [
  {
    id: 'reddit-saas',
    group: 'reddit',
    groupLabel: 'Reddit',
    label: 'r/SaaS',
    utmSource: 'reddit',
    utmMedium: 'social',
    utmCampaign: 'launch-v2',
    utmContent: 'r_saas',
    utmTerm: '',
    rawUrl: 'https://distridash.com/?utm_source=reddit&utm_medium=social&utm_campaign=launch-v2&utm_content=r_saas',
    segments: {
      originAndPath: 'https://distridash.com/',
      preservedQuery: '',
      utmQuery: '?utm_source=reddit&utm_medium=social&utm_campaign=launch-v2&utm_content=r_saas',
      hash: '',
    },
    warnings: [],
    isOverridden: false,
  },
  {
    id: 'x-thread',
    group: 'x',
    groupLabel: 'X',
    label: 'Thread, "Main"',
    utmSource: 'x',
    utmMedium: 'social',
    utmCampaign: 'launch-v2',
    utmContent: 'thread',
    utmTerm: '',
    rawUrl: 'https://distridash.com/?utm_source=x&utm_medium=social&utm_campaign=launch-v2&utm_content=thread',
    segments: {
      originAndPath: 'https://distridash.com/',
      preservedQuery: '',
      utmQuery: '?utm_source=x&utm_medium=social&utm_campaign=launch-v2&utm_content=thread',
      hash: '',
    },
    warnings: [],
    isOverridden: false,
  },
];

describe('escapeCsvCell', () => {
  it('escapes commas and double quotes per RFC-4180 and neutralizes formula prefixes', () => {
    expect(escapeCsvCell('Thread, "Main"')).toBe('"Thread, ""Main"""');
    expect(escapeCsvCell('=HYPERLINK("bad")')).toBe('"\'=HYPERLINK(""bad"")"');
    expect(escapeCsvCell('+SUM(A1)')).toBe("'+SUM(A1)");
  });
});

describe('buildCsvContent', () => {
  it('outputs header and quoted rows cleanly', () => {
    const csv = buildCsvContent(SAMPLE_LINKS);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('channel,placement,utm_source,utm_medium,utm_campaign,utm_content,utm_term,url');
    expect(lines[1]).toContain('Reddit,r/SaaS,reddit,social,launch-v2,r_saas,,https://distridash.com/');
    expect(lines[2]).toContain('X,"Thread, ""Main""",x,social,launch-v2,thread,,https://distridash.com/');
  });
});

describe('formatCopyAll', () => {
  it('supports plain URLs, Markdown checklist, and TSV formats', () => {
    expect(formatCopyAll(SAMPLE_LINKS, 'urls').split('\n')).toHaveLength(2);
    expect(formatCopyAll(SAMPLE_LINKS, 'markdown')).toContain('- **Reddit · r/SaaS**: https://distridash.com/');
    const tsvLines = formatCopyAll(SAMPLE_LINKS, 'tsv').split('\n');
    expect(tsvLines[0]).toBe('Channel\tPlacement\tutm_source\tutm_medium\tutm_campaign\tutm_content\tutm_term\tURL');
    expect(tsvLines).toHaveLength(3);
  });
});
