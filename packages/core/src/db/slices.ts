import type { Period } from '@seoagentmcp/contracts';
import { sql } from 'drizzle-orm';
import { rows } from './report.ts';
import { owned, type Tenant } from './tenant.ts';

export type BreakdownDimension = 'country' | 'device' | 'type' | 'appearance';
export type SliceRow = {
  key: string;
  clicks: number;
  impressions: number;
  position: number | null;
};

const WPOS = sql`round(sum(g.position * g.impressions) / nullif(sum(g.impressions), 0), 2)`;

/** Site totals split by one dimension over a period, biggest by clicks first. */
export const getBreakdown = (t: Tenant, domain: string, dimension: BreakdownDimension, p: Period) =>
  rows<SliceRow>(
    t,
    sql`select g.key, sum(g.clicks) clicks, sum(g.impressions) impressions, ${WPOS} position
      from gsc_breakdown_daily g join sites on sites.id = g.site_id
      where ${owned(t, domain)} and g.dimension = ${dimension}
        and g.date between ${p.from} and ${p.to}
      group by g.key order by clicks desc, impressions desc`,
  );

/** One page split by device over a period. */
export const getPageDevices = (t: Tenant, domain: string, path: string, p: Period) =>
  rows<SliceRow>(
    t,
    sql`select g.device key, sum(g.clicks) clicks, sum(g.impressions) impressions, ${WPOS} position
      from gsc_device_daily g join sites on sites.id = g.site_id
      where ${owned(t, domain)} and g.path = ${path} and g.date between ${p.from} and ${p.to}
      group by g.device order by clicks desc`,
  );

export type IndexCoverage = {
  date: string;
  states: { verdict: string | null; coverage_state: string | null; pages: number }[];
};

/** Page counts per inspection verdict on the latest inspection day. */
export async function getIndexCoverage(t: Tenant, domain: string): Promise<IndexCoverage | null> {
  const [last] = await rows<{ date: string | null }>(
    t,
    sql`select max(i.date) date from index_status i join sites on sites.id = i.site_id
      where ${owned(t, domain)}`,
  );
  if (!last?.date) return null;
  const states = await rows<IndexCoverage['states'][number]>(
    t,
    sql`select i.verdict, i.coverage_state, count(*) pages
      from index_status i join sites on sites.id = i.site_id
      where ${owned(t, domain)} and i.date = ${last.date}
      group by 1, 2 order by pages desc`,
  );
  return { date: last.date, states };
}

export type Sitemap = {
  url: string;
  last_downloaded: string | null;
  is_pending: boolean;
  errors: number;
  warnings: number;
  submitted: number | null;
};

/** Sitemaps as Search Console reported them on the latest check. */
export async function getSitemaps(t: Tenant, domain: string): Promise<Sitemap[]> {
  const list = await rows<Omit<Sitemap, 'is_pending'> & { is_pending: number }>(
    t,
    sql`select s.url, s.last_downloaded, s.is_pending, s.errors, s.warnings, s.submitted
      from gsc_sitemaps s join sites on sites.id = s.site_id
      where ${owned(t, domain)} and s.date = (
        select max(x.date) from gsc_sitemaps x where x.site_id = s.site_id)
      order by s.url`,
  );
  return list.map((s) => ({ ...s, is_pending: s.is_pending === 1 }));
}
