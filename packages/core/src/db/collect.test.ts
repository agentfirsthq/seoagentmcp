import { schema } from '@seoagentmcp/db';
import { localDb } from '@seoagentmcp/db/local';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { type GscApiRow, searchAnalytics } from '../collectors/gsc.ts';
import * as q from './index.ts';

// Runs against the local D1 with recorded-shape GSC answers; skipped when the D1 is not set up.
const { db, dispose } = await localDb();
const up = await db
  .get(sql`select 1 from sites limit 1`)
  .then(() => true)
  .catch(() => false);
const t = q.tenant(db);
const DOMAIN = 'collect-test.test';
const DAY = '2020-01-15';
const URL_A = `https://${DOMAIN}/a`;

type Body = {
  dimensions: string[];
  dataState: string;
  type?: string;
  dimensionFilterGroups?: unknown[];
};
const row = (
  keys: string[],
  clicks: number,
  impressions = clicks * 10,
  position = 4,
): GscApiRow => ({
  keys,
  clicks,
  impressions,
  position,
});

function gsc(hours: GscApiRow[] = []) {
  const answer = (b: Body): GscApiRow[] => {
    const fresh = b.dataState === 'all';
    const dims = b.dimensions.join(',');
    if (b.type && b.type !== 'web') {
      if (dims === '')
        return b.type === 'image' ? [{ clicks: 1, impressions: 5, position: 3 }] : [];
      if (dims === 'page,query' && b.type === 'image') return [row([URL_A, 'cat photo'], 1)];
      return [];
    }
    if (b.dimensionFilterGroups) return [row([`${URL_A}/`], 2)];
    const c = fresh ? 3 : 10;
    return (
      {
        date: [row([DAY], c)],
        page: [row([URL_A], c)],
        'page,query': [row([URL_A, 'mileage log'], c)],
        country: [row(['SWE'], 6), row(['usa'], 4)],
        device: [row(['MOBILE'], 7), row(['DESKTOP'], 3)],
        searchAppearance: [row(['VIDEO'], 2)],
        'page,device': [row([URL_A, 'MOBILE'], 7)],
        hour: hours,
      }[dims] ?? []
    );
  };
  const fetcher = (async (_url: string, init?: RequestInit) =>
    Response.json({ rows: answer(JSON.parse(String(init?.body))) })) as typeof fetch;
  return (dataState: 'final' | 'all' | 'hourly_all') =>
    searchAnalytics('token', `sc-domain:${DOMAIN}`, DAY, { dataState, fetcher });
}

const count = (table: string) =>
  db.all<Record<string, unknown>>(
    sql`select * from ${sql.raw(table)} where site_id = (select id from sites where domain = ${DOMAIN})`,
  );

afterAll(async () => {
  if (up) await db.delete(schema.sites).where(eq(schema.sites.domain, DOMAIN));
  await dispose();
});

describe.skipIf(!up)('GSC collection into D1', () => {
  it('replaces a fresh day with final rows and its slices, one copy each', async () => {
    const sourceId = await q.addGscSite(t, DOMAIN, `sc-domain:${DOMAIN}`);
    const site = await db.get<{ id: string }>(sql`select id from sites where domain = ${DOMAIN}`);
    const source = { id: sourceId, siteId: site?.id ?? '' };
    const query = gsc();

    await q.collectGscDay(t, source, DAY, query('all'), { fresh: true });
    expect(await count('gsc_site_daily')).toMatchObject([{ clicks: 3, final: 0 }]);
    expect(await count('gsc_breakdown_daily')).toEqual([]);

    await q.collectGscDay(t, source, DAY, query('final'));
    await q.collectGscDay(t, source, DAY, query('final'));
    expect(await count('gsc_site_daily')).toMatchObject([{ clicks: 10, final: 1 }]);
    expect(await count('gsc_page_daily')).toMatchObject([{ path: '/a', final: 1 }]);
    expect(await count('gsc_daily')).toMatchObject([{ query: 'mileage log', final: 1 }]);

    const breakdown = (await count('gsc_breakdown_daily')).map((r) => `${r.dimension}:${r.key}`);
    expect(breakdown.sort()).toEqual([
      'appearance:video',
      'country:swe',
      'country:usa',
      'device:desktop',
      'device:mobile',
      'type:image',
      'type:web',
    ]);
    expect(await count('gsc_device_daily')).toMatchObject([{ path: '/a', device: 'mobile' }]);
    expect(await count('gsc_type_daily')).toMatchObject([
      { type: 'image', path: '/a', query: 'cat photo' },
    ]);
    expect(await count('gsc_appearance_daily')).toMatchObject([
      { appearance: 'video', path: '/a', clicks: 2 },
    ]);
    const runs = await db.all<{ kind: string }>(
      sql`select kind from collect_runs where source_id = ${sourceId} order by kind`,
    );
    expect(runs.map((r) => r.kind)).toEqual(['gsc', 'gsc', 'gsc_fresh']);
  });

  it('keeps only the latest hourly slice, keyed by UTC hour', async () => {
    const site = await db.get<{ id: string }>(sql`select id from sites where domain = ${DOMAIN}`);
    const source = { siteId: site?.id ?? '' };
    await q.collectGscHours(
      t,
      source,
      gsc([row(['2020-01-14T23:00:00-08:00'], 1), row(['2020-01-15T00:00:00-08:00'], 2)])(
        'hourly_all',
      ),
    );
    await q.collectGscHours(t, source, gsc([row(['2020-01-15T01:00:00-08:00'], 5)])('hourly_all'));
    expect(await count('gsc_hourly')).toMatchObject([
      { hour: '2020-01-15T09:00:00.000Z', clicks: 5 },
    ]);
  });

  it('marks sources of paused sites', async () => {
    const sourceId = await q.addGscSite(t, DOMAIN, `sc-domain:${DOMAIN}`);
    await q.setSiteStatus(t, DOMAIN, 'paused');
    expect(await q.listSources(t, ['gsc'], [sourceId])).toMatchObject([
      { id: sourceId, siteStatus: 'paused' },
    ]);
  });
});

describe.skipIf(!up)('analytics collection into D1', () => {
  it('links a website by domain and replaces a day with one copy', async () => {
    await q.addGscSite(t, DOMAIN, `sc-domain:${DOMAIN}`);
    const { linked, unmatched } = await q.connectAnalytics(t, 'umami', [
      { externalId: 'home:w1', domain: `www.${DOMAIN}` },
      { externalId: 'w2', domain: 'nobody.test' },
    ]);
    expect(unmatched).toEqual(['nobody.test']);
    const [source] = await q.listSources(
      t,
      ['umami'],
      linked.map((l) => l.id),
    );
    if (!source) throw new Error('umami source missing');
    const got = {
      pages: [{ path: '/a', users: 6, sessions: 6, views: 12 }],
      refs: [
        {
          path: '/a',
          referrer: 'utm_source=chatgpt.com',
          referrerGroup: 'ai' as const,
          aiAssistant: 'ChatGPT',
          sessions: 1,
        },
      ],
    };
    await q.collectAnalyticsDay(t, source, DAY, got);
    await q.collectAnalyticsDay(t, source, DAY, got);
    expect(await count('analytics_daily')).toMatchObject([
      { path: '/a', users: 6, engaged_sessions: null },
    ]);
    expect(await count('referrer_daily')).toMatchObject([{ ai_assistant: 'ChatGPT', sessions: 1 }]);
    expect([...(await q.collectedDays(t, source.id, 'umami'))]).toEqual([DAY]);
  });
});
