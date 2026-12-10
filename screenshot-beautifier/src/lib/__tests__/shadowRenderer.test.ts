import { describe, expect, it } from 'vitest';
import { getShadowLayers } from '../shadowRenderer';

describe('shadowRenderer layers', () => {
  it('returns 0 passes at 0% shadow and 5 full vs 2 fast passes above 0%', () => {
    expect(getShadowLayers(0)).toHaveLength(0);

    const full = getShadowLayers(65, false);
    expect(full).toHaveLength(5);
    expect(full[4]!.offsetY).toBeGreaterThan(full[4]!.offsetX);
    expect(full[4]!.blur).toBeGreaterThan(full[0]!.blur);

    const fast = getShadowLayers(65, true);
    expect(fast).toHaveLength(2);
  });
});
