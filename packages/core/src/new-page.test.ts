import { describe, expect, it } from 'vitest';
import { addDays } from './dates.ts';
import {
  contentFunnel,
  isWeakNewPage,
  median,
  type NewPageRow,
  newPageMilestones,
} from './new-page.ts';

const page = (path: string, deployed: string, index: number | null, impr?: number): NewPageRow => ({
  path,
  deployed,
  indexed: index === null ? null : addDays(deployed, index),
  firstImpression: impr === undefined ? null : addDays(deployed, impr),
  firstClick: null,
  checkpoints: {},
});

describe('new page verdict', () => {
  it('takes the median of even and odd lists', () => {
    expect(median([9, 1, 4])).toBe(4);
    expect(median([9, 1, 4, 6])).toBe(5);
    expect(median([])).toBeNull();
  });

  it('compares with the site median only from five pages with the milestone', () => {
    const four = [2, 4, 9, 12].map((d, i) => page(`/p${i}`, '2026-08-01', d));
    expect(newPageMilestones(four).site_median_days.index).toBeNull();
    const five = [...four, page('/p4', '2026-08-01', 20), page('/p5', '2026-08-01', null)];
    const m = newPageMilestones(five);
    expect(m.site_median_days.index).toBe(9);
    expect(m.pages.find((p) => p.path === '/p5')?.days_to.index).toBeNull();
  });

  it('turns checkpoint sums into an impression-weighted position', () => {
    const r = {
      ...page('/a', '2026-06-01', 3),
      checkpoints: { 28: { clicks: 4, impressions: 200, posw: 2460 } },
    };
    expect(newPageMilestones([r]).pages[0]?.checkpoints).toEqual([
      { day: 28, clicks: 4, impressions: 200, position: 12.3 },
    ]);
  });

  it('calls a page weak 28 days after indexing without impressions', () => {
    const r = page('/a', '2026-10-01', 5);
    expect(isWeakNewPage(r, '2026-11-02')).toBe(false);
    expect(isWeakNewPage(r, '2026-11-03')).toBe(true);
    expect(isWeakNewPage(page('/a', '2026-10-01', 5, 40), '2026-12-01')).toBe(false);
    expect(isWeakNewPage(page('/a', '2026-01-01', null), '2026-12-01')).toBe(false);
  });

  it('counts the funnel over pages shipped in the last 90 days', () => {
    const f = contentFunnel(
      [
        page('/old', '2026-09-01', 2, 5),
        page('/a', '2026-09-03', 2, 5),
        page('/b', '2026-10-01', 4),
        page('/c', '2026-11-20', null),
      ],
      '2026-12-01',
    );
    expect(f).toEqual({ days: 90, shipped: 3, indexed: 2, with_impressions: 1, with_clicks: 0 });
  });
});
