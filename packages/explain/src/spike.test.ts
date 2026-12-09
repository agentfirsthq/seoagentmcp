import { describe, expect, it } from 'vitest';
import { analyze, runRules } from './engine.ts';
import type { Data } from './types.ts';

const side = (clicks: number) => ({ clicks, impressions: clicks * 20, posw: 3 * clicks * 20 });
const day = (n: number, clicks: number) => ({
  date: `2026-10-${String(n).padStart(2, '0')}`,
  clicks,
  impressions: clicks * 20,
});
const data = (before: number[]): Data => {
  const total = before.reduce((a, b) => a + b, 0);
  return {
    signal: {
      site: 'acme.com',
      path: null,
      before: { from: '2026-10-01', to: '2026-10-07' },
      after: { from: '2026-10-08', to: '2026-10-14' },
    },
    target: { before: side(total), after: side(70) },
    days: [...before, ...Array(7).fill(10)].map((c, i) => day(i + 1, c)),
    pages: [],
    queries: [],
    changes: [],
    updates: [],
    index: { before: null, after: null },
    yearAgo: null,
  };
};

describe('drop after a spike', () => {
  it('is the level coming back when two before days carry the loss, and no cause is named', () => {
    const r = runRules(analyze(data([10, 10, 60, 50, 10, 10, 10])));
    expect(r.spike).toEqual({
      metric: 'clicks',
      days: ['2026-10-03', '2026-10-04'],
      pages: [],
      share: 1,
    });
    expect(r.causes).toEqual([]);
  });

  it('is a real drop when the before window was evenly higher', () => {
    expect(runRules(analyze(data([20, 20, 20, 20, 20, 20, 20]))).spike).toBeNull();
  });
});
