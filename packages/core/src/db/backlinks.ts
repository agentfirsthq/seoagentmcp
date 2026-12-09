import { schema } from '@seoagentmcp/db';
import { and, eq, sql } from 'drizzle-orm';
import { BACKLINKS, linkTo } from '../backlinks.ts';
import { readText } from '../http-body.ts';
import { publicFetch } from '../public-url.ts';
import { hostOf } from '../referrer.ts';
import { CRAWLER_UA } from '../sitemap.ts';
import { getSite } from './entities.ts';
import { rows } from './report.ts';
import { ownedSites, type Tenant } from './tenant.ts';

export type BacklinkStatus = 'proposed' | 'submitted' | 'live' | 'skipped' | 'rejected';
export type BacklinkInput = {
  host: string;
  url?: string | null | undefined;
  rivals?: string[] | undefined;
  status?: BacklinkStatus | undefined;
  note?: string | null | undefined;
  linkUrl?: string | null | undefined;
};

const b = schema.backlinks;

export async function listBacklinks(t: Tenant, domain: string, status?: BacklinkStatus) {
  const site = await getSite(t, domain);
  if (!site) return null;
  return t.db
    .select()
    .from(b)
    .where(and(eq(b.siteId, site.id), status ? eq(b.status, status) : undefined))
    .orderBy(sql`json_array_length(${b.rivals}) desc`, b.host)
    .limit(200);
}

/** Adds a host to the ledger or updates the fields given; the host is the key. */
export async function saveBacklink(t: Tenant, domain: string, input: BacklinkInput) {
  const site = await getSite(t, domain);
  if (!site) return null;
  const host = hostOf(input.host);
  const fields = Object.fromEntries(
    Object.entries({
      url: input.url,
      rivals: input.rivals,
      status: input.status,
      note: input.note,
      linkUrl: input.linkUrl,
    }).filter(([, v]) => v !== undefined),
  );
  const [row] = await t.db
    .insert(b)
    .values({ siteId: site.id, host, ...fields })
    .onConflictDoUpdate({
      target: [b.siteId, b.host],
      set: { ...fields, updatedAt: new Date().toISOString() },
    })
    .returning();
  return row;
}

/** Weekly: re-reads each page that should carry the site's link and records whether it still does. */
export async function checkBacklinks(t: Tenant, fetcher: typeof fetch = fetch, now = new Date()) {
  const due = await rows<{ id: string; link_url: string; domain: string }>(
    t,
    sql`select b.id, b.link_url, s.domain from backlinks b join sites s on s.id = b.site_id
      where b.site_id in ${ownedSites(t)} and b.status in ('submitted', 'live') and b.link_url is not null
        and (b.checked_at is null or b.checked_at < ${new Date(now.getTime() - BACKLINKS.checkEveryDays * 86_400_000).toISOString()})
      order by b.checked_at nulls first limit ${BACKLINKS.perRun}`,
  );
  let lost = 0;
  for (const row of due) {
    const got = await publicFetch(
      row.link_url,
      { headers: { 'user-agent': CRAWLER_UA } },
      fetcher,
      5,
    ).catch(() => null);
    const html = got ? await readText(got.res, BACKLINKS.pageBytes) : null;
    const set: Partial<typeof b.$inferInsert> = { checkedAt: now.toISOString() };
    if (html !== null) {
      set.live = linkTo(html, got?.url ?? row.link_url, row.domain) !== null;
      if (set.live) set.status = 'live';
      else lost++;
    }
    await t.db.update(b).set(set).where(eq(b.id, row.id));
  }
  return { checked: due.length, lost };
}
