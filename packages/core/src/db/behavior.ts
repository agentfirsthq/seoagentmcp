import { sql } from 'drizzle-orm';
import { dataWindow, rows } from './report.ts';
import { owned, type Tenant } from './tenant.ts';

type Row = {
  n: number;
  sessions: number | null;
  engaged: number | null;
  views: number | null;
  conversions: number | null;
  prev_views: number | null;
  prev_conversions: number | null;
};

/**
 * The one analytics source a site's visits come from: one with rows since `from` first, then GA4
 * over Umami, so two linked counters never add up and a fresh or revoked one does not hide the other.
 */
export const analyticsSource = (from: string) =>
  sql`g.source_id = (select s.id from sources s where s.site_id = g.site_id
    and s.kind in ('ga4', 'umami')
    order by exists(select 1 from analytics_daily x where x.source_id = s.id and x.date >= ${from}) desc,
      s.kind = 'ga4' desc limit 1)`;

const delta = (cur: number | null, prev: number | null) =>
  cur !== null && prev ? Math.round((cur / prev - 1) * 1e4) / 1e4 : null;

/**
 * Visits from the site's analytics over the data window; null while it has no rows. Site-wide only views and conversions are
 * given: a session that opens several pages counts once per page, so page sessions do not sum.
 */
export async function getBehavior(t: Tenant, domain: string, path?: string) {
  const w = await dataWindow(t);
  const cur = (col: string) =>
    sql.raw(`sum(case when g.date >= '${w.cur.from}' then g.${col} end)`);
  const prev = (col: string) =>
    sql.raw(`sum(case when g.date < '${w.cur.from}' then g.${col} end)`);
  const [r] = await rows<Row>(
    t,
    sql`select count(*) n, ${cur('sessions')} sessions, ${cur('engaged_sessions')} engaged,
        ${cur('views')} views, ${cur('conversions')} conversions,
        ${prev('views')} prev_views, ${prev('conversions')} prev_conversions
      from analytics_daily g join sites on sites.id = g.site_id
      where ${owned(t, domain)} and g.date between ${w.prev.from} and ${w.cur.to}
        and ${path === undefined ? sql`1` : sql`g.path = ${path}`}
        and ${analyticsSource(w.cur.from)}`,
  );
  if (!r?.n) return null;
  const totals = {
    period: w.cur,
    views: r.views,
    views_delta: delta(r.views, r.prev_views),
    conversions: r.conversions,
    conversions_delta: delta(r.conversions, r.prev_conversions),
  };
  if (path === undefined) return totals;
  return {
    ...totals,
    sessions: r.sessions,
    engagement_rate:
      r.engaged !== null && r.sessions ? Math.round((r.engaged / r.sessions) * 1e4) / 1e4 : null,
  };
}
