import { type SQL, sql } from 'drizzle-orm';
import { GOOGLE_AI } from '../collectors/gsc.ts';
import { analyticsSource } from './behavior.ts';
import { dataWindow, rows } from './report.ts';
import { owned, type Tenant } from './tenant.ts';

type Row = { key: string; category: string | null; cur: number; prev: number };

/**
 * AI assistants on one page over the data window: referral sessions per assistant (with the
 * previous 28 days), crawler fetches per bot, and Google AI Overviews and AI Mode clicks. Each is
 * null while the site has no rows from its source, so "not connected" never reads as zero.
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
  const [refs, bots, sources, [google]] = await Promise.all([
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
    rows<{ stored: number; clicks: number; impressions: number; prev: number }>(
      t,
      sql`select count(*) stored,
          coalesce(sum(case when g.path = ${path} and g.date >= ${w.cur.from} and g.date <= ${w.cur.to} then g.clicks end), 0) clicks,
          coalesce(sum(case when g.path = ${path} and g.date >= ${w.cur.from} and g.date <= ${w.cur.to} then g.impressions end), 0) impressions,
          sum(case when g.path = ${path} and g.date >= ${w.prev.from} and g.date < ${w.cur.from} then g.clicks end) prev
        from gsc_appearance_daily g join sites on sites.id = g.site_id
        where ${owned(t, domain)} and g.appearance = ${GOOGLE_AI}`,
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
    google_ai: google?.stored
      ? {
          clicks: google.clicks,
          impressions: google.impressions,
          clicks_delta: google.prev
            ? Math.round((google.clicks / google.prev - 1) * 1e4) / 1e4
            : null,
        }
      : null,
  };
}

/** AI referral sessions for the whole site by landing page and assistant; null while no analytics rows. */
export async function getAiVisits(t: Tenant, domain: string) {
  const w = await dataWindow(t);
  const list = await rows<{ path: string; assistant: string; cur: number; prev: number }>(
    t,
    sql`select g.path path, g.ai_assistant assistant,
        sum(case when g.date >= ${w.cur.from} then g.sessions else 0 end) cur,
        sum(case when g.date < ${w.cur.from} then g.sessions else 0 end) prev
      from referrer_daily g join sites on sites.id = g.site_id
      where ${owned(t, domain)} and g.date between ${w.prev.from} and ${w.cur.to}
        and g.ai_assistant is not null and ${analyticsSource(w.cur.from)}
      group by 1, 2`,
  );
  const [has] = await rows<{ n: number }>(
    t,
    sql`select count(*) n from referrer_daily g join sites on sites.id = g.site_id
      where ${owned(t, domain)} and g.date between ${w.cur.from} and ${w.cur.to}`,
  );
  if (!has?.n) return null;
  const total = (k: 'cur' | 'prev', key: 'path' | 'assistant') => {
    const m = new Map<string, number>();
    for (const r of list) m.set(r[key], (m.get(r[key]) ?? 0) + r[k]);
    return [...m].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const sessions = list.reduce((n, r) => n + r.cur, 0);
  const before = list.reduce((n, r) => n + r.prev, 0);
  return {
    period: w.cur,
    sessions,
    sessions_delta: before > 0 ? Math.round((sessions / before - 1) * 1e4) / 1e4 : null,
    by_assistant: total('cur', 'assistant').map(([assistant, n]) => ({ assistant, sessions: n })),
    pages: total('cur', 'path')
      .slice(0, 10)
      .map(([path, n]) => ({ path, sessions: n })),
  };
}
