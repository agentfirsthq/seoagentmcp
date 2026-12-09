import type { Change, MetricSeries, Summary, Verdict } from '@seoagentmcp/contracts';
import { describe, expect, it } from 'vitest';
import { outcomeCounts, pickRows, scopeTotals, sumSeries } from './dashboards';

const totals = (clicks: number, impressions: number, position: number | null) => ({
  clicks,
  impressions,
  ctr: impressions ? clicks / impressions : 0,
  position,
});
const summary = (site: string, cur: ReturnType<typeof totals>) =>
  ({ site, current: cur, previous: cur }) as Summary;

describe('scopeTotals', () => {
  it('sums clicks, derives ctr and weights position by impressions', () => {
    const t = scopeTotals([
      summary('a.com', totals(10, 100, 4)),
      summary('b.com', totals(30, 300, 8)),
      summary('c.com', totals(0, 0, null)),
    ]);
    expect(t?.current).toEqual({ clicks: 40, impressions: 400, ctr: 0.1, position: 7 });
  });
});

describe('sumSeries', () => {
  it('adds by date, keeps the last days and the earliest partial day', () => {
    const s = (points: [string, number][], partial: string | null) =>
      ({
        points: points.map(([date, value]) => ({ date, value })),
        partial_from: partial,
      }) as MetricSeries;
    const r = sumSeries(
      [
        s(
          [
            ['2026-11-01', 1],
            ['2026-11-02', 2],
            ['2026-11-03', 3],
          ],
          '2026-11-03',
        ),
        s(
          [
            ['2026-11-02', 5],
            ['2026-11-03', 5],
          ],
          '2026-11-02',
        ),
      ],
      2,
    );
    expect(r).toEqual({
      points: [
        { date: '2026-11-02', value: 7 },
        { date: '2026-11-03', value: 8 },
      ],
      partial_from: '2026-11-02',
    });
  });
});

describe('pickRows', () => {
  const row = (clicks: number, impressions: number, position: number, d: number) => ({
    clicks,
    impressions,
    position,
    clicks_delta: d,
  });
  it('keeps positions 8–20 and ranks them by impressions', () => {
    const rows = [row(9, 10, 3, 0), row(1, 50, 12, 0), row(2, 90, 19, 0), row(5, 99, 25, 0)];
    expect(pickRows(rows, 'page2', 5).map((r) => r.impressions)).toEqual([90, 50]);
  });
});

describe('outcomeCounts', () => {
  it('prefers the verdict over the outcome stored on the change', () => {
    const c = (id: string, verdict: Change['verdict']) => ({ id, verdict }) as Change;
    const counts = outcomeCounts(
      [c('a', 'measuring'), c('b', 'helped'), c('d', null)],
      [{ change_id: 'a', outcome: 'hurt' } as Verdict],
    );
    expect(counts).toEqual({ helped: 1, hurt: 1, no_effect: 0, measuring: 0, inconclusive: 0 });
  });
});
