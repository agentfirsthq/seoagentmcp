import { schema } from '@seoagentmcp/db';
import { and, eq, sql } from 'drizzle-orm';
import { addDays, mondayOf, toIsoDate } from '../dates.ts';
import type { DigestInput, DigestItem, DigestSite } from '../digest.ts';
import { metricName } from '../verdict.ts';
import { pctText } from './changes.ts';
import { NO_CAUSE } from './drop-alerts.ts';
import { chunks } from './import.ts';
import { OWNER_PLACEHOLDER } from './install.ts';
import { groupScoreboard } from './page-groups.ts';
import { comparePeriods, dataWindow, periodSpike, rows } from './report.ts';
import { ownedSites, type Tenant } from './tenant.ts';

// Events are what the owner hears about: Telegram gets each one as it is first recorded, the
// weekly digest lists the week's. One event per object per week, so a lingering alert is not news.
export type ChannelKind = 'email' | 'telegram';
export type ChannelSettings = typeof schema.notificationChannels.$inferSelect.settings;
export type Channel = typeof schema.notificationChannels.$inferSelect;

const LOUD_Z = 2;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
export const randomToken = () => crypto.randomUUID().replaceAll('-', '');

type Candidate = {
  siteId: string;
  domain: string;
  kind: 'alert' | 'verdict' | 'source_broken';
  objectKey: string;
  week: string;
  title: string;
  detail: string;
};

export async function candidates(t: Tenant): Promise<Candidate[]> {
  const since = daysAgo(7);
  const thisWeek = mondayOf(toIsoDate(new Date()));
  const [alerts, hurt, broken] = await Promise.all([
    rows<{
      id: string;
      site_id: string;
      domain: string;
      kind: string;
      detail: string;
      cause: string | null;
      sent_at: string;
    }>(
      t,
      sql`select a.id, a.site_id, s.domain, a.kind, a.detail, a.cause, a.sent_at from alerts a
        join sites s on s.id = a.site_id
        where a.site_id in ${ownedSites(t)} and a.sent_at >= ${since}
          and a.kind in ('drop', 'index') and (a.z is null or abs(a.z) >= ${LOUD_Z})`,
    ),
    rows<{
      id: string;
      site_id: string;
      domain: string;
      title: string;
      metric: string;
      pct: number;
      decided_at: string;
    }>(
      t,
      sql`select c.id, c.site_id, s.domain, c.title, v.metric, v.pct, v.decided_at from verdicts v
        join changes c on c.id = v.change_id join sites s on s.id = c.site_id
        where c.site_id in ${ownedSites(t)} and v.outcome = 'hurt' and v.decided_at >= ${since}`,
    ),
    rows<{
      id: string;
      site_id: string;
      domain: string;
      kind: string;
      status: string;
      last_error: string | null;
    }>(
      t,
      sql`select src.id, src.site_id, s.domain, src.kind, src.status, src.last_error from sources src
        join sites s on s.id = src.site_id
        where src.site_id in ${ownedSites(t)} and src.status in ('broken', 'revoked')`,
    ),
  ]);
  return [
    ...alerts.map((a) => ({
      siteId: a.site_id,
      domain: a.domain,
      kind: 'alert' as const,
      objectKey: a.id,
      week: mondayOf(a.sent_at.slice(0, 10)),
      title: a.detail.startsWith(a.domain)
        ? a.detail.slice(a.domain.length).replace(/^[:\s]+/, '')
        : a.detail,
      detail: a.cause && a.cause !== NO_CAUSE ? `Likely: ${a.cause}` : '',
    })),
    ...hurt.map((v) => ({
      siteId: v.site_id,
      domain: v.domain,
      kind: 'verdict' as const,
      objectKey: v.id,
      week: mondayOf(v.decided_at.slice(0, 10)),
      title: `“${v.title}” hurt ${metricName(v.metric)} ${pctText(v.pct, v.metric)}`,
      detail: 'Consider reverting it.',
    })),
    ...broken.map((s) => ({
      siteId: s.site_id,
      domain: s.domain,
      kind: 'source_broken' as const,
      objectKey: s.id,
      week: thisWeek,
      title: `${s.kind} source is ${s.status}`,
      detail: s.last_error ?? '',
    })),
  ];
}

/** Records this week's events and returns only the ones not recorded before. */
export async function recordEvents(t: Tenant): Promise<(DigestItem & { kind: string })[]> {
  const found = await candidates(t);
  const domains = new Map(found.map((c) => [c.siteId, c.domain]));
  const values = found.map(({ siteId, kind, objectKey, week, title, detail }) => ({
    siteId,
    kind,
    objectKey,
    week,
    payload: { title, detail },
  }));
  const fresh: (DigestItem & { kind: string })[] = [];
  for (const part of chunks(schema.events, values)) {
    const added = await t.db.insert(schema.events).values(part).onConflictDoNothing().returning({
      siteId: schema.events.siteId,
      kind: schema.events.kind,
      payload: schema.events.payload,
    });
    for (const e of added)
      fresh.push({ site: domains.get(e.siteId) ?? '', kind: e.kind, ...e.payload });
  }
  return fresh;
}

