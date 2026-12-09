import { describe, expect, it } from 'vitest';
import { firstActive, indexTo100, verdictStats } from './stats';

describe('verdictStats', () => {
  it('measures the post mean against the pre band, pct as a fraction', () => {
    const s = verdictStats([10, 12, 8, 10], [15, 15]);
    expect(s.pct).toBeCloseTo(0.5);
    expect(s.hi).toBeLessThan(15);
    expect(s.z).toBeGreaterThan(2);
  });

  it('stays finite on a flat or empty baseline', () => {
    expect(verdictStats([0, 0], [3])).toEqual({ pct: 0, z: 0, lo: 0, hi: 0 });
  });
});

describe('indexTo100', () => {
  it('starts at 100', () => {
    expect(indexTo100([50, 100, 25])).toEqual([100, 200, 50]);
  });

  it('indexes to the first non-zero value after leading zeros', () => {
    expect(indexTo100([0, 0, 4, 8])).toEqual([0, 0, 100, 200]);
  });

  it('leaves an all-zero series alone', () => {
    expect(indexTo100([0, 0])).toEqual([0, 0]);
  });
});

describe('firstActive', () => {
  it('finds the first day every series has data', () => {
    expect(firstActive([0, 0, 3, 4], [0, 1, 2, 3])).toBe(2);
  });

  it('is 0 when there is no such day', () => {
    expect(firstActive([0, 0], [1, 1])).toBe(0);
  });
});
