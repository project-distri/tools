import { describe, expect, it } from 'vitest';
import { deterministicNoiseValue } from '../redaction';

describe('redaction noise generator', () => {
  it('produces bounded deterministic pseudo-random grain values', () => {
    const a = deterministicNoiseValue(4, 9, 123);
    const b = deterministicNoiseValue(4, 9, 123);
    const c = deterministicNoiseValue(5, 9, 123);

    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThanOrEqual(1);
  });
});
