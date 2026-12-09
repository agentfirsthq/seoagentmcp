import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  Alert,
  Change,
  Opportunity,
  PageRow,
  QueryRow,
  Site,
  Summary,
  Task,
  Verdict,
} from '@seoagentmcp/contracts';
import { localDb } from '@seoagentmcp/db/local';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { addDays } from '../dates.ts';
import { words } from '../missing-page.ts';
import { SNIPPET_CHANGE } from '../verdict.ts';
import * as q from './index.ts';

// Runs against the local D1 after `pnpm db:reset`; skipped when it holds no sites.
const { db, dispose } = await localDb();
const up = await db
  .get<{ n: number }>(sql`select count(*) n from sites`)
  .then((r) => (r?.n ?? 0) > 0)
  .catch(() => false);
const SNAPSHOT = new URL('../../../../data/snapshot.db', import.meta.url);
const demo = q.tenant(db);
const SITE = 'trailgear.example';

afterAll(() => dispose());

describe.skipIf(!up)('report window', () => {
  it('compares a range with the same number of days right before it', async () => {
    const week = await q.dataWindow(demo, { days: 7 });
    expect(week.prev).toEqual({ from: addDays(week.cur.from, -7), to: addDays(week.cur.from, -1) });
    expect(addDays(week.cur.from, 6)).toBe(week.cur.to);
    const march = await q.dataWindow(demo, { from: '2026-03-01', to: '2026-03-31' });
    expect(march.prev).toEqual({ from: '2026-01-29', to: '2026-02-28' });
  });
});

