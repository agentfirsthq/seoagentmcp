import { localDb } from '@seoagentmcp/db/local';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { tenant } from './index.ts';
import { hashKey } from './keys.ts';
import {
  createShare,
  listShares,
  newShareToken,
  resolveShare,
  revokeShare,
  shareExpiry,
  shareLive,
} from './shares.ts';

const { db, dispose } = await localDb();
const up = await db
  .get<{ n: number }>(sql`select count(*) n from dashboards where id = 'trailgear-weekly'`)
  .then((r) => (r?.n ?? 0) > 0)
  .catch(() => false);

afterAll(() => dispose());

const NOW = new Date('2026-12-08T10:00:00.000Z');

describe('share tokens', () => {
  it('carry at least 128 bits and never repeat', () => {
    const a = newShareToken();
    expect(a).toMatch(/^[0-9a-f]{32,}$/);
    expect(newShareToken()).not.toBe(a);
  });
});

describe('share expiry', () => {
  it('counts days from creation; null never expires', () => {
    expect(shareExpiry(7, NOW)).toBe('2026-12-15T10:00:00.000Z');
    expect(shareExpiry(null, NOW)).toBeNull();
  });

  it('resolves a link only while its row exists and has not expired', () => {
    const at = (iso: string) => ({ expiresAt: iso });
    expect(shareLive({ expiresAt: null }, NOW)).toBe(true);
    expect(shareLive(at('2026-12-08T10:00:01.000Z'), NOW)).toBe(true);
    expect(shareLive(at('2026-12-08T10:00:00.000Z'), NOW)).toBe(false);
    expect(shareLive(at('2026-11-01T00:00:00.000Z'), NOW)).toBe(false);
    expect(shareLive(undefined, NOW)).toBe(false);
  });
});

describe.skipIf(!up)('share links against the local D1', () => {
  const t = tenant(db);
  const made = async () => {
    const m = await createShare(t, 'trailgear-weekly', 7, NOW);
    if (typeof m === 'string') throw new Error(m);
    return m;
  };

  it('stores only the SHA-256 of the token', async () => {
    const m = await made();
    const row = await db.get<{ token_hash: string }>(
      sql`select token_hash from dashboard_shares where id = ${m.id}`,
    );
    expect(row?.token_hash).toBe(await hashKey(m.token));
    expect(row?.token_hash).not.toBe(m.token);
    await revokeShare(t, 'trailgear-weekly', m.id);
  });

  it('resolves while live, and not after revoke or expiry', async () => {
    const m = await made();
    const shared = await resolveShare(t, m.token, NOW);
    expect(shared?.site).toBe('trailgear.example');
    expect(shared).not.toHaveProperty('prompt');
    expect(shared).not.toHaveProperty('created_by');
    expect(await resolveShare(t, `${m.token}0`, NOW)).toBeNull();
    expect(await resolveShare(t, m.token, new Date('2026-12-15T10:00:00.000Z'))).toBeNull();

    expect(await revokeShare(t, 'trailgear-weekly', m.id)).toBe(true);
    expect(await resolveShare(t, m.token, NOW)).toBeNull();
    expect((await listShares(t, 'trailgear-weekly', NOW)).some((x) => x.id === m.id)).toBe(false);
  });

  it('stops resolving when the dashboard moves to another site', async () => {
    const m = await made();
    const [{ site_id: pinned }, other] = await Promise.all([
      db.get<{ site_id: string }>(
        sql`select site_id from dashboards where id = 'trailgear-weekly'`,
      ),
      db.get<{ id: string }>(
        sql`select id from sites where domain != 'trailgear.example' order by domain limit 1`,
      ),
    ]).then(([a, b]) => [a ?? { site_id: '' }, b] as const);
    await db.run(sql`update dashboards set site_id = ${other?.id} where id = 'trailgear-weekly'`);
    try {
      expect(await resolveShare(t, m.token, NOW)).toBeNull();
    } finally {
      await db.run(sql`update dashboards set site_id = ${pinned} where id = 'trailgear-weekly'`);
      await revokeShare(t, 'trailgear-weekly', m.id);
    }
  });
});
