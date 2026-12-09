import { Dashboard } from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { desc, eq, isNull, or, sql } from 'drizzle-orm';
import { ownedSites, type Tenant } from './tenant.ts';

const select = (t: Tenant) => {
  const d = schema.dashboards;
  return t.db
    .select({
      id: d.id,
      title: d.title,
      site: schema.sites.domain,
      created_by: d.createdBy,
      prompt: d.prompt,
      widgets: d.widgets,
      created_at: d.createdAt,
      updated_at: d.updatedAt,
    })
    .from(d)
    .leftJoin(schema.sites, eq(schema.sites.id, d.siteId))
    .$dynamic();
};

const visible = (t: Tenant) =>
  or(isNull(schema.dashboards.siteId), sql`${schema.dashboards.siteId} in ${ownedSites(t)}`);

export async function listDashboards(t: Tenant): Promise<Dashboard[]> {
  const rows = await select(t).where(visible(t)).orderBy(desc(schema.dashboards.updatedAt));
  return Dashboard.array().parse(rows);
}

export async function getDashboard(t: Tenant, id: string): Promise<Dashboard | null> {
  const [row] = await select(t).where(sql`${eq(schema.dashboards.id, id)} and (${visible(t)})`);
  return row ? Dashboard.parse(row) : null;
}

/** Creates or replaces a dashboard by id; a dashboard of an unknown site is refused. */
export async function saveDashboard(t: Tenant, d: Dashboard): Promise<boolean> {
  let siteId: string | null = null;
  if (d.site) {
    const [site] = await t.db
      .select({ id: schema.sites.id })
      .from(schema.sites)
      .where(eq(schema.sites.domain, d.site));
    if (!site) return false;
    siteId = site.id;
  }
  const row = {
    siteId,
    title: d.title,
    prompt: d.prompt,
    widgets: d.widgets,
    createdBy: d.created_by,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
  };
  await t.db
    .insert(schema.dashboards)
    .values({ id: d.id, ...row })
    .onConflictDoUpdate({ target: schema.dashboards.id, set: row });
  return true;
}

export async function deleteDashboard(t: Tenant, id: string): Promise<boolean> {
  const gone = await t.db
    .delete(schema.dashboards)
    .where(sql`${eq(schema.dashboards.id, id)} and (${visible(t)})`)
    .returning({ id: schema.dashboards.id });
  return gone.length > 0;
}
