import { type SQL, sql } from 'drizzle-orm';
import { analyticsSource } from './behavior.ts';
import { dataWindow, rows } from './report.ts';
import { owned, type Tenant } from './tenant.ts';

type Row = { key: string; category: string | null; cur: number; prev: number };

/**
 * AI assistants on one page over the data window: referral sessions per assistant (with the
 * previous 28 days) and crawler fetches per bot. Each is null while the site has no rows from
 * its source, so "not connected" never reads as zero.
 */
export async function getPageAi(t: Tenant, domain: string, path: string) {
  const w = await dataWindow(t);
  const grouped = (table: string, key: string, value: string, extra: string, f: SQL) => {
    const [g, k, v, x] = [table, key, value, extra].map(sql.raw);
    return rows<Row>(
      t,
      sql`select ${k} key, ${x} category,
          sum(case when g.date >= ${w.cur.from} and g.path = ${path} then ${v} else 0 end) cur,
          sum(case when g.date < ${w.cur.from} and g.path = ${path} then ${v} else 0 end) prev
        from ${g} g join sites on sites.id = g.site_id
        where ${owned(t, domain)} and g.date between ${w.prev.from} and ${w.cur.to} and ${f}
        group by 1, 2 order by cur desc, key`,
    );
  };
  const [refs, bots, sources] = await Promise.all([
    grouped(
      'referrer_daily',
      'g.ai_assistant',
      'g.sessions',
      'null',
      sql`g.ai_assistant is not null and ${analyticsSource(w.cur.from)}`,
    ),
    grouped('ai_crawler_daily', 'g.bot', 'g.requests', 'g.category', sql`1`),
    rows<{ referrers: number; crawlers: number }>(
      t,
      sql`select
          (select count(*) from referrer_daily g join sites on sites.id = g.site_id
            where ${owned(t, domain)} and g.date between ${w.cur.from} and ${w.cur.to}) referrers,
          (select count(*) from ai_crawler_daily g join sites on sites.id = g.site_id
            where ${owned(t, domain)} and g.date between ${w.cur.from} and ${w.cur.to}) crawlers`,
    ),
  ]);
  const has = sources[0] ?? { referrers: 0, crawlers: 0 };
  const sum = (list: Row[], k: 'cur' | 'prev') => list.reduce((n, r) => n + r[k], 0);
  const sessions = sum(refs, 'cur');
  const before = sum(refs, 'prev');
  const fetched = bots.filter((b) => b.cur > 0);
  const byCategory = (c: string) =>
    fetched.filter((b) => b.category === c).reduce((n, b) => n + b.cur, 0);
  return {
    period: w.cur,
    ai_referrals: has.referrers
      ? {
          sessions,
          sessions_delta: before > 0 ? Math.round((sessions / before - 1) * 1e4) / 1e4 : null,
          by_assistant: refs
            .filter((r) => r.cur > 0)
            .map((r) => ({ assistant: r.key, sessions: r.cur })),
        }
      : null,
    ai_crawlers: has.crawlers
      ? {
          requests: sum(fetched, 'cur'),
          for_users: byCategory('user'),
          for_search: byCategory('index'),
          for_training: byCategory('training'),
          by_bot: fetched.map((b) => ({ bot: b.key, category: b.category, requests: b.cur })),
        }
      : null,
  };
}
