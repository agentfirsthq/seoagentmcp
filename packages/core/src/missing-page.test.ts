import { describe, expect, it } from 'vitest';
import { findMissingPages, type QueryLanding } from './missing-page.ts';

const land = (query: string, impressions: number, position: number, path = '/'): QueryLanding => ({
  query,
  path,
  clicks: 0,
  impressions,
  posw: impressions * position,
});
const run = (
  landings: QueryLanding[],
  extra: Partial<Parameters<typeof findMissingPages>[0]> = {},
) =>
  findMissingPages({
    domain: 'acme.com',
    landings,
    sitePaths: ['/', '/pricing', '/mileage-tracker'],
    demand: [],
    siteImpressions: 10_000,
    taken: [],
    slots: 3,
    ...extra,
  });

describe('findMissingPages', () => {
  it('scales the impressions threshold with the site (spec fixture)', () => {
    const at = (n: number, siteImpressions: number) =>
      run([land('tessaly alternative', n, 14)], { siteImpressions });
    expect(at(300, 100_000).map((m) => m.path)).toEqual(['/tessaly-alternative']);
    expect(at(50, 100_000)).toEqual([]);
    expect(at(60, 2_000)).toHaveLength(1);
    expect(at(59, 2_000)).toEqual([]);
    expect(at(29, 100)).toEqual([]);
    expect(at(30, 100)).toHaveLength(1);
  });

  it('skips brand queries, page-1 queries and queries an existing page covers', () => {
    const found = run([
      land('acme login', 500, 14),
      land('rendering prices', 500, 40, '/guides/rendering-cost'),
      land('invoice template', 500, 8),
      land('uber mileage tracker', 500, 14),
      land('invoice generator', 500, 14),
    ]);
    expect(found.map((m) => m.path)).toEqual(['/invoice-generator']);
    const www = run([land('acme login', 500, 14)], { domain: 'www.acme.com' });
    expect(www).toEqual([]);
  });

  it('groups close queries into one page and sums them', () => {
    const [m] = run([
      land('tessaly alternative', 300, 14),
      land('tessaly alternatives', 200, 18, '/pricing'),
      land('invoice generator', 100, 14),
    ]);
    expect(m).toMatchObject({ path: '/tessaly-alternative', impressions: 500, landing: '/' });
    expect(m?.queries.map((q) => q.query)).toEqual(['tessaly alternative', 'tessaly alternatives']);
  });

  it('fills only the free slots, Search Console groups before agent demand', () => {
    const landings = [land('tessaly alternative', 400, 14), land('invoice generator', 300, 14)];
    const demand = [{ query: 'Receipt Scanner', volume: 9000, source: 'keyword_planner' }];
    expect(run(landings, { demand, slots: 3 }).map((m) => [m.path, m.source])).toEqual([
      ['/tessaly-alternative', 'gsc'],
      ['/invoice-generator', 'gsc'],
      ['/receipt-scanner', 'agent'],
    ]);
    const market = [{ query: 'invoice template', volume: 20000, source: 'dataforseo' }];
    expect(run([], { demand: [...demand, ...market], slots: 3 }).map((m) => m.source)).toEqual([
      'market',
      'agent',
    ]);
    expect(run(landings, { demand, slots: 1, taken: ['/tessaly-alternative'] })).toMatchObject([
      { path: '/invoice-generator' },
    ]);
  });
});