export async function digestData(
  t: Tenant,
  links: { appUrl: string | null; unsubscribeUrl: string | null },
): Promise<DigestInput> {
  const { cur } = await dataWindow(t);
  const period = { from: addDays(cur.to, -6), to: cur.to };
  const compare = { from: addDays(cur.to, -13), to: addDays(cur.to, -7) };
  const since = daysAgo(7);
  const [domains, moves, items, waiting, agent, prs] = await Promise.all([
    rows<{ domain: string }>(
      t,
      sql`select domain from sites where id in ${ownedSites(t)} and status = 'active' order by domain`,
    ),
    rows<{ domain: string; path: string; clicks: number; before: number }>(
      t,
      sql`select domain, path, clicks, before from (
          select s.domain, p.path,
            sum(case when p.date >= ${period.from} then p.clicks else 0 end) clicks,
            sum(case when p.date <= ${compare.to} then p.clicks else 0 end) before,
            row_number() over (partition by s.domain order by abs(
              sum(case when p.date >= ${period.from} then p.clicks else 0 end) -
              sum(case when p.date <= ${compare.to} then p.clicks else 0 end)) desc) n
          from gsc_page_daily p join sites s on s.id = p.site_id
          where p.site_id in ${ownedSites(t)} and p.date between ${compare.from} and ${period.to}
          group by s.domain, p.path)
        where n <= 3 and clicks <> before`,
    ),
    rows<{ domain: string; payload: string }>(
      t,
      sql`select s.domain, e.payload from events e join sites s on s.id = e.site_id
        where e.site_id in ${ownedSites(t)} and e.created_at >= ${since} order by e.created_at`,
    ),
    rows<{ domain: string; id: number; title: string; gain: number | null }>(
      t,
      sql`select s.domain, k.id, k.title, k.gain from tasks k join sites s on s.id = k.site_id
        where k.site_id in ${ownedSites(t)} and k.status = 'new'
        order by k.gain desc nulls last limit 3`,
    ),
    rows<{ changes: number; helped: number; no_effect: number; hurt: number }>(
      t,
      sql`select
          (select count(*) from changes where site_id in ${ownedSites(t)}
            and source = 'agent' and pending = 0 and created_at >= ${since}) changes,
          count(*) filter (where v.outcome = 'helped') helped,
          count(*) filter (where v.outcome = 'no_effect') no_effect,
          count(*) filter (where v.outcome = 'hurt') hurt
        from verdicts v join changes c on c.id = v.change_id
        where c.site_id in ${ownedSites(t)} and v.decided_at >= ${since}`,
    ),
    rows<{ domain: string; pr: number; title: string }>(
      t,
      sql`select s.domain, c.pr, c.title from changes c join sites s on s.id = c.site_id
        where c.site_id in ${ownedSites(t)} and c.pending = 1 and c.pr is not null
        order by c.created_at`,
    ),
  ]);
  const sites: DigestSite[] = await Promise.all(
    domains.map(async ({ domain }) => ({
      site: domain,
      ...(await comparePeriods(t, domain, period, compare)),
      spike: await periodSpike(t, domain, period, compare),
      groups: (await groupScoreboard(t, domain, period, compare)) ?? [],
      moves: moves
        .filter((m) => m.domain === domain)
        .map(({ path, clicks, before }) => ({ path, clicks, before })),
    })),
  );
  const a = agent[0];
  return {
    period,
    compare,
    sites,
    items: items.map((e) => ({
      site: e.domain,
      ...(JSON.parse(e.payload) as { title: string; detail: string }),
    })),
    waiting: waiting.map((w) => ({
      site: w.domain,
      id: `T-${w.id}`,
      title: w.title,
      gain: w.gain,
    })),
    agent: {
      changes: a?.changes ?? 0,
      helped: a?.helped ?? 0,
      noEffect: a?.no_effect ?? 0,
      hurt: a?.hurt ?? 0,
      prs: prs.map((p) => ({ site: p.domain, pr: p.pr, title: p.title })),
    },
    ...links,
  };
}

const owner = async (t: Tenant) =>
  (
    await t.db
      .select({ id: schema.users.id, email: schema.users.email })
      .from(schema.users)
      .orderBy(schema.users.createdAt)
      .limit(1)
  )[0] ?? null;

export async function getChannels(t: Tenant): Promise<Partial<Record<ChannelKind, Channel>>> {
  const all = await t.db.select().from(schema.notificationChannels);
  return Object.fromEntries(all.map((c) => [c.kind, c]));
}

/** The owner's channel of `kind`, created on first use; the email one starts on, sent to the owner. */
export async function ensureChannel(t: Tenant, kind: ChannelKind): Promise<Channel | null> {
  const user = await owner(t);
  if (!user) return null;
  const c = schema.notificationChannels;
  const [row] = await t.db
    .insert(c)
    .values({
      userId: user.id,
      kind,
      target: kind === 'email' && user.email !== OWNER_PLACEHOLDER ? user.email : null,
      settings: kind === 'email' ? { tz: 'UTC', unsubscribe: randomToken() } : {},
    })
    .onConflictDoUpdate({ target: [c.userId, c.kind], set: { kind } })
    .returning();
  return row ?? null;
}

export async function updateChannel(
  t: Tenant,
  id: string,
  patch: { target?: string | null; settings?: ChannelSettings; verifiedAt?: string | null },
) {
  await t.db
    .update(schema.notificationChannels)
    .set(patch)
    .where(eq(schema.notificationChannels.id, id));
}

/** Turns the email digest off for whoever holds the link; true when the token matched. */
export async function unsubscribe(t: Tenant, token: string): Promise<boolean> {
  const c = schema.notificationChannels;
  const done = await t.db
    .update(c)
    .set({ settings: sql`json_set(${c.settings}, '$.off', json('true'))` })
    .where(and(eq(c.kind, 'email'), sql`json_extract(${c.settings}, '$.unsubscribe') = ${token}`))
    .returning({ id: c.id });
  return done.length > 0;
}
