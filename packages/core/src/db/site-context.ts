import type { ContextEntry } from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { eq, sql } from 'drizzle-orm';
import { getSite } from './entities.ts';
import type { Tenant } from './tenant.ts';

const iso = (t: Date | string) => new Date(t).toISOString();

/** What the owner or the agent may record about a site; a person can lock any key in the app. */
export const SITE_CONTEXT_KEYS = [
  'product',
  'audience',
  'targets',
  'money_pages',
  'competitors',
  'brand_names',
  'dont_touch',
  'notes',
  'conversion_event',
  'facts',
  'profiles',
  'languages',
  'rules_alone',
  'rules_ask',
  'rules_never',
  'indexnow_key',
  'page_groups',
  'tracked_links',
  'own_urls',
] as const;

export const RULE_LIMITS = { lines: 12, chars: 200 };

export type AgentRules = { alone: string[]; ask: string[]; never: string[] };

/** Splits the rules_* entries into lines; a `never` line wins over `alone` and `ask`, and a line in both `alone` and `ask` stays only in `ask`. */
export function agentRules(entries: { key: string; value: string }[]): AgentRules {
  const lines = (key: string) =>
    (entries.find((e) => e.key === key)?.value ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  const has = (list: string[], line: string) =>
    list.some((l) => l.toLowerCase() === line.toLowerCase());
  const never = lines('rules_never');
  const ask = lines('rules_ask').filter((line) => !has(never, line));
  const alone = lines('rules_alone').filter((line) => !has(never, line) && !has(ask, line));
  return { alone, ask, never };
}

export const getSiteContext = async (t: Tenant, domain: string): Promise<ContextEntry[] | null> => {
  const site = await getSite(t, domain);
  if (!site) return null;
  const rows = await t.db
    .select()
    .from(schema.siteContext)
    .where(eq(schema.siteContext.siteId, site.id))
    .orderBy(schema.siteContext.key);
  return rows.map((c) => ({
    key: c.key,
    value: c.value,
    locked: c.locked,
    updated_by: c.updatedBy,
    updated_at: iso(c.updatedAt),
  }));
};

export const setSiteContext = async (
  t: Tenant,
  domain: string,
  key: string,
  value: string,
  by: string,
): Promise<{ entry: ContextEntry } | { error: 'not_found' | 'locked' }> => {
  const site = await getSite(t, domain);
  if (!site) return { error: 'not_found' };
  const now = new Date().toISOString();
  const [row] = await t.db
    .insert(schema.siteContext)
    .values({ siteId: site.id, key, value, updatedBy: by, updatedAt: now })
    .onConflictDoUpdate({
      target: [schema.siteContext.siteId, schema.siteContext.key],
      set: { value: sql`excluded.value`, updatedBy: by, updatedAt: now },
      setWhere: sql`not ${schema.siteContext.locked}`,
    })
    .returning();
  if (!row) return { error: 'locked' };
  return {
    entry: {
      key: row.key,
      value: row.value,
      locked: row.locked,
      updated_by: row.updatedBy,
      updated_at: iso(row.updatedAt),
    },
  };
};
