import { readFileSync } from 'node:fs';
import { schema } from '@seoagentmcp/db';
import { localDb } from '@seoagentmcp/db/local';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import type { Repo } from '../github.ts';
import * as q from './index.ts';

// Runs against the local D1; skipped when it is not set up.
const { db, dispose } = await localDb();
const up = await db
  .get(sql`select 1 from sites limit 1`)
  .then(() => true)
  .catch(() => false);
const t = q.tenant(db);
const DOMAIN = 'rivals-test.example.com';
const RIVAL = 'logbook-rival.example.com';
const fixture = (name: string) =>
  readFileSync(new URL(`../../fixtures/rivals/${name}`, import.meta.url), 'utf8');

afterAll(async () => {
  if (up) await db.delete(schema.sites).where(eq(schema.sites.domain, DOMAIN));
  await dispose();
});

const urlset = (...pages: [string, string?][]) =>
  `<urlset>${pages.map(([p, m]) => `<url><loc>${p}</loc>${m ? `<lastmod>${m}</lastmod>` : ''}</url>`).join('')}</urlset>`;

/** Serves canned bodies by URL; anything else is a 404. */
const web = (files: Record<string, string>) =>
  (async (url: string) =>
    url in files ? new Response(files[url]) : new Response('', { status: 404 })) as typeof fetch;

const all = (table: string) =>
  db.all<Record<string, unknown>>(
    sql`select * from ${sql.raw(table)} where site_id = (select id from sites where domain = ${DOMAIN}) order by 1, 2, 3, 4`,
  );

