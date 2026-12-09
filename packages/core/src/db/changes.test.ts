import { schema } from '@seoagentmcp/db';
import { localDb } from '@seoagentmcp/db/local';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { changesForPr, landChange, logChange } from './changes.ts';
import { listChanges } from './entities.ts';
import { tenant } from './tenant.ts';

const { db, dispose } = await localDb();
const up = await db
  .get<{ n: number }>(sql`select count(*) n from changes`)
  .then(() => true)
  .catch(() => false);
const t = tenant(db);
const domain = 'pr-test.example';

beforeAll(async () => {
  if (up) await db.insert(schema.sites).values({ domain, displayName: domain });
});
afterAll(async () => {
  if (up) await db.delete(schema.sites).where(eq(schema.sites.domain, domain));
  await dispose();
});

const open = (pr: number, extra: { pending?: boolean; date?: string } = {}) =>
  logChange(t, {
    domain,
    path: `/p${pr}`,
    kind: 'title',
    summary: 'New title',
    actor: 'agent',
    date: extra.date ?? '2026-12-01',
    pr,
    pending: extra.pending ?? true,
  });

describe.skipIf(!up)('a change that waits for its pull request', () => {
  it('starts no clock until the merge, then takes the merge day', async () => {
    const opened = await open(11);
    expect(opened).toMatchObject({ created: true, started: false, pending: true });

    const again = await open(11);
    expect(again).toMatchObject({ id: opened.id, created: false, started: false, pending: true });

    const landed = await landChange(t, domain, 11, { merged: true, date: '2026-12-05' });
    expect(landed).toMatchObject({
      changes: [{ id: opened.id, date: '2026-12-05', started: true, pending: false }],
    });
    expect(await landChange(t, domain, 11, { merged: true, date: '2026-12-06' })).toBeNull();
    expect((await listChanges(t, domain)).find((c) => c.id === opened.id)).toMatchObject({
      date: '2026-12-05',
      pr: 11,
      pending: false,
    });
  });

  it('a repeated call with a deploy date also starts it, once', async () => {
    const opened = await open(12);
    const live = await open(12, { pending: false, date: '2026-12-04' });
    expect(live).toMatchObject({
      id: opened.id,
      started: true,
      pending: false,
      date: '2026-12-04',
    });
    expect(await open(12, { pending: false })).toMatchObject({ started: false });
  });

  it('a pull request closed without merging drops the change', async () => {
    const opened = await open(13);
    expect(await landChange(t, domain, 13, { merged: false })).toEqual({ dropped: [opened.id] });
    expect(await changesForPr(t, domain, 13)).toEqual([]);
  });

  it('a daily pull request keeps one change per page and lands them together', async () => {
    const first = await open(15);
    const second = await logChange(t, {
      domain,
      path: '/other',
      kind: 'description',
      summary: 'New description',
      actor: 'agent',
      date: '2026-12-01',
      pr: 15,
      pending: true,
    });
    expect(second).toMatchObject({ created: true, pending: true });
    const landed = await landChange(t, domain, 15, { merged: true, date: '2026-12-06' });
    expect(landed && 'changes' in landed && landed.changes.map((c) => c.id)).toEqual([
      first.id,
      second.id,
    ]);
  });

  it('an earlier pending change does not take over the verdict of a live edit', async () => {
    const pending = await open(14);
    const live = await logChange(t, {
      domain,
      path: '/p14',
      kind: 'title',
      summary: 'Live edit',
      actor: 'agent',
      date: '2026-12-01',
    });
    expect([pending.rep, live.rep]).toEqual([pending.id, live.id]);
  });
});
