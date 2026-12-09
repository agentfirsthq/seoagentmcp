import { describe, expect, it } from 'vitest';
import { findCannibals, type QueryWeek } from './cannibal.ts';

const row = (week: number, path: string, impressions: number, query = 'seo tool'): QueryWeek => ({
  query,
  week,
  path,
  clicks: 0,
  impressions,
});

describe('findCannibals', () => {
  it('flags a query whose leading page keeps changing', () => {
    const found = findCannibals([
      row(0, '/a', 100),
      row(1, '/b', 100),
      row(2, '/a', 100),
      row(3, '/b', 100),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ query: 'seo tool', leader: '/a', flips: 3 });
    expect(found[0]?.paths).toEqual([
      { path: '/a', impressions: 200, clicks: 0, weeksLed: 2 },
      { path: '/b', impressions: 200, clicks: 0, weeksLed: 2 },
    ]);
  });

  it('skips a query with one stable leader', () => {
    const weeks = [0, 1, 2, 3].flatMap((week) => [row(week, '/a', 100), row(week, '/b', 40)]);
    expect(findCannibals(weeks)).toEqual([]);
  });

  it('skips an alternating query below the impressions floor', () => {
    const weeks = [0, 1, 2, 3].map((week) => row(week, week % 2 ? '/b' : '/a', 20));
    expect(findCannibals(weeks)).toEqual([]);
  });
});
