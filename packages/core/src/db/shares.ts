import { type Share, SharedDashboard } from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { and, desc, eq, isNotNull, lt } from 'drizzle-orm';
import { getDashboard } from './dashboards.ts';
import { hashKey } from './keys.ts';
import type { Tenant } from './tenant.ts';

const DAY_MS = 86_400_000;

export const newShareToken = () =>
  [...crypto.getRandomValues(new Uint8Array(24))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

export const shareExpiry = (days: number | null, from: Date) =>
  days === null ? null : new Date(from.getTime() + days * DAY_MS).toISOString();

/** A missing row is a revoked or unknown token. */
export const shareLive = (row: { expiresAt: string | null } | undefined, at: Date) =>
  row !== undefined && (row.expiresAt === null || row.expiresAt > at.toISOString());

export type NewShare = { id: string; token: string; expires_at: string | null };

/** Only a dashboard of one site can be shared: a link never carries more than that site's data. */
export async function createShare(
  t: Tenant,
  dashboardId: string,
  days: number | null,
  at = new Date(),
): Promise<NewShare | 'not_found' | 'all_sites'> {
  const dash = await getDashboard(t, dashboardId);
  if (!dash) return 'not_found';
  if (!dash.site) return 'all_sites';
  const [site] = await t.db
    .select({ id: schema.sites.id })
    .from(schema.sites)
    .where(eq(schema.sites.domain, dash.site));
  if (!site) return 'not_found';
  const s = schema.dashboardShares;
  await t.db.delete(s).where(and(isNotNull(s.expiresAt), lt(s.expiresAt, at.toISOString())));
  const token = newShareToken();
  const expires_at = shareExpiry(days, at);
  const [row] = await t.db
    .insert(s)
    .values({
      dashboardId,
      siteId: site.id,
      tokenHash: await hashKey(token),
      expiresAt: expires_at,
    })
    .returning({ id: s.id });
  return { id: row?.id ?? '', token, expires_at };
}

export async function listShares(
  t: Tenant,
  dashboardId: string,
  at = new Date(),
): Promise<Share[]> {
  const s = schema.dashboardShares;
  const rows = await t.db
    .select({ id: s.id, created_at: s.createdAt, expires_at: s.expiresAt })
    .from(s)
    .where(eq(s.dashboardId, dashboardId))
    .orderBy(desc(s.createdAt));
  return rows.filter((r) => shareLive({ expiresAt: r.expires_at }, at));
}

export async function revokeShare(t: Tenant, dashboardId: string, id: string): Promise<boolean> {
  const s = schema.dashboardShares;
  const gone = await t.db
    .delete(s)
    .where(and(eq(s.id, id), eq(s.dashboardId, dashboardId)))
    .returning({ id: s.id });
  return gone.length > 0;
}

/**
 * The public view of the dashboard behind a token, or null for an unknown, revoked or expired one,
 * or one whose site changed since the link was made.
 */
export async function resolveShare(
  t: Tenant,
  token: string,
  at = new Date(),
): Promise<(SharedDashboard & { site: string }) | null> {
  const s = schema.dashboardShares;
  const [row] = await t.db
    .select({ dashboardId: s.dashboardId, expiresAt: s.expiresAt, pinned: schema.sites.domain })
    .from(s)
    .innerJoin(schema.sites, eq(schema.sites.id, s.siteId))
    .where(eq(s.tokenHash, await hashKey(token)));
  if (!row || !shareLive(row, at)) return null;
  const dash = await getDashboard(t, row.dashboardId);
  if (!dash || dash.site !== row.pinned) return null;
  return { ...SharedDashboard.parse(dash), site: row.pinned };
}