describe.skipIf(!up)('every answer passes its contract', () => {
  it('parses all entities and keeps references resolvable', async () => {
    const [sites, summaries, pages, queries, opps, changes, verdicts, tasks, alerts] =
      await Promise.all([
        q.listSites(demo),
        q.listSummaries(demo),
        q.getPages(demo),
        q.getQueries(demo),
        q.listOpportunities(demo),
        q.listChanges(demo),
        q.listVerdicts(demo),
        q.listTasks(demo),
        q.listAlerts(demo),
      ]);
    z.array(Site).parse(sites);
    z.array(Summary).parse(summaries);
    z.array(PageRow).parse(pages);
    z.array(QueryRow).parse(queries);
    z.array(Opportunity).parse(opps);
    z.array(Change).parse(changes);
    z.array(Verdict).parse(verdicts);
    z.array(Task).parse(tasks);
    z.array(Alert).parse(alerts);

    const byId = new Map(changes.map((c) => [c.id, c]));
    expect(byId.size).toBe(changes.length);
    for (const v of verdicts) expect(byId.get(v.change_id)?.verdict).toBe(v.outcome);
    for (const t of tasks) if (t.change_id) expect(byId.get(t.change_id)?.site).toBe(t.site);
  }, 30_000);

  it('shows one page_watch change per page and day, not one per field', async () => {
    const keys = (await q.listChanges(demo))
      .filter((c) => c.source === 'page_watch')
      .map((c) => `${c.site} ${c.date} ${c.paths.join()}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('judges a change the same way the importer did', async () => {
    const saved = (await q.listVerdicts(demo)).filter(
      (v) => v.window_days === 14 && v.outcome !== 'measuring',
    );
    const titles = new Map((await q.listChanges(demo)).map((c) => [c.id, c.title]));
    let compared = 0;
    for (const v of saved) {
      if (SNIPPET_CHANGE.test(titles.get(v.change_id) ?? '')) continue;
      const live = await q.checkVerdict(demo, v.change_id, 14);
      expect([v.change_id, live?.outcome, live?.pct]).toEqual([v.change_id, v.outcome, v.pct]);
      compared++;
    }
    expect(compared).toBeGreaterThan(0);
  }, 30_000);
});

describe.skipIf(!up || !existsSync(SNAPSHOT))('parity with the imported snapshot', () => {
  // Opened in beforeAll: a skipped describe still runs its body, and the snapshot may be absent.
  let lite: DatabaseSync;
  beforeAll(() => {
    lite = new DatabaseSync(SNAPSHOT, { readOnly: true });
  });
  const near = (a: number | null, b: number | null) =>
    expect(Math.abs((a ?? 0) - (b ?? 0))).toBeLessThanOrEqual(0.051);

  it('pages match snapshot page_daily over the same window', async () => {
    const { cur } = await q.dataWindow(demo);
    const ref = new Map(
      lite
        .prepare(
          `select path, sum(clicks) clicks, sum(impressions) impressions,
            sum(position * impressions) / nullif(sum(impressions), 0) position
          from page_daily where domain = ? and date between ? and ? group by path`,
        )
        .all(SITE, cur.from, cur.to)
        .map((r) => [r.path, r]),
    );
    const pages = await q.getPages(demo, SITE);
    expect(pages.length).toBeGreaterThan(10);
    for (const p of pages) {
      const r = ref.get(p.path);
      expect([p.path, p.clicks, p.impressions]).toEqual([p.path, r?.clicks, r?.impressions]);
      near(p.position, Number(r?.position));
    }
  });

  it('queries match snapshot gsc_daily, summary matches the Search Console site total', async () => {
    const { cur } = await q.dataWindow(demo);
    const ref = new Map(
      lite
        .prepare(
          `select query, sum(clicks) clicks, sum(impressions) impressions from gsc_daily
          where domain = ? and query <> '' and date between ? and ? group by query`,
        )
        .all(SITE, cur.from, cur.to)
        .map((r) => [r.query, r]),
    );
    for (const x of await q.getQueries(demo, SITE)) {
      const r = ref.get(x.query);
      expect([x.query, x.clicks, x.impressions]).toEqual([x.query, r?.clicks, r?.impressions]);
    }
    const site = lite
      .prepare(
        `select sum(clicks) clicks, sum(impressions) impressions from gsc_breakdown_daily
        where dimension = 'device' and domain = ? and date between ? and ?`,
      )
      .get(SITE, cur.from, cur.to);
    const summary = await q.getSummary(demo, SITE);
    expect([summary?.current.clicks, summary?.current.impressions]).toEqual([
      site?.clicks,
      site?.impressions,
    ]);
  });

  it('counts clicks missing from query rows against snapshot page and query sums', async () => {
    const { cur } = await q.dataWindow(demo);
    const sum = (table: string, where = '') =>
      Number(
        lite
          .prepare(
            `select sum(clicks) n from ${table} where domain = ? and date between ? and ?${where}`,
          )
          .get(SITE, cur.from, cur.to)?.n ?? 0,
      );
    const pages = sum('page_daily');
    const hidden = await q.hiddenQueryClicks(demo, SITE, cur);
    expect(hidden.clicks).toBe(Math.max(0, pages - sum('gsc_daily', " and query <> ''")));
    near(hidden.share, hidden.clicks / pages);
    expect(await q.hiddenQueryClicks(demo, SITE, { from: '2000-01-01', to: '2000-01-07' })).toEqual(
      {
        clicks: 0,
        share: 0,
      },
    );
  });

  it('slices match the snapshot: breakdowns, page devices, index coverage, sitemaps', async () => {
    const { cur } = await q.dataWindow(demo);
    for (const dim of ['country', 'device', 'type', 'appearance'] as const) {
      const ref = lite
        .prepare(
          `select key, sum(clicks) clicks, sum(impressions) impressions from gsc_breakdown_daily
          where domain = ? and dimension = ? and date between ? and ? group by key`,
        )
        .all(SITE, dim, cur.from, cur.to);
      const got = await q.getBreakdown(demo, SITE, dim, cur);
      expect(new Map(got.map((r) => [r.key, [r.clicks, r.impressions]]))).toEqual(
        new Map(ref.map((r) => [r.key, [r.clicks, r.impressions]])),
      );
    }

    const page = lite
      .prepare(`select path from gsc_device_daily where domain = ? order by clicks desc limit 1`)
      .get(SITE)?.path as string;
    const devices = lite
      .prepare(
        `select device key, sum(clicks) clicks from gsc_device_daily
        where domain = ? and path = ? and date between ? and ? group by device`,
      )
      .all(SITE, page, cur.from, cur.to);
    const gotDevices = await q.getPageDevices(demo, SITE, page, cur);
    expect(new Map(gotDevices.map((r) => [r.key, r.clicks]))).toEqual(
      new Map(devices.map((r) => [r.key, r.clicks])),
    );

    const lastIndex = lite
      .prepare(
        `select count(*) pages, max(date) date from index_status
        where domain = ? and date = (select max(date) from index_status where domain = ?)`,
      )
      .get(SITE, SITE);
    const coverage = await q.getIndexCoverage(demo, SITE);
    expect(coverage?.date).toBe(lastIndex?.date);
    expect(coverage?.states.reduce((n, s) => n + s.pages, 0)).toBe(lastIndex?.pages);

    const maps = lite
      .prepare(
        `select path from gsc_sitemaps
        where domain = ? and date = (select max(date) from gsc_sitemaps where domain = ?)`,
      )
      .all(SITE, SITE)
      .map((r) => r.path);
    expect((await q.getSitemaps(demo, SITE)).map((s) => s.url).sort()).toEqual(maps.sort());
  });
});

describe.skipIf(!up)('task board refresh', () => {
  const cleanup = () =>
    db.batch([
      db.run(sql`delete from tasks where key is not null`),
      db.run(sql`delete from keyword_demand`),
    ]);
  afterAll(cleanup);

  it('keeps task ids across refreshes and never touches a task in work', async () => {
    await cleanup();
    const first = await q.refreshTasks(demo);
    expect(first.created).toBeGreaterThan(0);
    const open = await q.listOpportunityTasks(demo);
    const taken = open[0];
    if (!taken) throw new Error('no opportunities found');
    await db.run(
      sql`update tasks set status = 'agent' where id = ${Number(taken.task_id.slice(2))}`,
    );

    expect(await q.refreshTasks(demo)).toMatchObject({ created: 0, dismissed: 0 });
    const again = await q.listOpportunityTasks(demo);
    expect(again.map((o) => o.task_id).sort()).toEqual(open.map((o) => o.task_id).sort());
    expect(again.find((o) => o.task_id === taken.task_id)?.status).toBe('agent');
  });

  it('moves tasks through their lifecycle: dismissed stays closed, a snooze wakes on its date', async () => {
    await cleanup();
    await q.refreshTasks(demo);
    const [a, b] = await q.listOpportunityTasks(demo);
    if (!a || !b) throw new Error('need two opportunities');
    const now = new Date('2026-12-01T10:00:00Z');

    expect(await q.updateTask(demo, a.task_id, { to: 'dismissed' }, 'claude', now)).toHaveProperty(
      'error',
    );
    expect(
      await q.updateTask(demo, a.task_id, { to: 'snoozed', until: '2026-11-30' }, 'claude', now),
    ).toHaveProperty('error');
    expect(await q.updateTask(demo, a.task_id, {}, 'claude', now)).toHaveProperty('error');
    expect(
      await q.updateTask(
        demo,
        a.task_id,
        { to: 'dismissed', reason: 'Brand homonym' },
        'claude',
        now,
      ),
    ).toEqual({ task: a.task_id, status: 'dismissed' });
    expect(
      await q.updateTask(demo, b.task_id, { to: 'snoozed', until: '2026-12-05' }, 'claude', now),
    ).toEqual({ task: b.task_id, status: 'snoozed' });

    const asleep = await q.refreshTasks(demo, undefined, new Date('2026-12-04T10:00:00Z'));
    expect(asleep).toMatchObject({ created: 0, woken: 0 });
    const awake = await q.refreshTasks(demo, undefined, new Date('2026-12-05T10:00:00Z'));
    expect(awake.woken).toBe(1);

    const tasks = await q.listTasks(demo);
    expect(tasks.find((x) => x.id === a.task_id)).toMatchObject({
      status: 'dismissed',
      reason: 'Brand homonym',
    });
    expect(tasks.find((x) => x.id === b.task_id)).toMatchObject({ status: 'new', until: null });
    expect(await q.updateTask(demo, a.task_id, { to: 'agent' }, 'claude', now)).toHaveProperty(
      'error',
    );

    const id = Number(b.task_id.slice(2));
    const key = (await db.get<{ key: string }>(sql`select key from tasks where id = ${id}`))?.key;
    await db.run(sql`update tasks set key = 'snippet:gone.example/' where id = ${id}`);
    const gone = await q.refreshTasks(demo);
    expect(gone).toMatchObject({ created: 1, dismissed: 1 });
    expect((await q.listTasks(demo)).find((x) => x.id === b.task_id)).toMatchObject({
      status: 'dismissed',
      reason: expect.stringContaining('no longer supports'),
    });
    await db.run(sql`delete from tasks where key = ${key}`);
    await db.run(sql`update tasks set key = ${key} where id = ${id}`);
    expect(await q.refreshTasks(demo)).toMatchObject({ created: 0, dismissed: 0 });
    expect((await q.listTasks(demo)).find((x) => x.id === b.task_id)?.status).toBe('new');
  }, 20_000);

  it('marks a task whose page was edited after it opened as done by that edit, not as unsupported', async () => {
    await cleanup();
    await q.refreshTasks(demo);
    const task = (await q.listOpportunityTasks(demo)).find((o) => o.path);
    if (!task?.path) throw new Error('need a page task');
    const id = Number(task.task_id.slice(2));
    await db.run(
      sql`update tasks set key = ${`zz:${SITE}${task.path}`}, created_at = '2026-12-20' where id = ${id}`,
    );
    const edit = await q.logChange(demo, {
      domain: SITE,
      path: task.path,
      kind: 'content',
      summary: 'Rewrote the intro',
      actor: 'agent',
      date: '2026-12-21',
    });
    await q.refreshTasks(demo);
    const row = await db.get<{ status: string; reason: string; change_id: string }>(
      sql`select status, reason, change_id from tasks where id = ${id}`,
    );
    await db.run(sql`delete from changes where id = ${edit.id}`);
    expect(row).toEqual({
      status: 'measuring',
      reason: 'Done: page edited 2026-12-21 (Rewrote the intro).',
      change_id: edit.rep,
    });
  }, 20_000);

  it('turns only agent demand without impressions into missing_page tasks', async () => {
    await cleanup();
    const paths = await db.all<{ path: string }>(
      sql`select distinct path from gsc_page_daily where site_id = (select id from sites where domain = ${SITE})`,
    );
    const stems = new Set(paths.flatMap((p) => words(p.path).map((w) => w.slice(0, 5))));
    const ranked = await db.all<{ query: string }>(
      sql`select query from gsc_daily where site_id = (select id from sites where domain = ${SITE})
        and query not like '%trailgear%' group by query order by sum(impressions) desc limit 200`,
    );
    const seen = ranked.find((r) => words(r.query).every((w) => !stems.has(w.slice(0, 5))));
    if (!seen) throw new Error('no ranked query without a matching page');
    const fresh = 'zebra fleet ledger';
    const demand = (query: string, volume: number) => ({
      query,
      volume,
      source: 'keyword_planner',
    });
    expect(
      await q.recordKeywordDemand(demo, SITE, [
        demand(seen.query, 5000),
        demand(fresh, 900),
        demand(fresh.toUpperCase(), 1000),
      ]),
    ).toBe(2);
    const missing = (await q.findOpportunities(demo, SITE)).filter(
      (f) => f.type === 'missing_page',
    );
    expect(missing.map((f) => f.path)).toContain('/zebra-fleet-ledger');
    expect(missing.map((f) => f.path)).not.toContain(`/${words(seen.query).join('-')}`);
  });
});

describe.skipIf(!up)('budget', () => {
  const client = 'test-budget';
  afterAll(() => db.run(sql`delete from tool_calls where client_id = ${client}`));

  it('counts a paid call after 500 newer free calls pushed it out of the log', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const before = (await q.getBudget(demo, today)).spent_today_usd;
    const call = {
      clientId: client,
      tool: 'x',
      site: null,
      summary: '',
      tokens: 0,
      ms: 0,
      error: null,
    };
    await q.logToolCall(demo, { ...call, costUsd: 0.5 });
    await db.run(sql`insert into tool_calls (id, client_id, tool, summary, tokens, ms, at)
      select hex(randomblob(8)), ${client}, 'x', '', 0, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+1 second')
      from (with recursive n(i) as (select 1 union all select i + 1 from n where i < 500) select i from n)`);
    await q.logToolCall(demo, call);
    expect((await q.getBudget(demo, today)).spent_today_usd).toBeCloseTo(before + 0.5);
  });
});
