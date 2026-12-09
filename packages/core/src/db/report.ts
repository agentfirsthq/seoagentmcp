import type {
  Metric,
  MetricSeries,
  Opportunity,
  PageRow,
  Period,
  QueryRow,
  Range,
  Summary,
  Totals,
} from '@seoagentmcp/contracts';
import { type SQL, sql } from 'drizzle-orm';
import { lastDataDay } from '../data-day.ts';
import { addDays, daysBetween, eachDay, toIsoDate } from '../dates.ts';
import { type MetricSpike, SPIKE_LIMITS, spikeAgainst } from '../spike.ts';
import { owned, ownedSites, type Tenant } from './tenant.ts';

// Reports on the site grain (gsc_site_daily): the site total is what
// Search Console shows, while summing pages double-counts results that list several pages.
const PARTIAL_DAYS = 2;
const SERIES_DAYS = 90;
const TOP_ROWS = 40;

export type DataWindow = { cur: Period; prev: Period; partialFrom: string };

export const rows = <T>(t: Tenant, query: SQL) => t.db.all(query) as Promise<T[]>;

const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
const ratio = (a: number, b: number) => (b > 0 ? round(a / b) : 0);
const delta = (cur: number, prev: number) => (prev > 0 ? round(cur / prev - 1) : null);
const pos = (w: number | null, d = 1) => (w ? round(w, d) : null);
const between = (p: Period) => sql`between ${p.from} and ${p.to}`;
const WPOS = sql`sum(position * impressions) / nullif(sum(impressions), 0)`;

export async function dataWindow(t: Tenant, range: Range = { days: 28 }): Promise<DataWindow> {
  const perDay = await rows<{ date: string; sites: number }>(
    t,
    sql`select date, count(distinct site_id) sites from gsc_site_daily
      where site_id in ${ownedSites(t)} and final = 1 group by 1`,
  );
  const to = perDay.length ? lastDataDay(perDay) : addDays(toIsoDate(new Date()), -1);
  const cur = 'days' in range ? { from: addDays(to, -(range.days - 1)), to } : range;
  const length = daysBetween(cur.from, cur.to) + 1;
  return {
    cur,
    prev: { from: addDays(cur.from, -length), to: addDays(cur.from, -1) },
    partialFrom: addDays(to, -(PARTIAL_DAYS - 1)),
  };
}

type Tot = { domain: string; clicks: number; impressions: number; wpos: number | null };

const totalsBySite = (t: Tenant, p: Period, domain?: string) =>
  rows<Tot>(
    t,
    sql`select sites.domain, sum(g.clicks) clicks, sum(g.impressions) impressions,
        sum(g.position * g.impressions) / nullif(sum(g.impressions), 0) wpos
      from gsc_site_daily g join sites on sites.id = g.site_id
      where ${owned(t, domain)} and g.date ${between(p)} group by sites.domain`,
  );

const toTotals = (r?: Tot): Totals => ({
  clicks: r?.clicks ?? 0,
  impressions: r?.impressions ?? 0,
  ctr: ratio(r?.clicks ?? 0, r?.impressions ?? 0),
  position: pos(r?.wpos ?? null, 2),
});

export async function comparePeriods(t: Tenant, domain: string, cur: Period, prev: Period) {
  const [[c], [p]] = await Promise.all([
    totalsBySite(t, cur, domain),
    totalsBySite(t, prev, domain),
  ]);
  return { current: toTotals(c), previous: toTotals(p) };
}

