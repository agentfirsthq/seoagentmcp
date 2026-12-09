// Competitor pages: weekly sitemap read and fingerprints of the pages that rank for our queries (first time
// also against the Internet Archive); the own sitemap is read daily and a lastmod jump is logged as a deploy.
import type { RivalPage, RivalRead } from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { sql } from 'drizzle-orm';
import { addDays, toIsoDate } from '../dates.ts';
import { readText } from '../http-body.ts';
import { normalizePath } from '../normalize-path.ts';
import { publicFetch } from '../public-url.ts';
import {
  diffFingerprint,
  diffSitemap,
  fingerprintOf,
  parseCompetitors,
  type RivalDiff,
  type RivalFingerprint,
  topicalMatch,
} from '../rivals.ts';
import { CRAWLER_UA, lastmodDay, onDomain, readSitemapSet } from '../sitemap.ts';
import { captureDay, captureHtml, captures } from '../wayback.ts';
import { logChange } from './changes.ts';
import { chunks } from './import.ts';
import { previousSitemap, pushIndexNow } from './indexnow.ts';
import { rows } from './report.ts';
import { ownedSites, type Tenant } from './tenant.ts';

export const RIVALS = {
  everyDays: 7,
  fetchPerRun: 40,
  waybackPerRun: 8,
  pageBytes: 1_500_000,
  newPagesPerRun: 200,
  recentDays: 14,
  rankDays: 30,
  slugMatch: 0.6,
};

type Site = { id: string; domain: string };
type Rival = typeof schema.rivalPages.$inferInsert;

export const SITEMAP_WATCH_DAYS = 1;

const READ_ERROR = 'No readable sitemap.xml';

const rp = schema.rivalPages;
const rc = schema.rivalChanges;
const rs = schema.rivalSitemaps;

async function sitesOf(t: Tenant) {
  return rows<Site>(
    t,
    sql`select id, domain from sites where status = 'active' and id in ${ownedSites(t)}`,
  );
}

export async function rivalDomains(t: Tenant, site: Site): Promise<string[]> {
  const [row] = await rows<{ value: string }>(
    t,
    sql`select value from site_context where site_id = ${site.id} and key = 'competitors'`,
  );
  return parseCompetitors(row?.value, site.domain);
}

async function knownPages(t: Tenant, siteId: string, domain: string) {
  const list = await rows<{ url: string; lastmod: string | null }>(
    t,
    sql`select url, lastmod from rival_pages where site_id = ${siteId} and domain = ${domain}`,
  );
  return new Map(list.map((r) => [r.url, r.lastmod]));
}

async function lastChecked(t: Tenant, siteId: string, domain: string) {
  const [row] = await rows<{ checked_at: string }>(
    t,
    sql`select checked_at from rival_sitemaps where site_id = ${siteId} and domain = ${domain}`,
  );
  return row?.checked_at ?? null;
}

async function saveSitemap(
  t: Tenant,
  site: Site,
  domain: string,
  pages: { loc: string; lastmod: string | null }[],
  today: string,
) {
  for (const part of chunks(
    rp,
    pages.map(
      (p): Rival => ({
        siteId: site.id,
        domain,
        url: p.loc,
        firstSeen: today,
        lastSeen: today,
        lastmod: p.lastmod,
      }),
    ),
  ))
    await t.db
      .insert(rp)
      .values(part)
      .onConflictDoUpdate({
        target: [rp.siteId, rp.domain, rp.url],
        set: { lastSeen: today, lastmod: sql`coalesce(excluded.lastmod, ${rp.lastmod})` },
      });
  await t.db
    .insert(rs)
    .values({ siteId: site.id, domain, checkedAt: today, pages: pages.length, error: null })
    .onConflictDoUpdate({
      target: [rs.siteId, rs.domain],
      set: { checkedAt: today, pages: pages.length, error: null },
    });
}

