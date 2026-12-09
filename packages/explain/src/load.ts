import { addDays, parseCompetitors, topicalMatch } from '@seoagentmcp/core';
import { analyticsSource, owned, rows, type Tenant } from '@seoagentmcp/core/queries';
import { type SQL, sql } from 'drizzle-orm';
import type {
  AiData,
  ChangeRow,
  Count,
  Data,
  DayRow,
  IndexRow,
  Pair,
  QueryPair,
  RivalData,
  RivalRise,
  Side,
  Signal,
  UpdateRow,
} from './types.ts';

const TOP_QUERIES = 50;
const CHANGE_LOOKBACK = 21;
const YEAR = 364;
const TOPICAL = 0.6;

type Sums = { bc: number; bi: number; bp: number; ac: number; ai: number; ap: number };
const sums = (s: Signal) => sql`
  sum(case when g.date <= ${s.before.to} then g.clicks else 0 end) bc,
  sum(case when g.date <= ${s.before.to} then g.impressions else 0 end) bi,
  sum(case when g.date <= ${s.before.to} then g.position * g.impressions else 0 end) bp,
  sum(case when g.date >= ${s.after.from} then g.clicks else 0 end) ac,
  sum(case when g.date >= ${s.after.from} then g.impressions else 0 end) ai,
  sum(case when g.date >= ${s.after.from} then g.position * g.impressions else 0 end) ap`;
const scope = (t: Tenant, s: Signal) =>
  sql`${owned(t, s.site)} and (g.date between ${s.before.from} and ${s.before.to}
    or g.date between ${s.after.from} and ${s.after.to})`;
const side = (clicks: number, impressions: number, posw: number): Side => ({
  clicks: clicks ?? 0,
  impressions: impressions ?? 0,
  posw: posw ?? 0,
});
const pair = (r?: Sums): Pair => ({
  before: side(r?.bc ?? 0, r?.bi ?? 0, r?.bp ?? 0),
  after: side(r?.ac ?? 0, r?.ai ?? 0, r?.ap ?? 0),
});

async function totals(t: Tenant, s: Signal): Promise<Pair> {
  const [r] = await rows<Sums>(
    t,
    s.path
      ? sql`select ${sums(s)} from gsc_page_daily g join sites on sites.id = g.site_id
          where ${scope(t, s)} and g.path = ${s.path}`
      : sql`select ${sums(s)} from gsc_site_daily g join sites on sites.id = g.site_id
          where ${scope(t, s)}`,
  );
  return pair(r);
}

const latestIndex = (t: Tenant, s: Signal, path: string, until: string) =>
  rows<IndexRow>(
    t,
    sql`select i.date, i.verdict, i.coverage_state coverage, i.page_fetch_state fetch,
        i.robots_txt_state robots, i.google_canonical, i.user_canonical
      from index_status i join sites on sites.id = i.site_id
      where ${owned(t, s.site)} and i.path = ${path} and i.date <= ${until}
      order by i.date desc limit 1`,
  ).then((r) => r[0] ?? null);

/** Sums of `value` over the rows `keep` selects; null when the table has no rows for the site before. */
async function counts(t: Tenant, s: Signal, table: string, value: string, k: SQL) {
  const g = sql.raw(table);
  const v = sql.raw(value);
  const path = s.path ? sql`and g.path = ${s.path}` : sql``;
  const [r] = await rows<{ days: number; b: number | null; a: number | null }>(
    t,
    sql`select count(distinct case when g.date <= ${s.before.to} then g.date end) days,
        sum(case when g.date <= ${s.before.to} and ${k} ${path} then ${v} else 0 end) b,
        sum(case when g.date >= ${s.after.from} and ${k} ${path} then ${v} else 0 end) a
      from ${g} g join sites on sites.id = g.site_id where ${scope(t, s)}`,
  );
  return r?.days ? ({ before: r.b ?? 0, after: r.a ?? 0 } satisfies Count) : null;
}

const aiData = async (t: Tenant, s: Signal): Promise<AiData> => {
  const [referrals, userFetches] = await Promise.all([
    counts(
      t,
      s,
      'referrer_daily',
      'g.sessions',
      sql`g.ai_assistant is not null and ${analyticsSource(s.before.from)}`,
    ),
    counts(t, s, 'ai_crawler_daily', 'g.requests', sql`g.category = 'user'`),
  ]);
  return { referrals, userFetches };
};

const RISE = 2;