export async function listSummaries(t: Tenant, domain?: string, range?: Range): Promise<Summary[]> {
  const w = await dataWindow(t, range);
  const [sites, curT, prevT] = await Promise.all([
    rows<{ domain: string; data_to: string | null }>(
      t,
      sql`select sites.domain, (select max(date) from gsc_site_daily g
          where g.site_id = sites.id and g.date <= ${w.cur.to}) data_to
        from sites where ${owned(t, domain)} order by sites.is_default desc, sites.domain`,
    ),
    totalsBySite(t, w.cur, domain),
    totalsBySite(t, w.prev, domain),
  ]);
  return sites.map((s) => {
    const c = curT.find((x) => x.domain === s.domain);
    const fresh = !s.data_to || daysBetween(s.data_to, w.cur.to) === 0;
    const hasData = Boolean(c?.impressions);
    return {
      site: s.domain,
      period: w.cur,
      compare: w.prev,
      current: toTotals(c),
      previous: toTotals(prevT.find((x) => x.domain === s.domain)),
      data_status: !hasData ? 'no_data' : fresh ? 'ok' : 'stale',
      partial_days: hasData && fresh ? PARTIAL_DAYS : 0,
    };
  });
}

/**
 * Clicks missing from query rows (anonymized queries, or past the API row cap), as a share of page clicks:
 * both sides are summed on the page grain, where the site grain counts a result once.
 */
export async function hiddenQueryClicks(t: Tenant, domain: string, p: Period) {
  const [r] = await rows<{ pages: number | null; queries: number | null }>(
    t,
    sql`select
      (select sum(clicks) from gsc_page_daily
        where site_id in ${ownedSites(t, domain)} and date ${between(p)}) pages,
      (select sum(clicks) from gsc_daily
        where site_id in ${ownedSites(t, domain)} and date ${between(p)}) queries`,
  );
  if (r?.queries == null) return { clicks: 0, share: 0 };
  const pages = r.pages ?? 0;
  const clicks = Math.max(0, pages - r.queries);
  return { clicks, share: ratio(clicks, pages) };
}

/** The clicks or impressions change between two windows when two days or two pages carry most of it. */
export async function periodSpike(
  t: Tenant,
  domain: string,
  cur: Period,
  prev: Period,
): Promise<MetricSpike | null> {
  const both = sql`site_id in ${ownedSites(t, domain)}
    and (date ${between(cur)} or date ${between(prev)})`;
  const [days, pages] = await Promise.all([
    rows<{ date: string; clicks: number; impressions: number }>(
      t,
      sql`select date, clicks, impressions from gsc_site_daily where ${both} order by date`,
    ),
    rows<{ path: string; clicks: number; impressions: number }>(
      t,
      sql`select path,
          sum(case when date >= ${cur.from} then clicks else -clicks end) clicks,
          sum(case when date >= ${cur.from} then impressions else -impressions end) impressions
        from gsc_page_daily where ${both} group by path`,
    ),
  ]);
  const after = days.filter((d) => d.date >= cur.from);
  const before = days.filter((d) => d.date < cur.from);
  for (const metric of ['clicks', 'impressions'] as const) {
    const a = after.reduce((n, d) => n + d[metric], 0);
    const b = before.reduce((n, d) => n + d[metric], 0);
    if (!b || !after.length || Math.abs(a / b - 1) < SPIKE_LIMITS.minMove) continue;
    const spike = spikeAgainst(
      metric,
      after.map((d) => ({ date: d.date, value: d[metric] })),
      before.map((d) => ({ date: d.date, value: d[metric] })),
      pages.map((p) => ({ id: p.path, delta: p[metric] })),
    );
    if (spike) return spike;
  }
  return null;
}

export const getSummary = async (t: Tenant, domain: string) =>
  (await listSummaries(t, domain))[0] ?? null;

export async function getSeries(
  t: Tenant,
  domain: string,
  metric: Metric,
  range: Range = { days: SERIES_DAYS },
): Promise<MetricSeries | null> {
  const w = await dataWindow(t, range);
  const period = w.cur;
  const [site] = await rows<{ id: string }>(t, sql`select id from sites where ${owned(t, domain)}`);
  if (!site) return null;
  const daily = await rows<{ date: string; clicks: number; impressions: number; wpos: number }>(
    t,
    sql`select date, clicks, impressions, position wpos from gsc_site_daily
      where site_id = ${site.id} and date ${between(period)}`,
  );
  const byDate = new Map(daily.map((d) => [d.date, d]));
  return {
    site: domain,
    metric,
    period,
    points: eachDay(period.from, period.to).flatMap((date) => {
      const r = byDate.get(date);
      const value = {
        clicks: r?.clicks ?? 0,
        impressions: r?.impressions ?? 0,
        ctr: ratio(r?.clicks ?? 0, r?.impressions ?? 0),
        position: pos(r?.wpos ?? null, 2),
      }[metric];
      return value === null ? [] : [{ date, value }];
    }),
    partial_from: w.partialFrom,
  };
}