/** The first successful read is the baseline; a failed or empty one only sets the error text, so it is no check. */
export async function readRivalSitemap(
  t: Tenant,
  site: Site,
  domain: string,
  fetcher: typeof fetch,
  today: string,
) {
  const baseline = (await lastChecked(t, site.id, domain)) === null;
  const set = await readSitemapSet(domain, fetcher);
  if (!set) {
    await t.db
      .insert(rs)
      .values({ siteId: site.id, domain, error: READ_ERROR })
      .onConflictDoUpdate({ target: [rs.siteId, rs.domain], set: { error: READ_ERROR } });
    return { added: 0, moved: 0 };
  }
  const pages = set.pages.map((p) => ({ loc: p.loc, lastmod: lastmodDay(p.lastmod) }));
  const { added, moved } = diffSitemap(await knownPages(t, site.id, domain), pages);
  await saveSitemap(t, site, domain, pages, today);
  const reported = baseline ? [] : added.slice(0, RIVALS.newPagesPerRun);
  if (reported.length)
    for (const part of chunks(
      rc,
      reported.map((p) => ({
        siteId: site.id,
        domain,
        url: p.loc,
        date: today,
        field: 'new_page',
        after: p.loc,
        source: 'sitemap',
      })),
    ))
      await t.db.insert(rc).values(part).onConflictDoNothing();
  return { added: reported.length, moved: moved.length };
}

async function fetchHtml(url: string, fetcher: typeof fetch): Promise<string | null> {
  try {
    const got = await publicFetch(
      url,
      {
        signal: AbortSignal.timeout(10_000),
        headers: { 'user-agent': CRAWLER_UA, accept: 'text/html' },
      },
      fetcher,
    );
    return got ? await readText(got.res, RIVALS.pageBytes) : null;
  } catch {
    return null;
  }
}

type Found = { diff: RivalDiff; date: string; source: 'live' | 'wayback' };

async function archiveChanges(
  url: string,
  live: RivalFingerprint,
  today: string,
  fetcher: typeof fetch,
): Promise<Found[]> {
  const list = (await captures(url, fetcher)).slice(-2);
  const html = await Promise.all(list.map((c) => captureHtml(url, c.timestamp, fetcher)));
  const prints = list.flatMap((c, i) => {
    const h = html[i];
    return h ? [{ day: captureDay(c.timestamp), fp: fingerprintOf(h) }] : [];
  });
  const out: Found[] = [];
  const [older, newer] = prints.length === 2 ? prints : [undefined, prints[0]];
  if (older && newer)
    for (const diff of diffFingerprint(older.fp, newer.fp))
      out.push({ diff, date: newer.day, source: 'wayback' });
  if (newer)
    for (const diff of diffFingerprint(newer.fp, live))
      out.push({ diff, date: today, source: 'wayback' });
  return out;
}

type Candidate = {
  domain: string;
  url: string;
  title: string | null;
  h1: string | null;
  text_hash: string | null;
};

/** Rival pages that rank for our queries, plus recent or touched pages whose slug matches one. */
async function candidates(t: Tenant, site: Site, rivals: string[], today: string) {
  if (!rivals.length) return [];
  const ranked = await rows<Candidate>(
    t,
    sql`select p.domain, p.url, p.title, p.h1, p.text_hash from rival_pages p
      where p.site_id = ${site.id} and p.domain in ${rivals}
        and p.url in (select url from rival_ranks where site_id = ${site.id}
          and date >= ${addDays(today, -RIVALS.rankDays)})`,
  );
  const fresh = await rows<Candidate>(
    t,
    sql`select domain, url, title, h1, text_hash from rival_pages
      where site_id = ${site.id} and domain in ${rivals}
        and (first_seen >= ${addDays(today, -RIVALS.recentDays)}
          or lastmod >= ${addDays(today, -RIVALS.recentDays)})
      order by first_seen desc limit 500`,
  );
  const queries = (
    await rows<{ query: string }>(
      t,
      sql`select query from gsc_daily where site_id = ${site.id} and date >= ${addDays(today, -28)}
        group by query order by sum(clicks) desc limit 200`,
    )
  ).map((r) => r.query);
  const topical = fresh.filter((p) => queries.some((q) => topicalMatch(q, p) >= RIVALS.slugMatch));
  const seen = new Set<string>();
  return [...ranked, ...topical]
    .filter((p) => !seen.has(p.url) && seen.add(p.url))
    .slice(0, RIVALS.fetchPerRun);
}

