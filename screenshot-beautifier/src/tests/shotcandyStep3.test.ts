import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeAvatarInitials,
  formatCompactMetric,
  getPostCardTheme,
  parseRichPostRuns,
  POST_CARD_THEMES,
} from '../engine/postCardRenderer';
import { resolveModeSubjectSurface } from '../engine/renderer2d';
import { createInitialDocumentState, useStudioStore } from '../state/store';

describe('ShotCandy Step 3: Social Post & 5-Star Testimonial Card Mode', () => {
  beforeEach(() => {
    useStudioStore.getState().resetDocument();
    useStudioStore.temporal.getState().clear();
  });

  it('parses #hashtags, @mentions, and URLs cleanly across multi-line wrapped copy', () => {
    const body = 'Launching #DistriDash with @mayabuilds\nLive at https://distridash.com today!';
    const wrapped = [
      'Launching #DistriDash with',
      '@mayabuilds',
      'Live at https://distridash.com',
      'today!',
    ];
    const runs = parseRichPostRuns(body, wrapped);

    expect(runs[0]).toEqual([
      ['Launching ', false],
      ['#DistriDash', true],
      [' with', false],
    ]);
    expect(runs[1]).toEqual([['@mayabuilds', true]]);
    expect(runs[2]).toEqual([
      ['Live at ', false],
      ['https://distridash.com', true],
    ]);
    expect(runs[3]).toEqual([['today!', false]]);
  });

  it('formats compact engagement metrics and computes deterministic initials', () => {
    expect(formatCompactMetric(48)).toBe('48');
    expect(formatCompactMetric(1240)).toBe('1.2K');
    expect(formatCompactMetric(2_000_000)).toBe('2M');
    expect(computeAvatarInitials('Maya Chen')).toBe('MC');
    expect(computeAvatarInitials('Nikki')).toBe('N');
    expect(computeAvatarInitials('')).toBe('?');
  });

  it('defines five accessible post themes with fallback to Paper Light', () => {
    expect(POST_CARD_THEMES.length).toBe(5);
    expect(getPostCardTheme('midnight').dark).toBe(true);
    expect(getPostCardTheme('unknown').id).toBe('light');
  });

  it('strips macOS window chrome cleanly in post mode via canonical resolveModeSubjectSurface', () => {
    const doc = createInitialDocumentState();
    doc.mode = 'post';
    doc.subjects[0]!.frameStyle = 'macos-dark';

    const fakePostCanvas = { width: 1280, height: 640 } as unknown as CanvasImageSource;
    const resolved = resolveModeSubjectSurface(doc, doc.subjects[0]!, {
      postCanvas: fakePostCanvas,
    });
    expect(resolved.subject.frameStyle).toBe('none');
    expect(resolved.subject.naturalWidth).toBe(1280);
    expect(resolved.subject.crop).toEqual({ x: 0, y: 0, w: 1, h: 1 });

    doc.subjects[0]!.frameStyle = 'outline';
    const outlineResolved = resolveModeSubjectSurface(doc, doc.subjects[0]!, {
      postCanvas: fakePostCanvas,
    });
    expect(outlineResolved.subject.frameStyle).toBe('outline');
  });

  it('tracks postCard mutations in store undo/redo and cleans on reset', () => {
    const store = useStudioStore.getState();
    store.setMode('post');
    store.updateDoc((d) => {
      if (d.postCard) {
        d.postCard.variant = 'testimonial';
        d.postCard.rating = 4;
      }
    });

    expect(useStudioStore.getState().postCard?.variant).toBe('testimonial');
    expect(useStudioStore.getState().postCard?.rating).toBe(4);

    useStudioStore.temporal.getState().undo();
    expect(useStudioStore.getState().postCard?.variant).toBe('social');

    useStudioStore.getState().resetDocument();
    expect(useStudioStore.getState().mode).toBe('screenshot');
    expect(useStudioStore.getState().postCard?.variant).toBe('social');
  });
});