type Agg = {
  domain: string;
  key: string;
  clicks: number;
  impressions: number;
  wpos: number | null;
  p_clicks: number;
  p_wpos: number | null;
  n: number;
  top_path: string | null;
};

// Pages come from the page grain, queries from the query grain; `n` counts the other dimension.
async function aggregate(
  t: Tenant,
  col: 'path' | 'query',
  domain?: string,
  key?: string,
  range?: Range,
) {
  const w = await dataWindow(t, range);
  const table = sql.raw(col === 'path' ? 'gsc_page_daily' : 'gsc_daily');
  const other = sql.raw(col === 'path' ? 'query' : 'path');
  const k = sql.raw(col);
  const scope = (p: Period) =>
    sql`site_id in ${ownedSites(t, domain)} and date ${between(p)}
      ${key === undefined ? sql`` : sql`and ${k} = ${key}`}`;
  const topPath =
    col === 'query'
      ? sql`(select g.path from gsc_daily g where g.site_id = r.site_id and g.query = r.key
          and g.date ${between(w.cur)}
          group by g.path order by sum(g.impressions) desc, sum(g.clicks) desc, g.path limit 1)`
      : sql`null`;
  return rows<Agg>(
    t,
    sql`with c as (
        select site_id, ${k} as key, sum(clicks) clicks, sum(impressions) impressions,
          ${WPOS} wpos
        from ${table} where ${scope(w.cur)} group by 1, 2),
      n as (
        select site_id, ${k} as key, count(distinct ${other}) n
        from gsc_daily where ${scope(w.cur)} group by 1, 2),
      p as (
        select site_id, ${k} as key, sum(clicks) p_clicks, ${WPOS} p_wpos
        from ${table} where ${scope(w.prev)} group by 1, 2),
      r as (
        select c.*, coalesce(n.n, 0) n, coalesce(p.p_clicks, 0) p_clicks, p.p_wpos,
          row_number() over (partition by c.site_id
            order by c.clicks desc, c.impressions desc, c.key) rn
        from c left join p using (site_id, key) left join n using (site_id, key))
      select sites.domain, r.key, r.clicks, r.impressions, r.wpos, r.p_clicks, r.p_wpos, r.n,
        ${topPath} top_path
      from r join sites on sites.id = r.site_id
      where r.rn <= ${key === undefined ? TOP_ROWS : 1}
      order by sites.is_default desc, sites.domain, r.rn`,
  );
}

const toPage = (r: Agg): PageRow => ({
  site: r.domain,
  path: r.key,
  clicks: r.clicks,
  impressions: r.impressions,
  ctr: ratio(r.clicks, r.impressions),
  position: pos(r.wpos),
  clicks_delta: delta(r.clicks, r.p_clicks),
  queries: r.n,
});

export const getPages = async (t: Tenant, domain?: string, range?: Range) =>
  (await aggregate(t, 'path', domain, undefined, range)).map(toPage);

export const getPage = async (t: Tenant, domain: string, path: string) => {
  const [r] = await aggregate(t, 'path', domain, path);
  return r ? toPage(r) : null;
};

export const getQueries = async (t: Tenant, domain?: string, range?: Range): Promise<QueryRow[]> =>
  (await aggregate(t, 'query', domain, undefined, range)).map((r) => ({
    site: r.domain,
    query: r.key,
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: ratio(r.clicks, r.impressions),
    position: pos(r.wpos),
    position_delta: r.wpos && r.p_wpos ? round(r.wpos - r.p_wpos, 1) : null,
    clicks_delta: delta(r.clicks, r.p_clicks),
    top_path: r.top_path,
  }));