export async function watchRivalPages(
  t: Tenant,
  site: Site,
  rivals: string[],
  fetcher: typeof fetch,
  today: string,
) {
  let wayback = 0;
  let changes = 0;
  for (const page of await candidates(t, site, rivals, today)) {
    const html = await fetchHtml(page.url, fetcher);
    if (html === null) continue;
    const live = fingerprintOf(html);
    const seenBefore = page.title !== null || page.h1 !== null || page.text_hash !== null;
    let found: Found[];
    if (seenBefore)
      found = diffFingerprint(
        { title: page.title, h1: page.h1, textHash: page.text_hash },
        live,
      ).map((diff) => ({ diff, date: today, source: 'live' }));
    else if (wayback < RIVALS.waybackPerRun) {
      wayback++;
      found = await archiveChanges(page.url, live, today, fetcher);
    } else found = [];
    for (const f of found) {
      changes++;
      await t.db
        .insert(rc)
        .values({
          siteId: site.id,
          domain: page.domain,
          url: page.url,
          date: f.date,
          field: f.diff.field,
          before: f.diff.before,
          after: f.diff.after,
          source: f.source,
        })
        .onConflictDoNothing();
    }
    await t.db
      .update(rp)
      .set({ title: live.title, h1: live.h1, textHash: live.textHash, fetchedAt: today })
      .where(
        sql`${rp.siteId} = ${site.id} and ${rp.domain} = ${page.domain} and ${rp.url} = ${page.url}`,
      );
  }
  return changes;
}

export async function collectRivals(
  t: Tenant,
  fetcher: typeof fetch = fetch,
  today: string = toIsoDate(new Date()),
) {
  const totals = { rivals: 0, added: 0, changes: 0 };
  for (const site of await sitesOf(t)) {
    const rivals = await rivalDomains(t, site);
    for (const domain of rivals) {
      const checked = await lastChecked(t, site.id, domain);
      if (checked !== null && checked > addDays(today, 1 - RIVALS.everyDays)) continue;
      totals.rivals++;
      totals.added += (await readRivalSitemap(t, site, domain, fetcher, today)).added;
    }
    totals.changes += await watchRivalPages(t, site, rivals, fetcher, today);
  }
  return totals;
}

const DEPLOY_PATHS = 20;

export async function watchOwnSitemap(
  t: Tenant,
  site: Site,
  fetcher: typeof fetch = fetch,
  today: string = toIsoDate(new Date()),
) {
  const checked = await lastChecked(t, site.id, site.domain);
  const baseline = checked === null;
  const set = await readSitemapSet(site.domain, fetcher);
  if (!set) return null;
  const pages = set.pages.map((p) => ({ loc: p.loc, lastmod: lastmodDay(p.lastmod) }));
  const { moved } = diffSitemap(await knownPages(t, site.id, site.domain), pages);
  if (checked && checked < today)
    await pushIndexNow(t, site, await previousSitemap(t, site, checked), pages, today, fetcher);
  await saveSitemap(t, site, site.domain, pages, today);
  if (baseline || !moved.length) return null;
  const paths = moved.map((p) => normalizePath(p.loc));
  return logChange(t, {
    domain: site.domain,
    path: null,
    paths: paths.length <= DEPLOY_PATHS ? paths : [],
    kind: paths.length <= DEPLOY_PATHS ? 'other' : 'template',
    summary: `Sitemap lastmod moved on ${paths.length} page${paths.length === 1 ? '' : 's'}`,
    actor: 'sitemap-watch',
    date: today,
    source: 'deploy',
    idempotencyKey: `lastmod:${site.id}:${today}`,
  });
}

