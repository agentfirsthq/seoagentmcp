// Runs once a day at 07 UTC (apps/api `scheduled`): every active site's important pages — the top
// clicked of the last 28 days, the money pages and robots.txt — are fetched, diffed against the
// stored snapshot and logged as changes with source 'page_watch' so they get a verdict like an
// agent's edit; a critical finding (noindex on, canonical away, page broken, robots closing search
// engines) also becomes an alert.
import type { ChangeKind } from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { addDays, toIsoDate } from '../dates.ts';
import { normalizePath } from '../normalize-path.ts';
import {
  diffSnapshots,
  ROBOTS_PATH,
  snapshotOf,
  type WatchField,
  type WatchSnapshot,
} from '../page-watch.ts';
import { type LoggedChange, logChange } from './changes.ts';
import { chunks } from './import.ts';
import { rows } from './report.ts';
import { ownedSites, type Tenant } from './tenant.ts';

export const PAGE_WATCH = { top: 50 };

export const moneyPages = async (t: Tenant, siteId: string) =>
  (
    await rows<{ value: string }>(
      t,
      sql`select value from site_context where site_id = ${siteId} and key = 'money_pages'`,
    )
  )[0]?.value
    .split('\n')
    .filter(Boolean) ?? [];

const LOGGED: Partial<Record<WatchField, { kind: ChangeKind; what: string }>> = {
  title: { kind: 'title', what: 'Title' },
  meta_description: { kind: 'description', what: 'Meta description' },
  h1: { kind: 'h1', what: 'H1' },
  canonical: { kind: 'canonical', what: 'Canonical' },
  noindex: { kind: 'robots', what: 'Noindex' },
  robots: { kind: 'robots', what: 'Robots.txt' },
  redirect: { kind: 'redirect', what: 'Redirect' },
};

const fetchOne = async (
  domain: string,
  path: string,
  fetcher: typeof fetch,
): Promise<WatchSnapshot> => {
  const url = `https://${domain}${path}`;
  try {
    const res = await fetcher(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
      headers: { 'user-agent': 'seoagentmcp page watch' },
    });
    const body = await res.text();
    const redirectedTo = res.redirected ? normalizePath(res.url) : null;
    return path === ROBOTS_PATH
      ? { ...snapshotOf(path, url, { status: res.status, redirectedTo, html: null }), body }
      : snapshotOf(path, url, { status: res.status, redirectedTo, html: body });
  } catch {
    return snapshotOf(path, url, { status: 0, redirectedTo: null, html: null });
  }
};

type Site = { id: string; domain: string };
type Run = { today: string; at: string };

async function pathsToWatch(t: Tenant, site: Site, today: string) {
  const top = await rows<{ path: string }>(
    t,
    sql`select path from gsc_page_daily where site_id = ${site.id}
      and date >= ${addDays(today, -28)}
      group by path order by sum(clicks) desc limit ${PAGE_WATCH.top}`,
  );
  const money = await moneyPages(t, site.id);
  return [...new Set([...top.map((r) => r.path), ...money].map(normalizePath)).add(ROBOTS_PATH)];
}

async function snapshotAll(domain: string, paths: string[], fetcher: typeof fetch) {
  const snaps: WatchSnapshot[] = [];
  for (let i = 0; i < paths.length; i += 6)
    snaps.push(
      ...(await Promise.all(paths.slice(i, i + 6).map((p) => fetchOne(domain, p, fetcher)))),
    );
  return snaps;
}

async function storedSnapshots(t: Tenant, siteId: string) {
  const ps = schema.pageSnapshots;
  const stored = await t.db
    .select({ path: ps.path, snapshot: ps.snapshot })
    .from(ps)
    .where(eq(ps.siteId, siteId));
  return new Map(stored.map((r) => [r.path, r.snapshot as unknown as WatchSnapshot]));
}

type Diff = ReturnType<typeof diffSnapshots>[number];

const logDiff = (t: Tenant, site: Site, c: Diff, { today }: Run) => {
  const rec = LOGGED[c.field];
  if (!rec) return null;
  const robots = c.field === 'robots';
  return logChange(t, {
    domain: site.domain,
    path: robots ? null : c.path,
    kind: rec.kind,
    summary: `${rec.what} changed on ${robots ? site.domain : c.path}`.slice(0, 200),
    before: c.before ?? undefined,
    after: c.after ?? undefined,
    actor: 'page-watch',
    date: today,
    source: 'page_watch',
    idempotencyKey: `watch:${site.id}:${c.path}:${c.field}:${today}`,
  });
};

const alertOf = (t: Tenant, site: Site, c: Diff, { today, at }: Run) =>
  t.db
    .insert(schema.alerts)
    .values({
      siteId: site.id,
      key: `watch:${c.path}:${c.field}:${today}`,
      kind: 'other',
      detail: `${site.domain}${c.path}: ${c.field} ${c.before ?? '∅'} → ${c.after ?? '∅'}`,
      sentAt: at,
    })
    .onConflictDoNothing();

function saveSnapshots(t: Tenant, siteId: string, snaps: WatchSnapshot[], at: string) {
  const ps = schema.pageSnapshots;
  return chunks(
    ps,
    snaps.map((s) => ({ siteId, path: s.path, snapshot: { ...s }, checkedAt: at })),
  ).map((part) =>
    t.db
      .insert(ps)
      .values(part)
      .onConflictDoUpdate({
        target: [ps.siteId, ps.path],
        set: { snapshot: sql`excluded.snapshot`, checkedAt: sql`excluded.checked_at` },
      }),
  );
}

async function watchSite(t: Tenant, site: Site, fetcher: typeof fetch, run: Run) {
  const snaps = await snapshotAll(site.domain, await pathsToWatch(t, site, run.today), fetcher);
  const prev = await storedSnapshots(t, site.id);
  const diffs = snaps.flatMap((cur) => {
    const before = prev.get(cur.path);
    return before ? diffSnapshots(before, cur) : [];
  });
  const logged: LoggedChange[] = [];
  for (const c of diffs) {
    const change = await logDiff(t, site, c, run);
    if (change) logged.push(change);
  }
  const writes: BatchItem<'sqlite'>[] = [
    ...diffs.filter((c) => c.severity === 'critical').map((c) => alertOf(t, site, c, run)),
    ...saveSnapshots(t, site.id, snaps, run.at),
  ];
  const [first, ...rest] = writes;
  if (first) await t.db.batch([first, ...rest]);
  return logged;
}

export async function watchPages(
  t: Tenant,
  fetcher: typeof fetch = fetch,
): Promise<LoggedChange[]> {
  const run = { today: toIsoDate(new Date()), at: new Date().toISOString() };
  const sites = await rows<Site>(
    t,
    sql`select id, domain from sites where status = 'active' and id in ${ownedSites(t)}`,
  );
  const logged: LoggedChange[] = [];
  for (const site of sites) logged.push(...(await watchSite(t, site, fetcher, run)));
  return logged;
}
