import { tuningFor } from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { ALERT_LIMITS, weeklyDrop } from '../alerts.ts';
import { addDays, eachDay, mondayOf } from '../dates.ts';
import { SPIKE_CAUSE } from '../spike.ts';
import { rows } from './report.ts';
import { readTuning } from './settings.ts';
import { ownedSites, type Tenant } from './tenant.ts';

type Series = { path: string | null; rows: { date: string; clicks: number }[] };
type Hit = { path: string | null; z: number; pct: number; week: number; normal: number };

export function dropAlerts(series: Series[], days: string[], limits = ALERT_LIMITS): Hit[] {
  const out: Hit[] = [];
  for (const s of series) {
    const byDate = new Map(s.rows.map((r) => [r.date, r.clicks]));
    const hit = weeklyDrop(
      days.map((d) => byDate.get(d) ?? 0),
      limits,
    );
    if (hit) out.push({ path: s.path, ...hit });
  }
  return out;
}

// One alert per object per week: the key pins it to the Monday of the last data day.
export async function writeDropAlerts(t: Tenant): Promise<number> {
  const sites = await rows<{ id: string; domain: string; last: string | null }>(
    t,
    sql`select s.id, s.domain, (select max(d.date) from gsc_site_daily d
          where d.site_id = s.id and d.final = 1) last
        from sites s where s.id in ${ownedSites(t)}`,
  );
  const at = new Date().toISOString();
  const tuning = await readTuning(t);
  const batch: BatchItem<'sqlite'>[] = [];
  for (const site of sites) {
    if (!site.last) continue;
    const { alerts } = tuningFor(tuning, site.domain);
    const days = eachDay(addDays(site.last, -34), site.last);
    const [daily, pages] = await Promise.all([
      rows<{ date: string; clicks: number }>(
        t,
        sql`select date, clicks from gsc_site_daily
            where site_id = ${site.id} and final = 1 and date between ${days[0]} and ${site.last}`,
      ),
      rows<{ path: string; date: string; clicks: number }>(
        t,
        sql`select path, date, clicks from gsc_page_daily
            where site_id = ${site.id} and final = 1 and date between ${days[0]} and ${site.last}
              and path in (select path from gsc_page_daily
                where site_id = ${site.id} and final = 1 and date between ${days[0]} and ${site.last}
                group by path having sum(clicks) >= ${alerts.page_min_clicks}
                order by sum(clicks) desc limit ${alerts.pages_watched})`,
      ),
    ]);
    const byPath = new Map<string, { date: string; clicks: number }[]>();
    for (const p of pages) {
      const list = byPath.get(p.path);
      if (list) list.push({ date: p.date, clicks: p.clicks });
      else byPath.set(p.path, [{ date: p.date, clicks: p.clicks }]);
    }
    const series: Series[] = [
      { path: null, rows: daily },
      ...[...byPath].map(([path, pageRows]) => ({ path, rows: pageRows })),
    ];
    const limits = { ...ALERT_LIMITS, dropZ: alerts.drop_z, dropMinMean: alerts.min_daily_clicks };
    for (const hit of dropAlerts(series, days, limits))
      batch.push(
        t.db
          .insert(schema.alerts)
          .values({
            siteId: site.id,
            key: `drop:${hit.path ?? 'site'}:${mondayOf(site.last)}`,
            kind: 'drop',
            metric: 'clicks',
            z: Math.round(hit.z * 100) / 100,
            detail: `${site.domain}${hit.path ?? ''} clicks ${Math.round(hit.pct * 100)}% vs prior 4 weeks: ${hit.week.toFixed(1)}/day, normally ${hit.normal.toFixed(1)}/day`,
            sentAt: at,
          })
          .onConflictDoNothing(),
      );
  }
  const [first, ...rest] = batch;
  if (first) await t.db.batch([first, ...rest]);
  return batch.length;
}

export const NO_CAUSE = 'No single cause found';

// The key is `drop:${path ?? 'site'}:${monday}`; the path sits between the first and last colon.
const pathOf = (key: string): string | null => {
  const mid = key.slice('drop:'.length, key.lastIndexOf(':'));
  return mid === 'site' ? null : mid;
};

export async function dropCauses(t: Tenant, since: string, domain?: string) {
  const list = await rows<{ domain: string; key: string; cause: string }>(
    t,
    sql`select s.domain, a.key, a.cause from alerts a join sites s on s.id = a.site_id
        where a.kind = 'drop' and a.cause is not null and a.cause <> ${NO_CAUSE}
          and a.cause not like ${`${SPIKE_CAUSE}%`}
          and a.sent_at >= ${since} and s.id in ${ownedSites(t, domain)}
        order by a.sent_at`,
  );
  return new Map(list.map((a) => [`${a.domain}${pathOf(a.key) ?? ''}`, a.cause]));
}

/** A drop alert waiting for its cause, with the site's last final data day. */
export type AlertToExplain = { id: string; domain: string; path: string | null; last: string };

export async function dropAlertsWithoutCause(t: Tenant, since: string): Promise<AlertToExplain[]> {
  const list = await rows<{ id: string; domain: string; key: string; last: string | null }>(
    t,
    sql`select a.id, s.domain, a.key, (select max(d.date) from gsc_site_daily d
          where d.site_id = s.id and d.final = 1) last
        from alerts a join sites s on s.id = a.site_id
        where a.kind = 'drop' and a.cause is null and a.sent_at >= ${since}
          and s.id in ${ownedSites(t)}`,
  );
  return list.flatMap(({ id, domain, key, last }) =>
    last ? [{ id, domain, path: pathOf(key), last }] : [],
  );
}

export async function saveAlertCause(t: Tenant, id: string, cause: string): Promise<void> {
  await t.db.update(schema.alerts).set({ cause }).where(eq(schema.alerts.id, id));
}
