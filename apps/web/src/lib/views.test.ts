import type { Change, QueryRow, Summary, Verdict } from '@seoagentmcp/contracts';
import { describe, expect, it } from 'vitest';
import { changeOutcome, changeSortValue, inChangeView, inQueryView, periodRows } from './views';

const as = <T>(x: object) => x as unknown as T;

describe('query and page views', () => {
  const q = (position: number | null, clicks_delta: number | null) =>
    as<QueryRow>({ position, clicks_delta });
  it('Page 2 is positions 8 to 20 inclusive, unranked excluded', () => {
    expect(inQueryView(q(8, 0), 'Page 2 · 8–20')).toBe(true);
    expect(inQueryView(q(20, 0), 'Page 2 · 8–20')).toBe(true);
    expect(inQueryView(q(20.1, 0), 'Page 2 · 8–20')).toBe(false);
    expect(inQueryView(q(null, 0), 'Page 2 · 8–20')).toBe(false);
  });
  it('Dropping needs a negative delta, null does not count', () => {
    expect(inQueryView(q(1, -1), 'Dropping')).toBe(true);
    expect(inQueryView(q(1, null), 'Dropping')).toBe(false);
  });
});

describe('change rows', () => {
  const row = (verdict: Partial<Verdict> | undefined, flag: Change['verdict'] = null) => ({
    change: as<Change>({ verdict: flag }),
    verdict: verdict && as<Verdict>(verdict),
  });

  it('prefers the measured outcome and falls back to the change flag', () => {
    expect(changeOutcome(row({ outcome: 'hurt' }, 'helped'))).toBe('hurt');
    expect(changeOutcome(row(undefined, 'measuring'))).toBe('measuring');
    expect(changeOutcome(row(undefined))).toBeNull();
  });

  it('filters by the same fallback', () => {
    expect(inChangeView(row(undefined, 'measuring'), 'Measuring')).toBe(true);
    expect(inChangeView(row({ outcome: 'helped' }, 'measuring'), 'Measuring')).toBe(false);
    expect(inChangeView(row(undefined), 'All')).toBe(true);
    expect(inChangeView(row(undefined), 'Hurt')).toBe(false);
  });

  it('sorts unmeasured as undefined, not 0', () => {
    expect(changeSortValue(row({ outcome: 'measuring', pct: 0 }))).toBeUndefined();
    expect(changeSortValue(row(undefined))).toBeUndefined();
    expect(changeSortValue(row({ outcome: 'inconclusive', pct: 0 }))).toBeUndefined();
    expect(changeSortValue(row({ outcome: 'no_effect', pct: 0 }))).toBe(0);
    expect(changeSortValue(row({ outcome: 'hurt', pct: -0.08 }))).toBe(-0.08);
  });
});

describe('periodRows', () => {
  const s = as<Summary>({
    current: { clicks: 120, impressions: 1000, ctr: 0.12, position: 7 },
    previous: { clicks: 100, impressions: 0, ctr: 0.1, position: 9 },
  });
  const rows = periodRows(s);

  it('computes relative deltas and null on a zero base', () => {
    expect(rows[0]?.delta).toBeCloseTo(0.2);
    expect(rows[1]?.delta).toBeNull();
  });

  it('uses absolute places for position, lower is better', () => {
    const p = rows[3];
    expect(p?.position).toBe(true);
    expect(p?.delta).toBe(-2);
  });
});
