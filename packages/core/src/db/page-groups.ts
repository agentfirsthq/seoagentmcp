import type { Period } from '@seoagentmcp/contracts';
import { sql } from 'drizzle-orm';
import { parsePageGroups, scoreboard } from '../page-groups.ts';
import { dataWindow, rows } from './report.ts';
import { owned, type Tenant } from './tenant.ts';

export async function getScoreboard(t: Tenant, domain: string, days = 7) {
  const w = await dataWindow(t, { days });
  const groups = await groupScoreboard(t, domain, w.cur, w.prev);
  return groups && { period: w.cur, compare: w.prev, groups };
}

export async function groupScoreboard(t: Tenant, domain: string, cur: Period, prev: Period) {
  const [site] = await rows<{ id: string; groups: string | null }>(
    t,
    sql`select id, (select value from site_context c where c.site_id = sites.id
        and c.key = 'page_groups') groups from sites where ${owned(t, domain)}`,
  );
  if (!site) return null;
  const inCur = sql`date between ${cur.from} and ${cur.to}`;
  const inPrev = sql`date between ${prev.from} and ${prev.to}`;
  const [pages, queries] = await Promise.all([
    rows<{ path: string; clicks: number; prev: number; impressions: number; posw: number }>(
      t,
      sql`select path,
          sum(case when ${inCur} then clicks else 0 end) clicks,
          sum(case when ${inPrev} then clicks else 0 end) prev,
          sum(case when ${inCur} then impressions else 0 end) impressions,
          sum(case when ${inCur} then position * impressions else 0 end) posw
        from gsc_page_daily where site_id = ${site.id} and (${inCur} or ${inPrev}) group by path`,
    ),
    rows<{ path: string; impressions: number; position: number }>(
      t,
      sql`select path, sum(impressions) impressions,
          sum(position * impressions) / nullif(sum(impressions), 0) position
        from gsc_daily where site_id = ${site.id} and ${inCur}
        group by path, query having sum(impressions) > 0`,
    ),
  ]);
  return scoreboard(pages, queries, parsePageGroups(site.groups ?? undefined));
}