/** Rivals that moved up on queries we lost clicks on: from rank snapshots, else from topical matches. */
export async function rivalData(
  t: Tenant,
  s: Signal,
  queries: QueryPair[],
): Promise<RivalData | undefined> {
  const [site] = await rows<{ domain: string; competitors: string | null }>(
    t,
    sql`select domain, (select value from site_context c where c.site_id = sites.id
      and c.key = 'competitors') competitors from sites where ${owned(t, s.site)}`,
  );
  if (!site || !parseCompetitors(site.competitors, site.domain).length) return undefined;
  const lost = queries.filter((q) => (q.before?.clicks ?? 0) > (q.after?.clicks ?? 0));
  const [ranks, edits] = await Promise.all([
    rows<{ query: string; domain: string; url: string; b: number | null; a: number | null }>(
      t,
      sql`select r.query, r.domain,
          coalesce((select x.url from rival_ranks x where x.site_id = r.site_id
            and x.query = r.query and x.domain = r.domain
            and x.date >= ${s.after.from} and x.date <= ${s.after.to}
            order by x.position, x.date desc limit 1), max(r.url)) url,
          min(case when r.date <= ${s.before.to} then r.position end) b,
          min(case when r.date >= ${s.after.from} then r.position end) a
        from rival_ranks r join sites on sites.id = r.site_id
        where ${owned(t, s.site)} and r.date between ${s.before.from} and ${s.after.to}
        group by r.query, r.domain`,
    ),
    rows<{
      domain: string;
      url: string;
      date: string;
      field: string;
      title: string | null;
      h1: string | null;
    }>(
      t,
      sql`select c.domain, c.url, c.date, c.field, p.title, p.h1
        from rival_changes c join sites on sites.id = c.site_id
          left join rival_pages p on p.site_id = c.site_id and p.domain = c.domain and p.url = c.url
        where ${owned(t, s.site)} and c.date between ${addDays(s.after.from, -CHANGE_LOOKBACK)} and ${s.after.to}`,
    ),
  ]);
  const changesOf = (url: string) =>
    edits.filter((e) => e.url === url).map((e) => ({ date: e.date, field: e.field }));
  const ranked = new Set(ranks.map((r) => r.query));
  const rises: RivalRise[] = ranks
    .filter((r) => r.a !== null && r.b !== null && r.a <= r.b - RISE)
    .map((r) => ({
      query: r.query,
      domain: r.domain,
      url: r.url,
      before: r.b,
      after: r.a,
      changes: changesOf(r.url),
    }));
  for (const q of lost) {
    if (ranked.has(q.query)) continue;
    const seen = new Set<string>();
    const byRival = new Map<string, RivalRise>();
    for (const e of edits) {
      const page = `${e.domain} ${e.url}`;
      if (
        seen.has(page) ||
        topicalMatch(q.query, { url: e.url, title: e.title, h1: e.h1 }) < TOPICAL
      )
        continue;
      seen.add(page);
      const rise = byRival.get(e.domain) ?? {
        query: q.query,
        domain: e.domain,
        url: e.url,
        before: null,
        after: null,
        changes: [],
      };
      rise.changes.push(...changesOf(e.url));
      byRival.set(e.domain, rise);
    }
    rises.push(...byRival.values());
  }
  return { rises };
}

const shift = (s: Signal, days: number): Signal => ({
  ...s,
  before: { from: addDays(s.before.from, days), to: addDays(s.before.to, days) },
  after: { from: addDays(s.after.from, days), to: addDays(s.after.to, days) },
});

/** Everything the rules read for one signal, in one round of queries. */
export async function loadContext(t: Tenant, s: Signal): Promise<Data> {
  const pathFilter: SQL = s.path ? sql`and g.path = ${s.path}` : sql``;
  const lookback = addDays(s.after.from, -CHANGE_LOOKBACK);
  const [target, days, pages, queries, changes, updates, before, after, yearAgo, ai] =
    await Promise.all([
      totals(t, s),
      rows<DayRow>(
        t,
        sql`select g.date, sum(g.clicks) clicks, sum(g.impressions) impressions
        from ${s.path ? sql`gsc_page_daily` : sql`gsc_site_daily`} g join sites on sites.id = g.site_id
        where ${owned(t, s.site)} ${pathFilter} and g.date between ${s.before.from} and ${s.after.to}
        group by g.date order by g.date`,
      ),
      rows<Sums & { path: string }>(
        t,
        sql`select g.path, ${sums(s)} from gsc_page_daily g join sites on sites.id = g.site_id
        where ${scope(t, s)} group by g.path`,
      ),
      rows<Sums & { query: string }>(
        t,
        sql`select g.query, ${sums(s)} from gsc_daily g join sites on sites.id = g.site_id
        where ${scope(t, s)} ${pathFilter} group by g.query order by bi desc limit ${TOP_QUERIES}`,
      ),
      rows<Omit<ChangeRow, 'paths'> & { paths: string }>(
        t,
        sql`select c.id, c.date, c.title, c.kind, c.paths,
          (select v.outcome from verdicts v where v.change_id = c.id and v.outcome <> 'measuring'
            and v.metric <> 'ai_share'
            order by v.window_days desc limit 1) outcome
        from changes c join sites on sites.id = c.site_id
        where ${owned(t, s.site)} and c.pending = 0 and c.date between ${lookback} and ${s.after.to}`,
      ),
      rows<UpdateRow>(
        t,
        sql`select id, title, start_date start, end_date end from search_updates
        where service = 'Ranking' and start_date <= ${s.after.to}
          and coalesce(end_date, start_date) >= ${lookback}`,
      ),
      s.path ? latestIndex(t, s, s.path, addDays(s.after.from, -1)) : null,
      s.path ? latestIndex(t, s, s.path, s.after.to) : null,
      totals(t, shift(s, -YEAR)),
      aiData(t, s),
    ]);
  const pagePairs = pages.map((p) => ({ path: p.path, ...pair(p) }));
  const queryPairs = queries.map((q) => {
    const p = pair(q);
    return {
      query: q.query,
      before: p.before.impressions ? p.before : null,
      after: p.after.impressions ? p.after : null,
    };
  });
  const rivals = await rivalData(t, s, queryPairs);
  return {
    signal: s,
    target,
    days,
    pages: pagePairs,
    queries: queryPairs,
    changes: changes.map((c) => ({ ...c, paths: JSON.parse(c.paths) as string[] })),
    updates,
    index: { before, after },
    yearAgo: yearAgo.before.impressions ? yearAgo : null,
    ai,
    ...(rivals ? { rivals } : {}),
  };
}
