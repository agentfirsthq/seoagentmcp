import { schema } from '@seoagentmcp/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { CrawlerRow } from '../collectors/cloudflare.ts';
import {
  GOOGLE_AI,
  GOOGLE_AI_FROM,
  type GscQuery,
  gscAiDays,
  gscDayRows,
  gscDaySlices,
  gscHours,
} from '../collectors/gsc.ts';
import type { PathCount as AnalyticsPage, ReferrerRow } from '../collectors/umami.ts';
import { chunks } from './import.ts';
import { ownedSites, type Tenant } from './tenant.ts';

export type Source = {
  id: string;
  siteId: string;
  domain: string;
  siteStatus: string;
  kind: string;
  externalId: string | null;
  status: string;
  lastSuccessAt: string | null;
  lastError: string | null;
  meta: Record<string, unknown>;
};
export type GscSource = Source & { property: string };

export async function listSources(t: Tenant, kinds?: string[], ids?: string[]): Promise<Source[]> {
  const s = schema.sources;
  return t.db
    .select({
      id: s.id,
      siteId: s.siteId,
      domain: schema.sites.domain,
      siteStatus: schema.sites.status,
      kind: s.kind,
      externalId: s.externalId,
      status: s.status,
      lastSuccessAt: s.lastSuccessAt,
      lastError: s.lastError,
      meta: s.meta,
    })
    .from(s)
    .innerJoin(schema.sites, eq(schema.sites.id, s.siteId))
    .where(
      and(
        kinds ? inArray(s.kind, kinds) : undefined,
        sql`${s.siteId} in ${ownedSites(t)}`,
        ids ? inArray(s.id, ids) : undefined,
      ),
    );
}

export async function listGscSources(t: Tenant, ids?: string[]): Promise<GscSource[]> {
  return (await listSources(t, ['gsc'], ids)).flatMap((r) =>
    r.externalId ? [{ ...r, property: r.externalId }] : [],
  );
}

export async function updateSource(
  t: Tenant,
  id: string,
  patch: {
    status?: string;
    lastError?: string | null;
    lastSuccessAt?: string;
    meta?: Record<string, unknown>;
  },
) {
  await t.db.update(schema.sources).set(patch).where(eq(schema.sources.id, id));
}

/** Days this source already collected, so a restarted backfill skips them. */
export async function collectedDays(
  t: Tenant,
  sourceId: string,
  kind = 'gsc',
): Promise<Set<string>> {
  const r = schema.collectRuns;
  const rows = await t.db
    .selectDistinct({ day: r.day })
    .from(r)
    .where(and(eq(r.sourceId, sourceId), eq(r.kind, kind), eq(r.status, 'ok')));
  return new Set(rows.flatMap((x) => (x.day ? [x.day] : [])));
}

type DayTable =
  | typeof schema.gscDaily
  | typeof schema.gscPageDaily
  | typeof schema.gscSiteDaily
  | typeof schema.gscBreakdownDaily
  | typeof schema.gscDeviceDaily
  | typeof schema.gscTypeDaily
  | typeof schema.gscAppearanceDaily;

/**
 * One day of Search Console in one D1 batch. Every table of the day is replaced, so a repeat run,
 * or final data replacing fresh (`dataState: all`, stored with final = false), leaves one copy.
 * Fresh days skip the slices: reports read only final rows.
 */
export async function collectGscDay(
  t: Tenant,
  source: Pick<GscSource, 'id' | 'siteId'>,
  day: string,
  query: GscQuery,
  opts: { fresh?: boolean } = {},
): Promise<{ rows: number }> {
  const startedAt = new Date().toISOString();
  const final = !opts.fresh;
  const [site, pages, pageQueries] = await Promise.all([
    query(['date']),
    query(['page']),
    query(['page', 'query']),
  ]);
  const got = gscDayRows(site, pages, pageQueries);
  const slices = final ? await gscDaySlices(query, site, day) : null;
  const { siteId } = source;
  const s = schema;
  const batch: BatchItem<'sqlite'>[] = [];
  let rows = 0;
  const replace = <T extends object>(table: DayTable, list: T[]) => {
    batch.push(t.db.delete(table).where(and(eq(table.siteId, siteId), eq(table.date, day))));
    const values = list.map((r) => ({ siteId, date: day, ...r }));
    for (const part of chunks(table, values)) batch.push(t.db.insert(table).values(part as never));
    rows += list.length;
  };
  replace(
    s.gscDaily,
    got.queries.map((r) => ({ ...r, final })),
  );
  replace(
    s.gscPageDaily,
    got.pages.map((r) => ({ ...r, final })),
  );
  replace(s.gscSiteDaily, got.site ? [{ ...got.site, final }] : []);
  if (slices) {
    replace(s.gscBreakdownDaily, slices.breakdown);
    replace(s.gscDeviceDaily, slices.devices);
    replace(s.gscTypeDaily, slices.types);
    replace(s.gscAppearanceDaily, slices.appearances);
  }
  await runWithLog(t, batch, {
    sourceId: source.id,
    kind: final ? 'gsc' : 'gsc_fresh',
    day,
    rows,
    startedAt,
  });
  return { rows };
}

