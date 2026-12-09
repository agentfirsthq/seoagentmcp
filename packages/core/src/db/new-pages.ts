import { sql } from 'drizzle-orm';
import { addDays } from '../dates.ts';
import {
  type Checkpoint,
  contentFunnel,
  NEW_PAGE,
  type NewPageRow,
  newPageMilestones,
} from '../new-page.ts';
import { normalizePath } from '../normalize-path.ts';
import { dataWindow, rows } from './report.ts';
import { owned, type Tenant } from './tenant.ts';

export type ShippedPage = NewPageRow & {
  domain: string;
  siteId: string;
  queries: string[];
  gain: number | null;
};

// D1 binds at most 100 parameters per statement and a query group has no size limit.
const inList = (list: string[]) => sql`(select value from json_each(${JSON.stringify(list)}))`;

const groupQueries = (facts: { label: string; value: string }[]) =>
  (facts.find((f) => f.label === 'Queries')?.value ?? '')
    .split('; ')
    .map((q) => q.replace(/ \([^)]*\)$/, '').trim())
    .filter(Boolean);

/** Pages created by shipped missing_page tasks, with their milestones up to the last data day. */
export async function shippedNewPages(t: Tenant, domain?: string) {
  const { cur } = await dataWindow(t);
  const lastDay = cur.to;
  const shipped = await rows<{
    site_id: string;
    domain: string;
    key: string;
    facts: string;
    paths: string;
    date: string;
    gain: number | null;
  }>(
    t,
    sql`select k.site_id, sites.domain, k.key, k.facts, c.paths, c.date, k.gain from tasks k
      join sites on sites.id = k.site_id join changes c on c.id = k.change_id
      where ${owned(t, domain)} and k.key like 'missing_page:%'
        and k.status in ('measuring', 'done') and c.date <= ${lastDay}
      order by c.date`,
  );
  const pages: ShippedPage[] = [];
  for (const k of shipped) {
    const keyPath = k.key.slice(`missing_page:${k.domain}`.length);
    const paths = (JSON.parse(k.paths) as string[]).map(normalizePath);
    const path = paths.includes(keyPath) ? keyPath : (paths[0] ?? keyPath);
    const queries = groupQueries(JSON.parse(k.facts));
    const [first] = await rows<{
      idx: string | null;
      impr: string | null;
      click: string | null;
    }>(
      t,
      sql`select
          (select min(date) from index_status where site_id = ${k.site_id} and path = ${path}
            and verdict = 'PASS' and date >= ${k.date}
            and (google_canonical is null or google_canonical = user_canonical)) idx,
          (select min(date) from gsc_page_daily where site_id = ${k.site_id} and path = ${path}
            and impressions > 0 and date >= ${k.date}) impr,
          (select min(date) from gsc_page_daily where site_id = ${k.site_id} and path = ${path}
            and clicks > 0 and date >= ${k.date}) click`,
    );
    const checkpoints: Partial<Record<number, Checkpoint>> = {};
    for (const day of NEW_PAGE.checkpoints) {
      const end = addDays(k.date, day - 1);
      if (end > lastDay || !queries.length) continue;
      const [c] = await rows<Checkpoint>(
        t,
        sql`select coalesce(sum(clicks), 0) clicks, coalesce(sum(impressions), 0) impressions,
            coalesce(sum(position * impressions), 0) posw
          from gsc_daily where site_id = ${k.site_id} and path = ${path}
            and date between ${k.date} and ${end} and query in ${inList(queries)}`,
      );
      if (c) checkpoints[day] = c;
    }
    pages.push({
      domain: k.domain,
      siteId: k.site_id,
      path,
      deployed: k.date,
      indexed: first?.idx ?? null,
      firstImpression: first?.impr ?? null,
      firstClick: first?.click ?? null,
      checkpoints,
      queries,
      gain: k.gain,
    });
  }
  return { pages, lastDay };
}

/** Average position of each query over the current window, on any page of the site. */
export async function queryPositions(t: Tenant, siteId: string, queries: string[]) {
  if (!queries.length) return new Map<string, number>();
  const { cur } = await dataWindow(t);
  const found = await rows<{ query: string; position: number }>(
    t,
    sql`select query, sum(position * impressions) / sum(impressions) position from gsc_daily
      where site_id = ${siteId} and date between ${cur.from} and ${cur.to} and query in ${inList(queries)}
      group by 1 having sum(impressions) > 0`,
  );
  return new Map(found.map((r) => [r.query, r.position]));
}

export async function newPagesReport(t: Tenant, domain?: string) {
  const { pages, lastDay } = await shippedNewPages(t, domain);
  return { funnel: contentFunnel(pages, lastDay), ...newPageMilestones(pages) };
}
