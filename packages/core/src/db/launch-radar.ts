import { schema } from '@seoagentmcp/db';
import { sql } from 'drizzle-orm';
import { addDays, toIsoDate } from '../dates.ts';
import { readText } from '../http-body.ts';
import { brandOf, feedSignals, hnSignals, type LaunchSignal, RADAR } from '../launch-radar.ts';
import { rows } from './report.ts';
import { rivalDomains } from './rivals.ts';
import { ownedSites, type Tenant } from './tenant.ts';

const MAX_FEED = 2_000_000;

async function get(url: string, fetcher: typeof fetch) {
  const res = await fetcher(url, {
    headers: { 'user-agent': 'seoagentmcp launch radar' },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  return res ? readText(res, MAX_FEED) : null;
}

async function signalsFor(
  rival: string,
  productHunt: string | null,
  since: string,
  fetcher: typeof fetch,
) {
  const after = Math.floor(Date.parse(since) / 1000);
  const hn = new URL(RADAR.hn);
  hn.search = new URLSearchParams({
    query: brandOf(rival),
    tags: 'story',
    numericFilters: `created_at_i>${after}`,
  }).toString();
  const news = new URL(RADAR.news);
  news.search = new URLSearchParams({
    q: `"${brandOf(rival)}" when:${RADAR.days}d`,
    hl: 'en-US',
    gl: 'US',
    ceid: 'US:en',
  }).toString();
  const [hnBody, newsBody] = await Promise.all([get(hn.href, fetcher), get(news.href, fetcher)]);
  const parsed = (body: string | null) => {
    try {
      return body ? JSON.parse(body) : {};
    } catch {
      return {};
    }
  };
  return [
    ...hnSignals(parsed(hnBody), rival),
    ...(productHunt ? feedSignals(productHunt, rival, 'product_hunt', since) : []),
    ...(newsBody ? feedSignals(newsBody, rival, 'news', since) : []),
  ];
}

/** Daily: launches and press of each site's competitors on Hacker News, Product Hunt and Google News. */
export async function collectLaunchSignals(
  t: Tenant,
  fetcher: typeof fetch = fetch,
  today: string = toIsoDate(new Date()),
) {
  const sites = await rows<{ id: string; domain: string }>(
    t,
    sql`select id, domain from sites where status = 'active' and id in ${ownedSites(t)}`,
  );
  const since = addDays(today, -RADAR.days);
  const productHunt = await get(RADAR.productHunt, fetcher);
  let saved = 0;
  for (const site of sites)
    for (const rival of await rivalDomains(t, site)) {
      const found: LaunchSignal[] = await signalsFor(rival, productHunt, since, fetcher);
      if (!found.length) continue;
      const inserted = await t.db
        .insert(schema.launchSignals)
        .values(found.map((s) => ({ siteId: site.id, ...s })))
        .onConflictDoNothing()
        .returning({ id: schema.launchSignals.id });
      saved += inserted.length;
    }
  return saved;
}

export async function listLaunchSignals(t: Tenant, domain: string, days = 30) {
  return rows<LaunchSignal>(
    t,
    sql`select l.rival, l.source, l.title, l.url, l.date, l.score from launch_signals l
      where l.site_id in ${ownedSites(t, domain)} and l.date >= ${addDays(toIsoDate(new Date()), -days)}
      order by l.date desc, l.score desc nulls last limit 100`,
  );
}