/**
 * Daily runs store AI Overviews and AI Mode with the other slices; this fills the days before them in
 * one range query while a site has none stored, so a site without AI impressions asks on every run.
 */
export async function fillGoogleAi(
  t: Tenant,
  source: Pick<GscSource, 'id' | 'siteId'>,
  to: string,
  rangeQuery: (from: string, to: string) => GscQuery,
): Promise<{ rows: number }> {
  const a = schema.gscAppearanceDaily;
  const { siteId } = source;
  const [stored] = await t.db
    .select({ date: a.date })
    .from(a)
    .where(and(eq(a.siteId, siteId), eq(a.appearance, GOOGLE_AI)))
    .limit(1);
  if (stored || to < GOOGLE_AI_FROM) return { rows: 0 };
  const startedAt = new Date().toISOString();
  const days = gscAiDays(
    await rangeQuery(GOOGLE_AI_FROM, to)(['date', 'page'], { scope: 'generativeAi' }),
  );
  const values = days.flatMap((d) => d.pages.map((r) => ({ siteId, date: d.date, ...r })));
  const batch: BatchItem<'sqlite'>[] = chunks(a, values).map((part) => t.db.insert(a).values(part));
  const run = { sourceId: source.id, kind: 'gsc_ai', day: to, rows: values.length, startedAt };
  await runWithLog(t, batch, run);
  return { rows: values.length };
}

async function runWithLog(
  t: Tenant,
  batch: BatchItem<'sqlite'>[],
  run: { sourceId: string; kind: string; day: string; rows: number; startedAt: string },
) {
  const log = t.db
    .insert(schema.collectRuns)
    .values({ ...run, status: 'ok', finishedAt: new Date().toISOString() });
  const [first, ...rest] = [...batch, log];
  if (first) await t.db.batch([first, ...rest]);
}

/** One day of an analytics source: page rows and entry pages per referrer, replaced in one batch. */
export async function collectAnalyticsDay(
  t: Tenant,
  source: Pick<Source, 'id' | 'siteId' | 'kind'>,
  day: string,
  got: { pages: AnalyticsPage[]; refs: ReferrerRow[] },
): Promise<{ rows: number }> {
  const startedAt = new Date().toISOString();
  const { siteId, id: sourceId } = source;
  const batch: BatchItem<'sqlite'>[] = [];
  const replace = (
    table: typeof schema.analyticsDaily | typeof schema.referrerDaily,
    list: object[],
  ) => {
    batch.push(t.db.delete(table).where(and(eq(table.sourceId, sourceId), eq(table.date, day))));
    const values = list.map((r) => ({ siteId, sourceId, date: day, ...r }));
    for (const part of chunks(table, values)) batch.push(t.db.insert(table).values(part as never));
  };
  replace(
    schema.analyticsDaily,
    got.pages.map((p) => ({
      path: p.path,
      users: p.users,
      sessions: p.sessions,
      engagedSessions: p.engagedSessions ?? null,
      views: p.views,
      conversions: p.conversions ?? null,
    })),
  );
  replace(schema.referrerDaily, got.refs);
  const rows = got.pages.length + got.refs.length;
  await runWithLog(t, batch, { sourceId, kind: source.kind, day, rows, startedAt });
  return { rows };
}

/** One day of AI crawler requests from Cloudflare, replaced in one batch. */
export async function collectCrawlerDay(
  t: Tenant,
  source: Pick<Source, 'id' | 'siteId' | 'kind'>,
  day: string,
  got: CrawlerRow[],
): Promise<{ rows: number }> {
  const startedAt = new Date().toISOString();
  const { siteId, id: sourceId } = source;
  const c = schema.aiCrawlerDaily;
  const batch: BatchItem<'sqlite'>[] = [
    t.db.delete(c).where(and(eq(c.sourceId, sourceId), eq(c.date, day))),
  ];
  const values = got.map((r) => ({ siteId, sourceId, date: day, ...r }));
  for (const part of chunks(c, values)) batch.push(t.db.insert(c).values(part));
  await runWithLog(t, batch, { sourceId, kind: source.kind, day, rows: got.length, startedAt });
  return { rows: got.length };
}

/**
 * Links analytics websites to the owner's sites by domain or analytics host, `www.` ignored.
 * The first website wins when several share a site. Returns the matched pairs and the websites no site claims.
 */