describe.skipIf(!up)('competitor pages in D1', () => {
  it('reads rival sitemaps weekly: the first read is a baseline, a later one reports new pages', async () => {
    await q.addGscSite(t, DOMAIN, `sc-domain:${DOMAIN}`);
    const [site] = await db.select().from(schema.sites).where(eq(schema.sites.domain, DOMAIN));
    await db
      .insert(schema.siteContext)
      .values({ siteId: site?.id ?? '', key: 'competitors', value: `${RIVAL}, ${DOMAIN}` });
    const a = `https://${RIVAL}/a`;

    await q.collectRivals(t, web({ [`https://${RIVAL}/sitemap.xml`]: urlset([a]) }), '2026-12-01');
    expect(await all('rival_changes')).toEqual([]);
    expect(await all('rival_pages')).toMatchObject([{ url: a, first_seen: '2026-12-01' }]);

    const sitemap = urlset([a], [`https://${RIVAL}/b`]);
    const files = { [`https://${RIVAL}/sitemap.xml`]: sitemap };
    await q.collectRivals(t, web(files), '2026-12-03');
    expect(await all('rival_sitemaps')).toMatchObject([
      { domain: RIVAL, checked_at: '2026-12-01' },
    ]);

    await q.collectRivals(t, web(files), '2026-12-08');
    expect(await all('rival_changes')).toMatchObject([
      { url: `https://${RIVAL}/b`, field: 'new_page', source: 'sitemap', date: '2026-12-08' },
    ]);
  });

  it('fingerprints a rival page that ranks for our query, with the archive for the first diff and live reads after', async () => {
    const a = `https://${RIVAL}/a`;
    await q.recordRivalRanks(
      t,
      DOMAIN,
      'mileage log',
      [
        { position: 5, url: `https://${RIVAL}/c`, domain: RIVAL },
        { position: 3, url: a, domain: RIVAL },
        { position: 1, url: 'https://elsewhere.example.com/', domain: 'elsewhere.example.com' },
      ],
      '2026-12-09',
    );
    const cdx = (ts: string[]) =>
      JSON.stringify([['timestamp', 'digest'], ...ts.map((x, i) => [x, `D${i}`])]);
    const files: Record<string, string> = {
      [`https://${RIVAL}/sitemap.xml`]: urlset([a], [`https://${RIVAL}/b`]),
      [a]: fixture('page-after.html'),
    };
    const cdxUrl = `https://web.archive.org/cdx/search/cdx?${new URLSearchParams({ url: a, output: 'json', fl: 'timestamp,digest', filter: 'statuscode:200', collapse: 'digest', limit: '-8' })}`;
    files[cdxUrl] = cdx(['20260110101500', '20260312101500']);
    files[`https://web.archive.org/web/20260110101500id_/${a}`] = fixture('page-before.html');
    files[`https://web.archive.org/web/20260312101500id_/${a}`] = fixture('page-after.html');

    await q.collectRivals(t, web(files), '2026-12-15');
    const changes = (await all('rival_changes')).filter((c) => c.url === a);
    expect(changes.map((c) => [c.field, c.source, c.date]).sort()).toEqual([
      ['content', 'wayback', '2026-03-12'],
      ['title', 'wayback', '2026-03-12'],
    ]);

    files[a] = fixture('page-after.html').replace(
      'Mileage log app: track trips for taxes',
      'Best mileage log app',
    );
    await q.collectRivals(t, web(files), '2026-12-22');
    expect(
      (await all('rival_changes')).filter((c) => c.url === a && c.source === 'live'),
    ).toMatchObject([
      {
        field: 'title',
        before: 'Mileage log app: track trips for taxes',
        after: 'Best mileage log app',
        date: '2026-12-22',
      },
    ]);
    expect(await all('rival_ranks')).toMatchObject([
      { query: 'mileage log', domain: RIVAL, position: 3 },
    ]);
  });

  it('does not count a failed first read as a check, so the first good read is still a baseline', async () => {
    const down = 'down-rival.example.com';
    const [site] = await db.select().from(schema.sites).where(eq(schema.sites.domain, DOMAIN));
    const own = { id: site?.id ?? '', domain: DOMAIN };
    const before = (await all('rival_changes')).length;

    await q.readRivalSitemap(t, own, down, web({}), '2026-12-01');
    expect((await all('rival_sitemaps')).filter((r) => r.domain === down)).toMatchObject([
      { checked_at: null, error: 'No readable sitemap.xml' },
    ]);
    expect(await q.listRivalReads(t, DOMAIN)).toContainEqual({
      site: DOMAIN,
      rival: down,
      checked_at: null,
      pages: 0,
      error: 'No readable sitemap.xml',
    });

    const deadIndex = {
      [`https://${down}/sitemap.xml`]: `<sitemapindex><sitemap><loc>https://${down}/x.xml</loc></sitemap></sitemapindex>`,
    };
    await q.readRivalSitemap(t, own, down, web(deadIndex), '2026-12-02');
    expect((await all('rival_sitemaps')).find((r) => r.domain === down)?.checked_at).toBeNull();

    const files = { [`https://${down}/sitemap.xml`]: urlset([`https://${down}/a`]) };
    expect(await q.readRivalSitemap(t, own, down, web(files), '2026-12-08')).toMatchObject({
      added: 0,
    });
    expect((await all('rival_changes')).length).toBe(before);
    expect((await all('rival_pages')).filter((p) => p.domain === down)).toHaveLength(1);

    await q.readRivalSitemap(t, own, down, web({}), '2026-12-15');
    expect((await all('rival_sitemaps')).find((r) => r.domain === down)).toMatchObject({
      checked_at: '2026-12-08',
      error: 'No readable sitemap.xml',
    });
  });

  it('reports at most 200 new pages per rival and run, and still remembers the rest', async () => {
    const bulk = 'bulk-rival.example.com';
    const [site] = await db.select().from(schema.sites).where(eq(schema.sites.domain, DOMAIN));
    const own = { id: site?.id ?? '', domain: DOMAIN };
    const map = (n: number) =>
      web({
        [`https://${bulk}/sitemap.xml`]: urlset(
          ...Array.from({ length: n }, (_, i): [string] => [`https://${bulk}/p${i}`]),
        ),
      });
    await q.readRivalSitemap(t, own, bulk, map(1), '2026-12-01');
    expect(await q.readRivalSitemap(t, own, bulk, map(300), '2026-12-08')).toMatchObject({
      added: 200,
    });
    expect((await all('rival_pages')).filter((p) => p.domain === bulk)).toHaveLength(300);
    expect(await q.readRivalSitemap(t, own, bulk, map(300), '2026-12-15')).toMatchObject({
      added: 0,
    });
  });

  it('lists rival pages with their latest change and the queries they rank for', async () => {
    const list = await q.listRivalPages(t, DOMAIN, '2026-12-23');
    const a = list.find((p) => p.url === `https://${RIVAL}/a`);
    expect(a).toMatchObject({
      rival: RIVAL,
      change: 'title',
      changed_at: '2026-12-22',
      queries: 1,
      top_query: 'mileage log',
      position: 3,
    });
    expect(list.find((p) => p.url === `https://${RIVAL}/b`)).toMatchObject({
      change: 'new_page',
      queries: 0,
    });
  });

  it('logs a deploy when the own sitemap lastmod moves, once a day', async () => {
    const [site] = await db.select().from(schema.sites).where(eq(schema.sites.domain, DOMAIN));
    const own = { id: site?.id ?? '', domain: DOMAIN };
    const map = (m: string) =>
      web({
        [`https://${DOMAIN}/sitemap.xml`]: urlset(
          [`https://${DOMAIN}/p`, m],
          [`https://${DOMAIN}/q`, '2026-01-01'],
        ),
      });

    expect(await q.watchOwnSitemap(t, own, map('2026-11-01'), '2026-12-01')).toBeNull();
    const moved = await q.watchOwnSitemap(t, own, map('2026-12-02'), '2026-12-02');
    expect(moved?.created).toBe(true);
    expect(await q.watchOwnSitemap(t, own, map('2026-12-03'), '2026-12-02')).toMatchObject({
      created: false,
    });
    expect(await q.listChanges(t, DOMAIN)).toMatchObject([
      { source: 'deploy', paths: ['/p'], created_by: 'sitemap-watch', date: '2026-12-02' },
    ]);
  });
});

