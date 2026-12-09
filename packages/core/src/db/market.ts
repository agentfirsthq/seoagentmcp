import { schema } from '@seoagentmcp/db';
import { sql } from 'drizzle-orm';
import type { Tenant } from './tenant.ts';

/** A paid market answer still within its TTL, or null. */
export async function cachedMarket(t: Tenant, key: string, ttlDays: number) {
  const m = schema.marketCache;
  const [row] = await t.db
    .select()
    .from(m)
    .where(
      sql`${m.key} = ${key} and ${m.fetchedAt} >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ${`-${ttlDays} days`})`,
    );
  return row ? { data: JSON.parse(row.data) as unknown, costUsd: row.costUsd } : null;
}

export async function saveMarket(t: Tenant, key: string, data: unknown, costUsd: number) {
  const m = schema.marketCache;
  const values = { key, data: JSON.stringify(data), costUsd };
  await t.db
    .insert(m)
    .values(values)
    .onConflictDoUpdate({
      target: m.key,
      set: { data: values.data, costUsd, fetchedAt: sql`excluded.fetched_at` },
    });
}