export async function connectAnalytics(
  t: Tenant,
  kind: string,
  websites: { externalId: string; domain: string }[],
) {
  const host = (d: string) => d.toLowerCase().replace(/^www\./, '');
  const sites = await t.db
    .select({ id: schema.sites.id, domain: schema.sites.domain })
    .from(schema.sites)
    .where(sql`${schema.sites.id} in ${ownedSites(t)}`);
  const hosts = await t.db
    .select({ siteId: schema.siteHosts.siteId, host: schema.siteHosts.host })
    .from(schema.siteHosts)
    .where(sql`${schema.siteHosts.siteId} in ${ownedSites(t)}`);
  const byHost = new Map<string, { id: string; domain: string }>();
  for (const s of sites) byHost.set(host(s.domain), s);
  for (const h of hosts) {
    const site = sites.find((s) => s.id === h.siteId);
    if (site && !byHost.has(host(h.host))) byHost.set(host(h.host), site);
  }
  const linked: { id: string; domain: string; externalId: string }[] = [];
  const unmatched: string[] = [];
  for (const w of websites) {
    const site = byHost.get(host(w.domain));
    if (!site) {
      unmatched.push(w.domain);
      continue;
    }
    if (linked.some((l) => l.domain === site.domain)) continue;
    const [source] = await t.db
      .insert(schema.sources)
      .values({ siteId: site.id, kind, externalId: w.externalId, status: 'pending' })
      .onConflictDoUpdate({
        target: [schema.sources.siteId, schema.sources.kind],
        set: { externalId: w.externalId },
      })
      .returning({ id: schema.sources.id });
    if (source) linked.push({ id: source.id, domain: site.domain, externalId: w.externalId });
  }
  return { linked, unmatched };
}

/** Replaces the site's hourly rows with the latest 48-hour slice (`dataState: hourly_all`). */
export async function collectGscHours(
  t: Tenant,
  source: Pick<GscSource, 'siteId'>,
  query: GscQuery,
): Promise<{ rows: number }> {
  const hours = gscHours(await query(['hour']));
  const h = schema.gscHourly;
  const batch: BatchItem<'sqlite'>[] = [t.db.delete(h).where(eq(h.siteId, source.siteId))];
  for (const part of chunks(
    h,
    hours.map((r) => ({ siteId: source.siteId, ...r })),
  ))
    batch.push(t.db.insert(h).values(part));
  const [first, ...rest] = batch;
  if (first) await t.db.batch([first, ...rest]);
  return { rows: hours.length };
}

/** Site totals per day already in D1, for comparing a fresh collection against the import. */
export async function gscSiteTotals(t: Tenant, siteId: string, days: string[]) {
  const d = schema.gscSiteDaily;
  return t.db
    .select({ date: d.date, clicks: d.clicks, impressions: d.impressions })
    .from(d)
    .where(and(eq(d.siteId, siteId), inArray(d.date, days)));
}

/** The Google account the owner signed in with; its offline token collects Search Console. */
export async function googleAccount(t: Tenant, scope = '') {
  const a = schema.accounts;
  const [row] = await t.db
    .select({ id: a.id, userId: a.userId, scope: a.scope })
    .from(a)
    .where(eq(a.providerId, 'google'))
    .orderBy(sql`${a.scope} like ${`%${scope}%`} desc`)
    .limit(1);
  return row ?? null;
}

/** A fresh sign-in brings back the sources a revoked or expired grant had stopped. */
export async function reopenRevokedGoogle(t: Tenant) {
  const s = schema.sources;
  await t.db
    .update(s)
    .set({ status: 'ok', lastError: null })
    .where(and(inArray(s.kind, ['gsc', 'ga4']), eq(s.status, 'revoked')));
}

/** Creates the site if it is new and its gsc source; returns the source id. */
export async function addGscSite(t: Tenant, domain: string, property: string) {
  const [site] = await t.db
    .insert(schema.sites)
    .values({ domain, displayName: domain })
    .onConflictDoUpdate({ target: schema.sites.domain, set: { domain } })
    .returning({ id: schema.sites.id });
  if (!site) throw new Error(`site ${domain} was not saved`);
  const [source] = await t.db
    .insert(schema.sources)
    .values({ siteId: site.id, kind: 'gsc', externalId: property, status: 'pending' })
    .onConflictDoUpdate({
      target: [schema.sources.siteId, schema.sources.kind],
      set: { externalId: property },
    })
    .returning({ id: schema.sources.id });
  if (!source) throw new Error(`gsc source for ${domain} was not saved`);
  return source.id;
}

/** Tables better-auth owns, handed to its drizzle adapter. */
export const authTables = {
  user: schema.users,
  session: schema.sessions,
  account: schema.accounts,
  verification: schema.verifications,
};

/** The owner with a password sign-in, for installs that collect through a service account. */
export async function setOwnerPassword(t: Tenant, email: string, hash: string) {
  const [user] = await t.db
    .insert(schema.users)
    .values({ id: crypto.randomUUID(), name: email, email, emailVerified: true })
    .onConflictDoUpdate({ target: schema.users.email, set: { email } })
    .returning({ id: schema.users.id });
  if (!user) throw new Error(`owner ${email} was not saved`);
  const a = schema.accounts;
  await t.db.delete(a).where(and(eq(a.userId, user.id), eq(a.providerId, 'credential')));
  await t.db.insert(a).values({
    id: crypto.randomUUID(),
    userId: user.id,
    accountId: user.id,
    providerId: 'credential',
    password: hash,
  });
}
