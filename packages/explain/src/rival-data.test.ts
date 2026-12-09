import * as q from '@seoagentmcp/core/queries';
import { localDb } from '@seoagentmcp/db/local';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { rivalData } from './load.ts';
import type { Side } from './types.ts';

// Runs against the local D1; skipped when it is not set up.
const { db, dispose } = await localDb();
const up = await db
  .get(sql`select 1 from sites limit 1`)
  .then(() => true)
  .catch(() => false);
const DOMAIN = 'rival-data-test.test';
const RIVAL = 'logbook-rival.example';
const signal = {
  site: DOMAIN,
  path: null,
  before: { from: '2026-10-01', to: '2026-10-14' },
  after: { from: '2026-10-15', to: '2026-10-28' },
};
const side = (clicks: number): Side => ({ clicks, impressions: 1000, posw: 3000 });

afterAll(async () => {
  if (up) await db.run(sql`delete from sites where domain = ${DOMAIN}`);
  await dispose();
});

describe.skipIf(!up)('rival data for the competitor rule', () => {
  it('needs a baseline rank for a rise, and reads a page that changed several fields once', async () => {
    const t = q.tenant(db);
    await q.addGscSite(t, DOMAIN, `sc-domain:${DOMAIN}`);
    const site = await db.get<{ id: string }>(sql`select id from sites where domain = ${DOMAIN}`);
    const siteId = site?.id ?? '';
    const page = `https://${RIVAL}/mileage-log-app`;
    await db.run(
      sql`insert into site_context (site_id, key, value) values (${siteId}, 'competitors', ${RIVAL})`,
    );
    await db.run(sql`insert into rival_pages (site_id, domain, url, first_seen, last_seen, title)
      values (${siteId}, ${RIVAL}, ${page}, '2026-09-01', '2026-10-20', 'Mileage log app guide')`);
    for (const field of ['title', 'content']) {
      await db.run(sql`insert into rival_changes (id, site_id, domain, url, date, field, source)
        values (${`rc-${field}`}, ${siteId}, ${RIVAL}, ${page}, '2026-10-20', ${field}, 'live')`);
    }
    const other = `https://${RIVAL}/trip-tracker`;
    const rank = (query: string, date: string, position: number, url = page) =>
      db.run(sql`insert into rival_ranks (site_id, date, query, domain, url, position)
        values (${siteId}, ${date}, ${query}, ${RIVAL}, ${url}, ${position})`);
    await rank('new in serp', '2026-10-20', 2);
    await rank('moved up', '2026-10-05', 8);
    await rank('moved up', '2026-10-20', 2);
    await rank('two pages', '2026-10-05', 9);
    await rank('two pages', '2026-10-06', 8, other);
    await rank('two pages', '2026-10-20', 3);
    await rank('two pages', '2026-10-21', 2, other);

    const data = await rivalData(t, signal, [
      { query: 'mileage log app', before: side(40), after: side(10) },
    ]);
    const rises = data?.rises ?? [];
    expect(rises.map((r) => r.query).sort()).toEqual(['mileage log app', 'moved up', 'two pages']);
    expect(rises.find((r) => r.query === 'moved up')).toMatchObject({ before: 8, after: 2 });
    expect(rises.find((r) => r.query === 'two pages')).toMatchObject({
      before: 8,
      after: 2,
      url: other,
    });
    expect(rises.find((r) => r.query === 'mileage log app')?.changes).toHaveLength(2);
  });
});
