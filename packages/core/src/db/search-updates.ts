import { schema } from '@seoagentmcp/db';
import { sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { SearchUpdate } from '../collectors/search-updates.ts';
import { chunks } from './import.ts';
import type { Tenant } from './tenant.ts';

/** Upserts every incident by its stable feed id in one atomic D1 batch. */
export async function saveSearchUpdates(t: Tenant, list: SearchUpdate[]): Promise<number> {
  const u = schema.searchUpdates;
  const batch: BatchItem<'sqlite'>[] = chunks(u, list).map((rows) =>
    t.db
      .insert(u)
      .values(rows)
      .onConflictDoUpdate({
        target: u.id,
        set: {
          service: sql`excluded.service`,
          title: sql`excluded.title`,
          startDate: sql`excluded.start_date`,
          endDate: sql`excluded.end_date`,
          impact: sql`excluded.impact`,
        },
      }),
  );
  const [first, ...rest] = batch;
  if (first) await t.db.batch([first, ...rest]);
  return list.length;
}
