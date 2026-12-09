import { schema } from '@seoagentmcp/db';
import { localDb } from '@seoagentmcp/db/local';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import type { BingStats } from '../collectors/bing.ts';
import type { CruxClient, CruxRecord } from '../collectors/crux.ts';
import { addDays } from '../dates.ts';
import * as q from './index.ts';
import { dataWindow } from './report.ts';

// Runs against the local D1; skipped when it is not set up.
const { db, dispose } = await localDb();
const up = await db
  .get(sql`select 1 from sites limit 1`)
  .then(() => true)
  .catch(() => false);
const t = q.tenant(db);
const DOMAIN = 'bing-crux-test.test';

afterAll(async () => {
  if (up) await db.delete(schema.sites).where(eq(schema.sites.domain, DOMAIN));
  await dispose();
});

const count = (table: string) =>
  db.all<Record<string, unknown>>(
    sql`select * from ${sql.raw(table)} where site_id = (select id from sites where domain = ${DOMAIN}) order by 2, 3`,
  );

async function ids() {
  const [row] = await db.all<{ siteId: string; id: string }>(
    sql`select s.id siteId, x.id from sites s join sources x on x.site_id = s.id where s.domain = ${DOMAIN}`,
  );
  return { siteId: row?.siteId ?? '', id: row?.id ?? '' };
}

const vital = (p75: number): CruxRecord['lcp'] => ({
  p75,
  good: 0.7,
  needsImprovement: 0.2,
  poor: 0.1,
});

describe.skipIf(!up)('Bing and CrUX in D1', () => {
  it('re-collecting Bing replaces the dates it returns and keeps older rows', async () => {
    await q.addGscSite(t, DOMAIN, `sc-domain:${DOMAIN}`);
    const real = { ...(await ids()), kind: 'bing' };
    const w = await dataWindow(t);
    const old = addDays(w.cur.from, -40);
    const stats = (clicks: number): BingStats => ({
      site: [{ date: w.cur.to, clicks, impressions: clicks * 10 }],
      pages: [{ date: w.cur.to, path: '/a', clicks, impressions: clicks * 10, position: 3 }],
      queries: [],
    });
    const older: BingStats = {
      ...stats(1),
      site: [{ date: old, clicks: 9, impressions: 90 }, ...stats(1).site],
    };

    await q.collectBing(t, real, { stats: older, crawl: [] }, [w.cur.to]);
    await q.collectBing(t, real, { stats: stats(5), crawl: [] }, [w.cur.to]);

    expect(await count('bing_site_daily')).toMatchObject([
      { date: old, clicks: 9 },
      { date: w.cur.to, clicks: 5 },
    ]);
    expect(await count('bing_page_stats')).toHaveLength(1);
    expect(await q.getBingPage(t, DOMAIN, '/a')).toMatchObject({ clicks: 5, position: 3 });
    expect(await q.getBingPage(t, DOMAIN, '/missing')).toBeNull();
    expect(await q.getBingSite(t, DOMAIN)).toMatchObject({ clicks: 5, crawl: null });
  });

  it('keeps one CrUX snapshot per day and reads the newest with ratings', async () => {
    const { siteId, id } = await ids();
    const w = await dataWindow(t);
    await db.insert(schema.gscSiteDaily).values({
      siteId,
      date: w.cur.to,
      clicks: 1,
      impressions: 1,
      position: 1,
      final: true,
    });
    await db.insert(schema.gscPageDaily).values({
      siteId,
      date: w.cur.to,
      path: '/a',
      clicks: 1,
      impressions: 1,
      position: 1,
      final: true,
    });
    const asked: string[] = [];
    const record = (lcp: number) => async (): Promise<CruxRecord> => ({
      periodTo: '2026-12-01',
      lcp: vital(lcp),
      inp: vital(150),
      cls: null,
    });
    const client = (lcp: number): CruxClient =>
      ({
        record: async (target: object, ff: string) => {
          asked.push(`${'origin' in target ? 'origin' : 'url'}:${ff}`);
          return record(lcp)();
        },
        page: async (_origin: string, path: string, ff: string) => {
          asked.push(`${path}:${ff}`);
          return ff === 'phone' ? record(lcp)() : null;
        },
        check: async () => {},
      }) as unknown as CruxClient;
    const real = { id, siteId, kind: 'crux', domain: DOMAIN };

    await q.collectCrux(t, real, client(3000), '2026-12-01', ['2026-12-01']);
    await q.collectCrux(t, real, client(1800), '2026-12-01', ['2026-12-01']);
    await q.collectCrux(t, real, client(2600), '2026-12-08', ['2026-12-08']);

    expect(asked).toContain('/a:phone');
    expect(await count('crux_weekly')).toHaveLength(6);
    const origin = await q.getWebVitals(t, DOMAIN, '');
    expect(origin).toMatchObject({
      collected: '2026-12-08',
      phone: {
        lcp: { p75: 2600, rating: 'needs_improvement' },
        inp: { rating: 'good' },
        cls: null,
      },
    });
    expect((await q.getWebVitals(t, DOMAIN, '/a'))?.desktop).toBeNull();
    expect(await q.getWebVitals(t, DOMAIN, '/none')).toBeNull();
  });
});
