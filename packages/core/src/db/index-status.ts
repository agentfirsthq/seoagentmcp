import { schema } from '@seoagentmcp/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { SourceError } from '../collectors/gsc.ts';
import {
  INDEX_LIMITS,
  type Inspection,
  indexDrop,
  inspectionUrl,
  inspectUrl,
  listSitemaps,
  pageUrls,
  pickPages,
  propertyOrigin,
} from '../collectors/gsc-index.ts';
import { addDays, toIsoDate } from '../dates.ts';
import { normalizePath } from '../normalize-path.ts';
import type { GscSource } from './collect.ts';
import { chunks } from './import.ts';
import { moneyPages } from './page-watch.ts';
import { rows } from './report.ts';
import { owned, ownedSites, type Tenant } from './tenant.ts';

const ISSUE_DAYS = 14;
export const INDEX_CLICK_DAYS = 56;

/**
 * Inspects today's share of important pages and stores Google's sitemaps. A page that left the
 * index or got a foreign canonical since its last check raises an `index` alert.
 */
export async function collectIndex(
  t: Tenant,
  source: GscSource,
  token: string,
  fetcher: typeof fetch = fetch,
) {
  const today = toIsoDate(new Date());
  const origin = propertyOrigin(source.property);
  const [urls, money, changed, checked] = await Promise.all([
    pageUrls(token, source.property, addDays(today, -28), today, fetcher),
    moneyPages(t, source.siteId),
    rows<{ path: string }>(
      t,
      sql`select distinct j.value path from changes c, json_each(c.paths) j
        where c.site_id = ${source.siteId} and c.pending = 0
          and c.date >= ${addDays(today, -INDEX_LIMITS.changeDays)}`,
    ),
    rows<{ path: string; date: string }>(
      t,
      sql`select path, max(date) date from index_status where site_id = ${source.siteId}
        group by path`,
    ),
  ]);
  const lastChecked = new Map(checked.map((r) => [r.path, r.date]));
  const asPage = (path: string) => ({
    path: normalizePath(path),
    url: inspectionUrl(urls, origin, path),
  });
  const top = [...urls.keys()].slice(0, INDEX_LIMITS.top).map(asPage);
  const picked = pickPages(
    [changed.map((c) => asPage(c.path)), money.map(asPage), top],
    lastChecked,
    today,
  );

  const inspected: (Inspection & { path: string })[] = [];
  for (const p of picked) {
    try {
      inspected.push({
        path: p.path,
        ...(await inspectUrl(token, source.property, p.url, fetcher)),
      });
    } catch (err) {
      // A URL outside the property answers 400 or 403 for that URL alone; the rest still run.
      if (!(err instanceof SourceError && (err.status === 400 || err.status === 403))) throw err;
    }
  }
  const sitemaps = await listSitemaps(token, source.property, fetcher);

  const prev = inspected.length
    ? await t.db
        .select()
        .from(schema.indexStatus)
        .where(
          and(
            eq(schema.indexStatus.siteId, source.siteId),
            inArray(
              schema.indexStatus.path,
              inspected.map((i) => i.path),
            ),
            sql`${schema.indexStatus.date} = (select max(x.date) from index_status x
              where x.site_id = ${schema.indexStatus.siteId} and x.path = ${schema.indexStatus.path}
                and x.date < ${today})`,
          ),
        )
    : [];
  const prevByPath = new Map(prev.map((r) => [r.path, r]));
  const drops = inspected.flatMap((i) => {
    const why = indexDrop(prevByPath.get(i.path) ?? null, i);
    return why ? [{ path: i.path, why }] : [];
  });

  const { indexStatus, gscSitemaps, alerts } = schema;
  const at = new Date().toISOString();
  const batch: BatchItem<'sqlite'>[] = [
    t.db
      .delete(gscSitemaps)
      .where(and(eq(gscSitemaps.siteId, source.siteId), eq(gscSitemaps.date, today))),
  ];
  for (const part of chunks(
    indexStatus,
    inspected.map((i) => ({ siteId: source.siteId, date: today, ...i })),
  ))
    batch.push(t.db.insert(indexStatus).values(part).onConflictDoNothing());
  for (const part of chunks(
    gscSitemaps,
    sitemaps.map((s) => ({ siteId: source.siteId, date: today, ...s })),
  ))
    batch.push(t.db.insert(gscSitemaps).values(part));
  for (const d of drops)
    batch.push(
      t.db
        .insert(alerts)
        .values({
          siteId: source.siteId,
          key: `index:${d.path}:${today}`,
          kind: 'index',
          detail: `${source.domain}${d.path} ${d.why}`,
          sentAt: at,
        })
        .onConflictDoNothing(),
    );
  const [first, ...rest] = batch;
  if (first) await t.db.batch([first, ...rest]);
  return { inspected: inspected.length, sitemaps: sitemaps.length, alerts: drops.length };
}

export type IndexProblem = {
  domain: string;
  path: string;
  date: string;
  verdict: string | null;
  coverage_state: string | null;
  google_canonical: string | null;
  user_canonical: string | null;
  clicks: number;
  money: boolean;
};

/**
 * Important pages that are out of the index or canonicalized elsewhere on their latest inspection
 * (within two weeks): pages with clicks in the last eight weeks and money pages.
 */
export async function getIndexProblems(t: Tenant, domain?: string): Promise<IndexProblem[]> {
  const today = toIsoDate(new Date());
  const [list, money] = await Promise.all([
    rows<Omit<IndexProblem, 'money'>>(
      t,
      sql`with last as (
          select site_id, path, max(date) date from index_status
          where site_id in ${ownedSites(t, domain)} group by 1, 2)
        select sites.domain, i.path, i.date, i.verdict, i.coverage_state, i.google_canonical,
          i.user_canonical,
          (select coalesce(sum(g.clicks), 0) from gsc_page_daily g where g.site_id = i.site_id
            and g.path = i.path and g.date >= ${addDays(today, -INDEX_CLICK_DAYS)}) clicks
        from index_status i join last using (site_id, path, date)
          join sites on sites.id = i.site_id
        where i.date >= ${addDays(today, -ISSUE_DAYS)}
          and (coalesce(i.verdict, '') <> 'PASS' or (i.google_canonical is not null
            and i.user_canonical is not null
            and lower(rtrim(i.google_canonical, '/')) <> lower(rtrim(i.user_canonical, '/'))))`,
    ),
    rows<{ domain: string; value: string }>(
      t,
      sql`select sites.domain, c.value from site_context c join sites on sites.id = c.site_id
        where ${owned(t, domain)} and c.key = 'money_pages'`,
    ),
  ]);
  const isMoney = new Set(
    money.flatMap((m) => m.value.split('\n').map((p) => `${m.domain}${normalizePath(p)}`)),
  );
  return list
    .map((p) => ({ ...p, money: isMoney.has(`${p.domain}${p.path}`) }))
    .filter((p) => p.clicks > 0 || p.money);
}

export async function getIndexPage(t: Tenant, domain: string, path: string) {
  const [r] = await rows<Record<string, string | null> & { date: string }>(
    t,
    sql`select i.date, i.verdict, i.coverage_state, i.indexing_state, i.robots_txt_state,
        i.page_fetch_state, i.last_crawl_time, i.google_canonical, i.user_canonical,
        i.rich_verdict, i.rich_types, i.rich_issues
      from index_status i join sites on sites.id = i.site_id
      where ${owned(t, domain)} and i.path = ${normalizePath(path)}
      order by i.date desc limit 1`,
  );
  return r ?? null;
}
