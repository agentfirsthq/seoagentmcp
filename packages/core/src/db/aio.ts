import { schema } from '@seoagentmcp/db';
import { sql } from 'drizzle-orm';
import { getSite } from './entities.ts';
import { dataWindow, rows } from './report.ts';
import type { Tenant } from './tenant.ts';

const c = schema.aioChecks;

export type AioCheck = {
  query: string;
  hasAio: boolean;
  cited: boolean;
  ourUrl: string | null;
  sources: { url: string; title?: string | undefined }[];
  costUsd: number;
};

/** One check per query and day; a repeat the same day replaces it. */
export async function saveAioCheck(t: Tenant, domain: string, date: string, check: AioCheck) {
  const site = await getSite(t, domain);
  if (!site) return false;
  const values = { ...check, query: check.query.toLowerCase(), siteId: site.id, date };
  await t.db
    .insert(c)
    .values(values)
    .onConflictDoUpdate({ target: [c.siteId, c.query, c.date], set: values });
  return true;
}

/**
 * The page's top 10 queries by impressions with the latest AI Overview check of each; null while
 * none of them was ever checked.
 */
export async function getPageAio(t: Tenant, domain: string, path: string) {
  const site = await getSite(t, domain);
  if (!site) return null;
  const w = await dataWindow(t);
  const top = await rows<{
    query: string;
    impressions: number;
    date: string | null;
    has_aio: number | null;
    cited: number | null;
  }>(
    t,
    sql`select g.query, sum(g.impressions) impressions,
        (select max(date) from aio_checks k where k.site_id = ${site.id} and k.query = g.query) date,
        (select has_aio from aio_checks k where k.site_id = ${site.id} and k.query = g.query order by date desc limit 1) has_aio,
        (select cited from aio_checks k where k.site_id = ${site.id} and k.query = g.query order by date desc limit 1) cited
      from gsc_daily g
      where g.site_id = ${site.id} and g.path = ${path} and g.date between ${w.cur.from} and ${w.cur.to}
      group by g.query order by impressions desc, g.query limit 10`,
  );
  if (!top.some((r) => r.date)) return null;
  return top.map((r) => ({
    query: r.query,
    impressions: r.impressions,
    checked: r.date,
    ai_overview: r.date ? r.has_aio === 1 : null,
    cited: r.date && r.has_aio === 1 ? r.cited === 1 : null,
  }));
}
