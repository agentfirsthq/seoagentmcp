import { describe, expect, it } from 'vitest';
import { type PageAgg, pageOpportunities } from './opportunities.ts';

const days = { recentFrom: '2026-11-30', settleFrom: '2026-11-23' };
const page = (p: Partial<PageAgg>): PageAgg => ({
  domain: 'a.example',
  path: '/guide',
  clicks: 20,
  impressions: 900,
  posw: 900 * 7.8,
  p_clicks: 0,
  recent: 230,
  first_seen: '2026-09-01',
  site_recent: 5000,
  site_earlier: 15000,
  ...p,
});

describe('pageOpportunities', () => {
  it('asks why a page left search instead of rewriting its snippet', () => {
    const found = pageOpportunities(page({ recent: 0 }), days);
    expect(found.map((f) => f.type)).toEqual(['decay']);
    expect(found[0]?.title).toBe('Find out why /guide left search');
  });

  it('keeps snippet tasks when the page only follows a site-wide drop', () => {
    const found = pageOpportunities(page({ recent: 20, site_recent: 400 }), days);
    expect(found.map((f) => f.type)).toEqual(['snippet']);
  });

  it('gives no lift task to a page first seen within the settle window', () => {
    const young = page({ posw: 900 * 16, first_seen: '2026-12-01' });
    expect(pageOpportunities(young, days)).toEqual([]);
    const settled = page({ posw: 900 * 16 });
    expect(pageOpportunities(settled, days).map((f) => f.type)).toEqual(['content']);
  });
});