describe.skipIf(!up)('GitHub events in D1', () => {
  const comments: string[] = [];
  const repo = (files: string[]): Repo =>
    ({
      files: async () => files,
      upsertComment: async (_pr: number, _marker: string, body: string) => {
        comments.push(body);
      },
    }) as Repo;
  const deps = (files: string[], fetcher?: typeof fetch) => ({
    repoFor: async () => repo(files),
    ...(fetcher ? { fetcher } : {}),
    today: '2026-12-10',
  });
  const pr = {
    number: 7,
    title: 'Rewrite the pricing title',
    merged: true,
    merged_at: '2026-12-10T08:00:00Z',
    merge_commit_sha: 'a'.repeat(40),
    user: { login: 'dev-one' },
    head: { sha: 'b'.repeat(40), ref: 'pricing-title' },
  };
  const base = {
    repository: { full_name: 'Acme-Org/Site', default_branch: 'main' },
    installation: { id: 1 },
  };

  it('ignores a repository nobody connected', async () => {
    expect(await q.handleGithubEvent(t, 'push', base, deps([]))).toEqual({
      handled: 'repository not connected',
    });
  });

  it('comments on a pull request with the click share and the preview diff', async () => {
    expect(
      await q.connectRepo(t, DOMAIN, {
        github: 'acme-org/site',
        previewUrl: 'https://pr-{pr}.preview.example.com',
      }),
    ).toBe(true);
    const [site] = await db.select().from(schema.sites).where(eq(schema.sites.domain, DOMAIN));
    await db.insert(schema.gscPageDaily).values([
      {
        siteId: site?.id ?? '',
        date: '2026-12-09',
        path: '/pricing',
        clicks: 30,
        impressions: 300,
        position: 3,
        final: true,
      },
      {
        siteId: site?.id ?? '',
        date: '2026-12-09',
        path: '/other',
        clicks: 70,
        impressions: 700,
        position: 3,
        final: true,
      },
    ]);
    const fetcher = web({
      [`https://${DOMAIN}/pricing`]: '<title>Pricing</title>',
      'https://pr-7.preview.example.com/pricing':
        '<title>Pricing plans</title><meta name="robots" content="noindex">',
    });
    const result = await q.handleGithubEvent(
      t,
      'pull_request',
      { ...base, action: 'opened', pull_request: pr },
      deps(['src/pages/pricing.astro', 'README.md'], fetcher),
    );
    expect(result.handled).toBe('commented on 1 pages');
    expect(comments[0]).toContain('30% of the site');
    expect(comments[0]).toContain('**robots: "index" → "noindex"**');
    expect(comments[0]).toContain('title: "Pricing" → "Pricing plans"');
  });

  it('logs a merge as a deploy once, even when the push for the same commit follows', async () => {
    const merged = await q.handleGithubEvent(
      t,
      'pull_request',
      { ...base, action: 'closed', pull_request: pr },
      deps(['src/pages/pricing.astro']),
    );
    expect(merged).toMatchObject({
      handled: 'deploy logged',
      change: { created: true, domain: DOMAIN },
    });
    const push = await q.handleGithubEvent(
      t,
      'push',
      {
        ...base,
        ref: 'refs/heads/main',
        after: 'a'.repeat(40),
        head_commit: { message: 'x', timestamp: '2026-12-10T08:00:01Z' },
        commits: [{ modified: ['src/pages/pricing.astro'] }],
      },
      deps([]),
    );
    expect(push.handled).toBe('deploy already logged');
    const concurrent = { ...pr, merge_commit_sha: 'D'.repeat(40) };
    const twice = await Promise.all(
      [concurrent, concurrent].map((p) =>
        q.handleGithubEvent(
          t,
          'pull_request',
          { ...base, action: 'closed', pull_request: p },
          deps(['src/pages/pricing.astro']),
        ),
      ),
    );
    expect(twice.map((r) => r.handled).sort()).toEqual(['deploy already logged', 'deploy logged']);
    const [deploy] = (await q.listChanges(t, DOMAIN)).filter(
      (c) => c.source === 'deploy' && c.commit,
    );
    expect(deploy).toMatchObject({
      paths: ['/pricing'],
      created_by: 'github:dev-one',
      date: '2026-12-10',
    });
  });

  it('logs the deploy when the app token cannot be minted', async () => {
    const broken = {
      repoFor: async () => {
        throw new Error('token mint failed');
      },
      today: '2026-12-10',
    };
    const push = await q.handleGithubEvent(
      t,
      'push',
      {
        ...base,
        ref: 'refs/heads/main',
        after: 'e'.repeat(40),
        commits: [{ modified: ['src/pages/pricing.astro'] }],
      },
      broken,
    );
    expect(push.handled).toBe('deploy logged');
    const merged = await q.handleGithubEvent(
      t,
      'pull_request',
      {
        ...base,
        action: 'closed',
        pull_request: { ...pr, number: 8, merge_commit_sha: 'f'.repeat(40) },
      },
      broken,
    );
    expect(merged.handled).toBe('deploy logged');
  });

  it('skips pushes that touch no site files and pushes to other branches', async () => {
    const docs = {
      ...base,
      ref: 'refs/heads/main',
      after: 'c'.repeat(40),
      commits: [{ modified: ['README.md', 'docs/a.md'] }],
    };
    expect((await q.handleGithubEvent(t, 'push', docs, deps([]))).handled).toBe(
      'no site files changed',
    );
    expect(
      (await q.handleGithubEvent(t, 'push', { ...docs, ref: 'refs/heads/dev' }, deps([]))).handled,
    ).toBe('ignored');
    expect(
      (await q.handleGithubEvent(t, 'push', { ...docs, commits: 'x' as never }, deps([]))).handled,
    ).toBe('deploy logged');
    const nulls = { ...docs, after: 'd'.repeat(40), commits: [null, ...docs.commits] as never };
    expect((await q.handleGithubEvent(t, 'push', nulls, deps([]))).handled).toBe(
      'no site files changed',
    );
  });
});
