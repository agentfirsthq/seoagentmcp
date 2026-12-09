// Runs once a day at 07 UTC (apps/api `scheduled`): every active site's important pages — the top
// clicked of the last 28 days, the money pages and robots.txt — are fetched, diffed against the
// stored snapshot and logged as changes with source 'page_watch' so they get a verdict like an
// agent's edit; a critical finding (noindex on, canonical away, page broken, robots closing search
// engines) also becomes an alert once a re-check 30 s later confirms it, and a page back up gets a recovery alert.
import type { ChangeKind } from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { addDays, toIsoDate } from '../dates.ts';
import { normalizePath } from '../normalize-path.ts';
import {
  broken,
  diffSnapshots,
  parseTrackedLinks,
  ROBOTS_PATH,
  recovered,
  snapshotOf,
  trackedLinkIssues,
  type WatchField,
  type WatchSnapshot,
} from '../page-watch.ts';
import { publicFetch } from '../public-url.ts';
import { type LoggedChange, logChange } from './changes.ts';
import { chunks } from './import.ts';
import { rows } from './report.ts';
import { ownedSites, type Tenant } from './tenant.ts';

export const PAGE_WATCH = { top: 50, recheckMs: 30_000, files: ['/llms.txt', '/sitemap.xml'] };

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
type Run = { today: string; at: string; recheckMs: number };

async function pathsToWatch(t: Tenant, site: Site, today: string) {
  const top = await rows<{ path: string }>(
    t,
    sql`select path from gsc_page_daily where site_id = ${site.id}
      and date >= ${addDays(today, -28)}
      group by path order by sum(clicks) desc limit ${PAGE_WATCH.top}`,
  );
  const money = await moneyPages(t, site.id);
  const paths = new Set([...top.map((r) => r.path), ...money].map(normalizePath));
  return [...paths.add(ROBOTS_PATH), ...PAGE_WATCH.files.filter((f) => !paths.has(f))];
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

const alert = (t: Tenant, site: Site, key: string, detail: string, { today, at }: Run) =>
  t.db
    .insert(schema.alerts)
    .values({ siteId: site.id, key: `watch:${key}:${today}`, kind: 'other', detail, sentAt: at })
    .onConflictDoNothing();

const alertOf = (t: Tenant, site: Site, c: Diff, run: Run) =>
  alert(
    t,
    site,
    `${c.path}:${c.field}`,
    `${site.domain}${c.path}: ${c.field} ${c.before ?? '∅'} → ${c.after ?? '∅'}`,
    run,
  );

async function trackedLinkAlerts(t: Tenant, site: Site, fetcher: typeof fetch, run: Run) {
  const [row] = await rows<{ value: string }>(
    t,
    sql`select value from site_context where site_id = ${site.id} and key = 'tracked_links'`,
  );
  const out = [];
  for (const link of parseTrackedLinks(row?.value ?? '')) {
    const got = await publicFetch(
      link.url,
      { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'seoagentmcp page watch' } },
      fetcher,
      5,
    ).catch(() => null);
    await got?.res.body?.cancel().catch(() => {});
    const final = got ? { url: got.url, status: got.res.status } : { url: link.url, status: 0 };
    const issues = trackedLinkIssues(link, final);
    if (issues.length)
      out.push(alert(t, site, `link:${link.url}`, `${link.url}: ${issues.join('; ')}`, run));
  }
  return out;
}

/** A page that broke since the last snapshot is fetched again after a pause; a passing glitch is no alert. */
async function confirmBroken(
  domain: string,
  snaps: WatchSnapshot[],
  prev: Map<string, WatchSnapshot>,
  fetcher: typeof fetch,
  waitMs: number,
) {
  const newly = (s: WatchSnapshot) => {
    const before = prev.get(s.path);
    return before !== undefined && broken(s.status) && !broken(before.status);
  };
  if (!snaps.some(newly)) return snaps;
  await new Promise((r) => setTimeout(r, waitMs));
  return Promise.all(snaps.map((s) => (newly(s) ? fetchOne(domain, s.path, fetcher) : s)));
}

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
  const prev = await storedSnapshots(t, site.id);
  const snaps = await confirmBroken(
    site.domain,
    await snapshotAll(site.domain, await pathsToWatch(t, site, run.today), fetcher),
    prev,
    fetcher,
    run.recheckMs,
  );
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
    ...snaps.flatMap((cur) => {
      const before = prev.get(cur.path);
      return before && recovered(before, cur)
        ? [
            alert(
              t,
              site,
              `${cur.path}:recovered`,
              `${site.domain}${cur.path} is back: ${before.status} → ${cur.status}`,
              run,
            ),
          ]
        : [];
    }),
    ...(await trackedLinkAlerts(t, site, fetcher, run)),
    ...saveSnapshots(t, site.id, snaps, run.at),
  ];
  const [first, ...rest] = writes;
  if (first) await t.db.batch([first, ...rest]);
  return logged;
}

export async function watchPages(
  t: Tenant,
  fetcher: typeof fetch = fetch,
  recheckMs = PAGE_WATCH.recheckMs,
): Promise<LoggedChange[]> {
  const run = { today: toIsoDate(new Date()), at: new Date().toISOString(), recheckMs };
  const sites = await rows<Site>(
    t,
    sql`select id, domain from sites where status = 'active' and id in ${ownedSites(t)}`,
  );
  const logged: LoggedChange[] = [];
  for (const site of sites) logged.push(...(await watchSite(t, site, fetcher, run)));
  return logged;
}
