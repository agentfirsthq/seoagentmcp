import type {
  BingPage,
  BingSite,
  FormFactorVitals,
  SummaryDetail,
  Vital,
  WebVitals,
} from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { and, between, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { BingCrawlRow, BingStats } from '../collectors/bing.ts';
import {
  type CruxClient,
  FORM_FACTORS,
  type FormFactor,
  type Vital as RawVital,
  vitalRating,
} from '../collectors/crux.ts';
import type { Source } from './collect.ts';
import { chunks } from './import.ts';
import { dataWindow, getSummary, rows } from './report.ts';
import { owned, type Tenant } from './tenant.ts';

export const CRUX_TOP_PAGES = 20;
const BATCH = 90;

const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
const delta = (cur: number, prev: number) => (prev > 0 ? round(cur / prev - 1) : null);

async function runBatches(t: Tenant, statements: BatchItem<'sqlite'>[]) {
  for (let i = 0; i < statements.length; i += BATCH) {
    const [first, ...rest] = statements.slice(i, i + BATCH);
    if (first) await t.db.batch([first, ...rest]);
  }
}

const collectRun = (t: Tenant, source: Pick<Source, 'id' | 'kind'>, days: string[], n: number) =>
  days.map((day) =>
    t.db.insert(schema.collectRuns).values({
      sourceId: source.id,
      kind: source.kind,
      day,
      status: 'ok',
      rows: n,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
    }),
  );

/**
 * Bing returns its whole history on every call and takes no date range, so each table is
 * replaced over the dates in the answer and older rows stay. A table the answer leaves empty is
 * not touched, so an empty reply never wipes data. `days` only record which days were collected.
 */
export async function collectBing(
  t: Tenant,
  source: Pick<Source, 'id' | 'siteId' | 'kind'>,
  got: { stats: BingStats; crawl: BingCrawlRow[] },
  days: string[],
): Promise<{ rows: number }> {
  const { siteId } = source;
  const batch: BatchItem<'sqlite'>[] = [];
  const replace = <R extends { date: string }>(
    table:
      | typeof schema.bingSiteDaily
      | typeof schema.bingPageStats
      | typeof schema.bingQueryStats
      | typeof schema.bingCrawlDaily,
    list: R[],
  ) => {
    const dates = list.map((r) => r.date).sort();
    const [from, to] = [dates[0], dates.at(-1)];
    if (!from || !to) return;
    batch.push(
      t.db.delete(table).where(and(eq(table.siteId, siteId), between(table.date, from, to))),
    );
    const values = list.map((r) => ({ siteId, ...r }));
    for (const part of chunks(table, values)) batch.push(t.db.insert(table).values(part as never));
  };
  replace(schema.bingSiteDaily, got.stats.site);
  replace(schema.bingPageStats, got.stats.pages);
  replace(schema.bingQueryStats, got.stats.queries);
  replace(schema.bingCrawlDaily, got.crawl);
  const n = got.stats.site.length + got.stats.pages.length + got.stats.queries.length;
  batch.push(...collectRun(t, source, days, n + got.crawl.length));
  await runBatches(t, batch);
  return { rows: n + got.crawl.length };
}

export async function cruxTargets(t: Tenant, siteId: string): Promise<string[]> {
  const w = await dataWindow(t);
  const top = await rows<{ path: string }>(
    t,
    sql`select path from gsc_page_daily
      where site_id = ${siteId} and date between ${w.cur.from} and ${w.cur.to}
      group by path order by sum(clicks) desc, path limit ${CRUX_TOP_PAGES}`,
  );
  return top.map((r) => r.path);
}

export async function collectCrux(
  t: Tenant,
  source: Pick<Source, 'id' | 'siteId' | 'kind' | 'domain'>,
  client: CruxClient,
  day: string,
  days: string[],
): Promise<{ rows: number }> {
  const origin = `https://${source.domain}`;
  const paths = await cruxTargets(t, source.siteId);
  const values: (typeof schema.cruxWeekly.$inferInsert)[] = [];
  const targets = [{ path: '', get: (ff: FormFactor) => client.record({ origin }, ff) }].concat(
    paths.map((path) => ({ path, get: (ff: FormFactor) => client.page(origin, path, ff) })),
  );
  for (const target of targets)
    for (const ff of FORM_FACTORS) {
      const r = await target.get(ff);
      if (!r) continue;
      values.push({
        siteId: source.siteId,
        date: day,
        path: target.path,
        formFactor: ff,
        periodTo: r.periodTo,
        ...flat('lcp', r.lcp),
        ...flat('inp', r.inp),
        ...flat('cls', r.cls),
      });
    }
  const c = schema.cruxWeekly;
  const batch: BatchItem<'sqlite'>[] = [
    t.db.delete(c).where(and(eq(c.siteId, source.siteId), eq(c.date, day))),
  ];
  for (const part of chunks(c, values)) batch.push(t.db.insert(c).values(part));
  batch.push(...collectRun(t, source, days, values.length));
  await runBatches(t, batch);
  return { rows: values.length };
}

const flat = <M extends 'lcp' | 'inp' | 'cls'>(m: M, v: RawVital | null) =>
  ({
    [`${m}P75`]: v?.p75 ?? null,
    [`${m}Good`]: v?.good ?? null,
    [`${m}Ni`]: v?.needsImprovement ?? null,
    [`${m}Poor`]: v?.poor ?? null,
  }) as Record<`${M}P75` | `${M}Good` | `${M}Ni` | `${M}Poor`, number | null>;

type CruxRow = Record<string, number | string | null> & { form_factor: string; date: string };

const vital = (r: CruxRow, m: 'lcp' | 'inp' | 'cls'): Vital | null => {
  const p75 = r[`${m}_p75`];
  if (p75 === null || p75 === undefined) return null;
  return {
    p75: Number(p75),
    rating: vitalRating(m, Number(p75)),
    good: Number(r[`${m}_good`]),
    needs_improvement: Number(r[`${m}_ni`]),
    poor: Number(r[`${m}_poor`]),
  };
};

export async function getWebVitals(
  t: Tenant,
  domain: string,
  path: string,
): Promise<WebVitals | null> {
  const found = await rows<CruxRow>(
    t,
    sql`select c.* from crux_weekly c join sites on sites.id = c.site_id
      where ${owned(t, domain)} and c.path = ${path}
        and c.date = (select max(x.date) from crux_weekly x where x.site_id = c.site_id and x.path = ${path})`,
  );
  const first = found[0];
  if (!first) return null;
  const of = (ff: FormFactor): FormFactorVitals | null => {
    const r = found.find((x) => x.form_factor === ff);
    return r ? { lcp: vital(r, 'lcp'), inp: vital(r, 'inp'), cls: vital(r, 'cls') } : null;
  };
  return {
    collected: first.date,
    period_to:
      found.map((r) => r.period_to).find((d): d is string => typeof d === 'string') ?? null,
    phone: of('phone'),
    desktop: of('desktop'),
  };
}

export async function getBingSite(t: Tenant, domain: string): Promise<BingSite | null> {
  const w = await dataWindow(t);
  const [site] = await rows<{
    n: number;
    clicks: number | null;
    impressions: number | null;
    prev_clicks: number | null;
    prev_impressions: number | null;
  }>(
    t,
    sql`select count(*) n,
        sum(case when g.date >= ${w.cur.from} and g.date <= ${w.cur.to} then g.clicks end) clicks,
        sum(case when g.date >= ${w.cur.from} and g.date <= ${w.cur.to} then g.impressions end) impressions,
        sum(case when g.date >= ${w.prev.from} and g.date < ${w.cur.from} then g.clicks end) prev_clicks,
        sum(case when g.date >= ${w.prev.from} and g.date < ${w.cur.from} then g.impressions end) prev_impressions
      from bing_site_daily g join sites on sites.id = g.site_id where ${owned(t, domain)}`,
  );
  if (!site?.n) return null;
  const [crawl] = await rows<{
    crawled: number | null;
    errors: number | null;
    blocked: number | null;
    in_index: number | null;
    days: number;
  }>(
    t,
    sql`select count(*) days, sum(g.crawled_pages) crawled, sum(g.crawl_errors) errors,
        sum(g.blocked_by_robots) blocked,
        (select x.in_index from bing_crawl_daily x where x.site_id = sites.id
          order by x.date desc limit 1) in_index
      from bing_crawl_daily g join sites on sites.id = g.site_id
      where ${owned(t, domain)} and g.date between ${w.cur.from} and ${w.cur.to}`,
  );
  const [clicks, impressions] = [site.clicks ?? 0, site.impressions ?? 0];
  return {
    clicks,
    impressions,
    clicks_delta: delta(clicks, site.prev_clicks ?? 0),
    impressions_delta: delta(impressions, site.prev_impressions ?? 0),
    crawl: crawl?.days
      ? {
          crawled_pages: crawl.crawled ?? 0,
          errors: crawl.errors ?? 0,
          blocked_by_robots: crawl.blocked ?? 0,
          in_index: crawl.in_index,
        }
      : null,
  };
}

// note: Bing's page stats are weekly rows, so a page's window sums the weeks dated inside it;
// split by day if Bing starts returning daily page rows.
export async function getBingPage(
  t: Tenant,
  domain: string,
  path: string,
): Promise<BingPage | null> {
  const w = await dataWindow(t);
  const [r] = await rows<{
    n: number;
    clicks: number | null;
    impressions: number | null;
    prev_clicks: number | null;
    wpos: number | null;
  }>(
    t,
    sql`select count(g.path) n,
        sum(case when g.date >= ${w.cur.from} and g.date <= ${w.cur.to} then g.clicks end) clicks,
        sum(case when g.date >= ${w.cur.from} and g.date <= ${w.cur.to} then g.impressions end) impressions,
        sum(case when g.date >= ${w.prev.from} and g.date < ${w.cur.from} then g.clicks end) prev_clicks,
        sum(case when g.date >= ${w.cur.from} and g.date <= ${w.cur.to} and g.position is not null
          then g.position * g.impressions end)
          / nullif(sum(case when g.date >= ${w.cur.from} and g.date <= ${w.cur.to} and g.position is not null
          then g.impressions end), 0) wpos
      from sites left join bing_page_stats g on g.site_id = sites.id and g.path = ${path}
      where ${owned(t, domain)} group by sites.id`,
  );
  if (!r?.n) return null;
  const clicks = r.clicks ?? 0;
  return {
    clicks,
    impressions: r.impressions ?? 0,
    clicks_delta: delta(clicks, r.prev_clicks ?? 0),
    position: r.wpos ? round(r.wpos, 1) : null,
  };
}

export async function getSummaryDetail(t: Tenant, domain: string): Promise<SummaryDetail | null> {
  const [summary, bing, core_web_vitals] = await Promise.all([
    getSummary(t, domain),
    getBingSite(t, domain),
    getWebVitals(t, domain, ''),
  ]);
  return summary && { ...summary, bing, core_web_vitals };
}

export async function getPageSources(t: Tenant, domain: string, path: string) {
  const [bing, core_web_vitals] = await Promise.all([
    getBingPage(t, domain, path),
    getWebVitals(t, domain, path),
  ]);
  return { bing, core_web_vitals };
}
