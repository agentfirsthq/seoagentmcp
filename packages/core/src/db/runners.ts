import { schema } from '@seoagentmcp/db';
import { eq, sql } from 'drizzle-orm';
import { ownedSites, type Tenant } from './tenant.ts';

export type Runner = {
  domain: string;
  url: string;
  token: string | null;
  lastDispatchAt: string | null;
  lastError: string | null;
};

export async function listRunners(t: Tenant): Promise<Runner[]> {
  const r = schema.runners;
  return t.db
    .select({
      domain: schema.sites.domain,
      url: r.url,
      token: r.token,
      lastDispatchAt: r.lastDispatchAt,
      lastError: r.lastError,
    })
    .from(r)
    .innerJoin(schema.sites, eq(schema.sites.id, r.siteId))
    .where(sql`${r.siteId} in ${ownedSites(t)}`)
    .orderBy(schema.sites.domain);
}

export async function saveRunner(
  t: Tenant,
  domain: string,
  runner: { url: string; token: string | null },
): Promise<boolean> {
  const [site] = await t.db
    .select({ id: schema.sites.id })
    .from(schema.sites)
    .where(eq(schema.sites.domain, domain));
  if (!site) return false;
  const r = schema.runners;
  await t.db
    .insert(r)
    .values({ siteId: site.id, ...runner })
    .onConflictDoUpdate({ target: r.siteId, set: { ...runner, lastError: null } });
  return true;
}

export async function deleteRunner(t: Tenant, domain: string) {
  await t.db
    .delete(schema.runners)
    .where(sql`${schema.runners.siteId} in ${ownedSites(t, domain)}`);
}

export async function markDispatched(t: Tenant, domain: string, error: string | null, at: Date) {
  await t.db
    .update(schema.runners)
    .set({ lastDispatchAt: at.toISOString(), lastError: error })
    .where(sql`${schema.runners.siteId} in ${ownedSites(t, domain)}`);
}
