import type { Db } from '@seoagentmcp/db';
import { sql } from 'drizzle-orm';

const messageOf = (e: unknown): string =>
  e instanceof Error ? `${e.message} ${messageOf(e.cause)}` : '';

/** False only when the table is missing (the local D1 was never migrated); any other error is rethrown. */
export async function hasTable(db: Db, table: string) {
  try {
    await db.get(sql.raw(`select 1 from ${table} limit 1`));
    return true;
  } catch (e) {
    if (/no such table/i.test(messageOf(e))) return false;
    throw e;
  }
}

/** Deletes the throwaway sites whose domain starts with `prefix`, with everything that hangs off them. */
export async function purgeSites(db: Db, prefix: string) {
  const like = `${prefix}%`;
  const ids = sql`select id from sites where domain like ${like}`;
  await db.run(sql`delete from ai_answers where site_id in (${ids})`);
  await db.run(sql`delete from ai_provider_tasks where site_id in (${ids})`);
  await db.run(sql`delete from ai_prompts where site_id in (${ids})`);
  await db.run(sql`delete from tool_calls where site like ${like}`);
  await db.run(sql`delete from sites where domain like ${like}`);
}
