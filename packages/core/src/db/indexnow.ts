import { schema } from '@seoagentmcp/db';
import { sql } from 'drizzle-orm';
import { INDEXNOW, indexNowUrls, planIndexNow, validIndexNowKey } from '../indexnow.ts';
import type { SitemapPage } from '../sitemap.ts';
import { rows } from './report.ts';
import type { Tenant } from './tenant.ts';

type Site = { id: string; domain: string };

export async function indexNowKey(t: Tenant, siteId: string) {
  const [row] = await rows<{ value: string }>(
    t,
    sql`select value from site_context where site_id = ${siteId} and key = 'indexnow_key'`,
  );
  const key = row?.value.trim() ?? '';
  return validIndexNowKey(key) ? key : null;
}

/** URLs in the sitemap at the previous read: the ones whose last_seen is that read's day. */
export async function previousSitemap(t: Tenant, site: Site, checkedAt: string) {
  const list = await rows<{ url: string; lastmod: string | null }>(
    t,
    sql`select url, lastmod from rival_pages
      where site_id = ${site.id} and domain = ${site.domain} and last_seen = ${checkedAt}`,
  );
  return new Map(list.map((r) => [r.url, r.lastmod]));
}

async function keyServed(domain: string, key: string, fetcher: typeof fetch) {
  try {
    const res = await fetcher(`https://${domain}/${key}.txt`, {
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok && (await res.text()).trim() === key;
  } catch {
    return false;
  }
}

export async function pushIndexNow(
  t: Tenant,
  site: Site,
  previous: Map<string, string | null>,
  pages: SitemapPage[],
  today: string,
  fetcher: typeof fetch = fetch,
) {
  const key = await indexNowKey(t, site.id);
  if (!key) return null;
  const plan = planIndexNow(previous, pages);
  const urls = indexNowUrls(plan);
  const log = (v: { status?: number; error?: string }) =>
    t.db.insert(schema.indexnowPushes).values({
      siteId: site.id,
      date: today,
      urls,
      held: plan.held,
      status: v.status ?? null,
      error: v.error ?? null,
    });
  if (!urls.length) {
    if (plan.held) await log({});
    return plan;
  }
  if (!(await keyServed(site.domain, key, fetcher))) {
    await log({ error: `https://${site.domain}/${key}.txt does not serve the key` });
    return plan;
  }
  try {
    const res = await fetcher(INDEXNOW.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: site.domain,
        key,
        keyLocation: `https://${site.domain}/${key}.txt`,
        urlList: urls,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    await log(res.ok ? { status: res.status } : { status: res.status, error: res.statusText });
  } catch (err) {
    await log({ error: String(err).slice(0, 200) });
  }
  return plan;
}

export async function listIndexNowPushes(t: Tenant, siteId: string, limit = 20) {
  return rows<{
    date: string;
    urls: string;
    held: string | null;
    status: number | null;
    error: string | null;
  }>(
    t,
    sql`select date, urls, held, status, error from indexnow_pushes
      where site_id = ${siteId} order by created_at desc limit ${limit}`,
  );
}
