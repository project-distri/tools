import { describe, expect, it } from 'vitest';
import {
  buildVectorCodeSvg,
  CODE_LANGUAGES,
  CODE_THEMES,
  tokenizeCodeSnippet,
} from '../engine/codeRenderer';
import { createInitialDocumentState } from '../state/store';

describe('Shiki Code Engine & Vector SVG Export', () => {
  it('exposes multi-language & theme lazy loaders cleanly', () => {
    expect(CODE_LANGUAGES.length).toBeGreaterThanOrEqual(10);
    expect(CODE_THEMES.length).toBeGreaterThanOrEqual(6);
  });

  it('tokenizes TypeScript & Python asynchronously with pure JS RegExp engine and builds XSS-safe SVG', async () => {
    const tsScene = await tokenizeCodeSnippet(
      `const msg = "Hello <script>alert(1)</script> & 'world'";\nexport const n = 42;`,
      'typescript',
      'github-dark'
    );
    expect(tsScene.lines.length).toBe(2);
    const tokenColors = new Set(tsScene.lines.flat().map((t) => t.color).filter(Boolean));
    expect(tokenColors.size).toBeGreaterThanOrEqual(2);

    const doc = createInitialDocumentState();
    doc.codeBlock.title = 'test<unsafe>&file.ts';
    const svg = buildVectorCodeSvg(tsScene, doc.codeBlock, '#0F172A');

    expect(svg.startsWith('<?xml version="1.0"')).toBe(true);
    expect(svg).toContain('<tspan fill=');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).toContain('&amp;');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('test&lt;unsafe&gt;&amp;file.ts');

    const pyScene = await tokenizeCodeSnippet(
      `def track_mrr(plan: str) -> int:\n    return 2900`,
      'python',
      'nord'
    );
    expect(pyScene.lines.length).toBe(2);
    expect(pyScene.bg).not.toBe(tsScene.bg);
  });
});
