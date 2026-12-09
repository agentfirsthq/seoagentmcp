import { describe, expect, it } from 'vitest';
import { eachDay } from '../dates.ts';
import { dropAlerts } from './drop-alerts.ts';

// 35 days: the 28 the detector treats as normal, then the week under test.
const days = eachDay('2026-10-01', '2026-11-04');
const flat = days.map((date) => ({ date, clicks: 20 }));

describe('dropAlerts', () => {
  it('fires on a week well below the prior 28 days and keeps the quiet series silent', () => {
    const gone = days.map((date, i) => ({ date, clicks: i < 28 ? 20 : 5 }));
    const [hit] = dropAlerts(
      [
        { path: '/gone', rows: gone },
        { path: '/flat', rows: flat },
      ],
      days,
    );
    expect(hit).toMatchObject({ path: '/gone', pct: -0.75, week: 5, normal: 20 });
    expect(hit?.z).toBeLessThan(-2);
  });

  it('keeps a flat series quiet', () => {
    expect(dropAlerts([{ path: '/flat', rows: flat }], days)).toEqual([]);
  });

  it('counts a missing day as zero clicks', () => {
    const [hit] = dropAlerts([{ path: null, rows: flat.slice(0, 28) }], days);
    expect(hit).toMatchObject({ path: null, week: 0, pct: -1, normal: 20 });
  });
});
