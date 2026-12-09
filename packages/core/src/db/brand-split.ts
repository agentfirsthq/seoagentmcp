import type { Period } from '@seoagentmcp/contracts';
import { sql } from 'drizzle-orm';
import { type BrandSplit, splitBrandQueries } from '../brand-split.ts';
import { siteRef } from './ai-answers.ts';
import { rows } from './report.ts';
import type { Tenant } from './tenant.ts';

export async function brandSplit(
  t: Tenant,
  domain: string,
  cur: Period,
  prev: Period,
): Promise<BrandSplit | null> {
  const site = await siteRef(t, domain);
  if (!site) return null;
  const inCur = sql`date between ${cur.from} and ${cur.to}`;
  const inPrev = sql`date between ${prev.from} and ${prev.to}`;
  const list = await rows<{ query: string; clicks: number; impressions: number; prev: number }>(
    t,
    sql`select query,
        sum(case when ${inCur} then clicks else 0 end) clicks,
        sum(case when ${inCur} then impressions else 0 end) impressions,
        sum(case when ${inPrev} then clicks else 0 end) prev
      from gsc_daily where site_id = ${site.id} and (${inCur} or ${inPrev})
      group by query`,
  );
  return splitBrandQueries(list, site.profile.terms);
}