export async function watchOwnSitemaps(t: Tenant, fetcher: typeof fetch = fetch) {
  const logged = [];
  for (const site of await sitesOf(t)) {
    const change = await watchOwnSitemap(t, site, fetcher);
    if (change?.created) logged.push(change);
  }
  return logged;
}

type Serp = { position: number; url: string; domain: string };

export async function recordRivalRanks(
  t: Tenant,
  domain: string,
  query: string,
  results: Serp[],
  date: string = toIsoDate(new Date()),
) {
  const [site] = await rows<Site>(
    t,
    sql`select id, domain from sites where domain = ${domain} and id in ${ownedSites(t)}`,
  );
  if (!site) return 0;
  const rivals = await rivalDomains(t, site);
  const best = new Map<string, Serp>();
  for (const r of results) {
    const rival = rivals.find((d) => onDomain(r.url || `https://${r.domain}`, d));
    if (rival && r.position > 0 && (best.get(rival)?.position ?? Infinity) > r.position)
      best.set(rival, r);
  }
  const rr = schema.rivalRanks;
  const list = [...best].map(([rival, r]) => ({
    siteId: site.id,
    date,
    query: query.toLowerCase(),
    domain: rival,
    url: r.url,
    position: r.position,
  }));
  for (const part of chunks(rr, list))
    await t.db
      .insert(rr)
      .values(part)
      .onConflictDoUpdate({
        target: [rr.siteId, rr.date, rr.query, rr.domain],
        set: { url: sql`excluded.url`, position: sql`excluded.position` },
      });
  return list.length;
}

const LIST_DAYS = 90;
const LIST_LIMIT = 200;

export async function listRivalPages(
  t: Tenant,
  domain?: string,
  today: string = toIsoDate(new Date()),
): Promise<RivalPage[]> {
  const since = addDays(today, -LIST_DAYS);
  const list = await rows<{
    site: string;
    rival: string;
    url: string;
    title: string | null;
    first_seen: string;
    lastmod: string | null;
    change: RivalPage['change'];
    changed_at: string | null;
    queries: number;
    top_query: string | null;
    position: number | null;
  }>(
    t,
    sql`select * from (
      select s.domain site, p.domain rival, p.url, p.title, p.first_seen, p.lastmod,
        (select field from rival_changes c where c.site_id = p.site_id and c.url = p.url
          order by date desc, created_at desc limit 1) change,
        (select max(date) from rival_changes c where c.site_id = p.site_id and c.url = p.url) changed_at,
        (select count(distinct query) from rival_ranks r where r.site_id = p.site_id
          and r.url = p.url and r.date >= ${since}) queries,
        (select query from rival_ranks r where r.site_id = p.site_id and r.url = p.url
          and r.date >= ${since} order by position, date desc limit 1) top_query,
        (select min(position) from rival_ranks r where r.site_id = p.site_id and r.url = p.url
          and r.date >= ${since}) position
      from rival_pages p join sites s on s.id = p.site_id
      where p.site_id in ${ownedSites(t, domain)} and p.domain <> s.domain)
      where changed_at >= ${since} or queries > 0
      order by coalesce(changed_at, first_seen) desc, queries desc limit ${LIST_LIMIT}`,
  );
  return list.map((r) => ({
    site: r.site,
    rival: r.rival,
    url: r.url,
    title: r.title,
    first_seen: r.first_seen,
    lastmod: r.lastmod,
    change: r.change,
    changed_at: r.changed_at,
    queries: r.queries,
    top_query: r.top_query,
    position: r.position,
  }));
}

export async function listRivalReads(t: Tenant, domain?: string): Promise<RivalRead[]> {
  return rows<RivalRead>(
    t,
    sql`select s.domain site, r.domain rival, r.checked_at, r.pages, r.error
      from rival_sitemaps r join sites s on s.id = r.site_id
      where r.site_id in ${ownedSites(t, domain)} and r.domain <> s.domain
      order by s.domain, r.domain`,
  );
}