export async function listOpportunities(t: Tenant, domain?: string): Promise<Opportunity[]> {
  const w = await dataWindow(t);
  const opp = await rows<{
    domain: string;
    query: string;
    path: string;
    wpos: number;
    impressions: number;
    clicks: number;
  }>(
    t,
    sql`select sites.domain, q.* from (
        select site_id, query, max(top) path,
          sum(posw) / sum(impr) wpos, sum(impr) impressions, sum(clicks) clicks,
          row_number() over (partition by site_id order by sum(impr) desc, query) rn
        from (
          select site_id, query, path, sum(clicks) clicks, sum(impressions) impr,
            sum(position * impressions) posw,
            first_value(path) over (partition by site_id, query
              order by sum(impressions) desc, sum(clicks) desc, path) top
          from gsc_daily where site_id in ${ownedSites(t, domain)} and date ${between(w.cur)}
          group by site_id, query, path having sum(impressions) > 0) qp
        group by site_id, query
        having sum(impr) >= 30 and sum(posw) / sum(impr) between 4 and 20) q
      join sites on sites.id = q.site_id
      where q.rn <= 8 order by sites.is_default desc, sites.domain, q.rn`,
  );
  return opp.map((o) => ({
    site: o.domain,
    query: o.query,
    path: o.path,
    position: round(o.wpos, 1),
    impressions: o.impressions,
    clicks: o.clicks,
    potential_clicks: Math.max(0, Math.round(o.impressions * 0.11 - o.clicks)),
  }));
}

export type DailyRow = {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
};
export type CutRow = {
  date?: string;
  path?: string;
  query?: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
};
export type Cut = {
  domain: string;
  period: Period;
  /** Case-insensitive substring of the path or the query. */
  contains?: string | undefined;
  limit: number;
};

export async function getSiteDaily(t: Tenant, domain: string, period: Period): Promise<DailyRow[]> {
  const list = await rows<{
    date: string;
    clicks: number;
    impressions: number;
    wpos: number | null;
  }>(
    t,
    sql`select date, sum(clicks) clicks, sum(impressions) impressions, ${WPOS} wpos
      from gsc_site_daily where site_id in ${ownedSites(t, domain)} and date ${between(period)}
      group by date order by date`,
  );
  return list.map((r) => ({
    date: r.date,
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: ratio(r.clicks, r.impressions),
    position: pos(r.wpos, 2),
  }));
}

type Grain = { table: 'gsc_page_daily' | 'gsc_daily'; key: 'path' | 'query'; byDate: boolean };

async function readCut(t: Tenant, g: Grain, c: Cut): Promise<CutRow[]> {
  const key = sql.raw(g.key);
  const keys = g.byDate ? sql`date, ${key}` : key;
  const needle = c.contains ? sql`and instr(lower(${key}), lower(${c.contains})) > 0` : sql``;
  const order = g.byDate ? sql`date, ${key}` : sql`clicks desc, impressions desc, ${key}`;
  const list = await rows<Omit<CutRow, 'ctr' | 'position'> & { wpos: number | null }>(
    t,
    sql`select ${keys}, sum(clicks) clicks, sum(impressions) impressions, ${WPOS} wpos
      from ${sql.raw(g.table)}
      where site_id in ${ownedSites(t, c.domain)} and date ${between(c.period)} ${needle}
      group by ${keys} order by ${order} limit ${c.limit}`,
  );
  return list.map(({ wpos, ...r }) => ({
    ...r,
    ctr: ratio(r.clicks, r.impressions),
    position: pos(wpos, 2),
  }));
}

export const getPagesIn = (t: Tenant, c: Cut) =>
  readCut(t, { table: 'gsc_page_daily', key: 'path', byDate: false }, c);
export const getPageDaily = (t: Tenant, c: Cut) =>
  readCut(t, { table: 'gsc_page_daily', key: 'path', byDate: true }, c);
export const getQueriesIn = (t: Tenant, c: Cut) =>
  readCut(t, { table: 'gsc_daily', key: 'query', byDate: false }, c);
