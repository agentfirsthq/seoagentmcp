import type { Alert, Change, Site, Task, Verdict } from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { rows } from './report.ts';
import { owned, ownedSites, type Tenant } from './tenant.ts';

const iso = (t: Date | string) => new Date(t).toISOString();
const firstLine = (text: string) => text.split('\n', 1)[0]?.trim() ?? '';
// Raw SQL returns JSON columns as text and booleans as 0/1.
const json = <T>(text: unknown) => JSON.parse(String(text)) as T;

// Watched and agent edits of one page on one day are one change (page_watch logs title,
// description and H1 as separate rows), represented by the earliest row, which carries the verdicts.
export const representatives = (t: Tenant) => sql`(
  select id, first_value(id) over (
    partition by site_id, date,
      case when pending = 0 and source in ('page_watch', 'agent') and paths <> '[]' then paths else id end
    order by created_at, id) rep
  from changes where site_id in ${ownedSites(t)})`;

export async function listSites(t: Tenant, domain?: string): Promise<Site[]> {
  const { siteHosts, sources, siteContext } = schema;
  const ids = ownedSites(t, domain);
  const [list, hosts, srcs, context] = await Promise.all([
    rows<{
      id: string;
      domain: string;
      display_name: string;
      tags: string;
      is_default: number;
      status: Site['status'];
      created_at: string;
      data_from: string | null;
      data_to: string | null;
    }>(
      t,
      sql`select id, domain, display_name, tags, is_default, status, created_at,
          (select min(date) from gsc_site_daily g where g.site_id = sites.id) data_from,
          (select max(date) from gsc_site_daily g where g.site_id = sites.id and g.final = 1) data_to
        from sites where ${owned(t, domain)} order by is_default desc, domain`,
    ),
    t.db.select().from(siteHosts).where(inArray(siteHosts.siteId, ids)).orderBy(siteHosts.host),
    t.db.select().from(sources).where(inArray(sources.siteId, ids)).orderBy(sources.kind),
    t.db
      .select()
      .from(siteContext)
      .where(inArray(siteContext.siteId, ids))
      .orderBy(siteContext.key),
  ]);
  return list.map((s) => ({
    ...s,
    tags: json<string[]>(s.tags),
    is_default: Boolean(s.is_default),
    created_at: iso(s.created_at),
    hosts: hosts
      .filter((h) => h.siteId === s.id)
      .map((h) => ({ host: h.host, role: h.role as 'seo' | 'analytics' })),
    sources: srcs
      .filter((x) => x.siteId === s.id)
      .map((x) => ({
        kind: x.kind as Site['sources'][number]['kind'],
        status: x.status as Site['sources'][number]['status'],
        external_id: x.kind === 'umami' ? null : x.externalId,
        last_success_at: x.lastSuccessAt && iso(x.lastSuccessAt),
        last_error: x.lastError,
        backfill: null,
      })),
    context: context
      .filter((c) => c.siteId === s.id)
      .map((c) => ({
        key: c.key,
        value: firstLine(c.value),
        locked: c.locked,
        updated_by: c.updatedBy,
        updated_at: iso(c.updatedAt),
      })),
  }));
}

export const getSite = async (t: Tenant, domain: string) => (await listSites(t, domain))[0] ?? null;

export const siteDomains = async (t: Tenant) =>
  (
    await t.db
      .select({ domain: schema.sites.domain })
      .from(schema.sites)
      .where(owned(t))
      .orderBy(desc(schema.sites.isDefault), asc(schema.sites.domain))
  ).map((s) => s.domain);

export async function setSiteStatus(t: Tenant, domain: string, status: 'active' | 'paused') {
  const [row] = await t.db
    .update(schema.sites)
    .set({ status })
    .where(eq(schema.sites.domain, domain))
    .returning({ domain: schema.sites.domain, status: schema.sites.status });
  return row ?? null;
}

export async function listChanges(t: Tenant, domain?: string): Promise<Change[]> {
  const list = await rows<
    Omit<Change, 'site' | 'paths' | 'pending'> & {
      domain: string;
      rep: string;
      paths: string;
      pending: number;
    }
  >(
    t,
    sql`select c.id, sites.domain, c.date, c.title, c.note, c.paths,
        c.source, c."commit", c.created_by, c.pr, c.pending, r.rep,
        (select v.outcome from verdicts v where v.change_id = c.id
          order by v.window_days desc, v.metric <> 'clicks', v.metric limit 1) verdict,
        (select v.metric from verdicts v where v.change_id = c.id
          order by v.window_days desc, v.metric <> 'clicks', v.metric limit 1) verdict_metric
      from changes c join sites on sites.id = c.site_id join ${representatives(t)} r on r.id = c.id
      where ${owned(t, domain)}
      order by c.date desc, c.created_at desc, c.id`,
  );
  const extra = new Map<string, string[]>();
  for (const c of list)
    if (c.id !== c.rep) extra.set(c.rep, [...(extra.get(c.rep) ?? []), c.title]);
  return list
    .filter((c) => c.id === c.rep)
    .map(({ domain: site, rep: _, ...c }) => ({
      ...c,
      paths: json<string[]>(c.paths),
      pending: Boolean(c.pending),
      site,
      note: [c.note, ...(extra.get(c.id) ?? []).reverse()].filter(Boolean).join('\n') || null,
    }));
}

export async function listVerdicts(t: Tenant, domain?: string): Promise<Verdict[]> {
  type Series = 'before' | 'after' | 'expected';
  const list = await rows<
    Omit<Verdict, 'site' | Series> & { domain: string } & Record<Series, string>
  >(
    t,
    sql`select x.id, x.change_id, x.domain, x.metric, x.window_days, x.day, x.before, x.after,
        x.expected, x.pct, x.z, x.outcome, x.decided_at
      from (select v.id, v.change_id, sites.domain, v.metric, v.window_days, v.day, v.pct, v.z,
          v.outcome, v.decided_at, c.date, v.before, v.after, v.expected,
          row_number() over (partition by v.change_id
            order by v.window_days desc, v.metric <> 'clicks', v.metric) rn
        from verdicts v join changes c on c.id = v.change_id join sites on sites.id = c.site_id
        join ${representatives(t)} r on r.id = c.id and r.rep = c.id
        where ${owned(t, domain)}) x
      where x.rn = 1
      order by x.date desc, x.id`,
  );
  return list.map(({ domain: site, ...v }) => ({
    ...v,
    before: json<number[]>(v.before),
    after: json<number[]>(v.after),
    expected: json<number[]>(v.expected),
    site,
    decided_at: v.decided_at && iso(v.decided_at),
  }));
}

export async function listTasks(t: Tenant, domain?: string, id?: number): Promise<Task[]> {
  const list = await rows<
    Omit<Task, 'id' | 'site' | 'facts' | 'evidence' | 'timeline'> & {
      id: number;
      domain: string;
      facts: string;
      evidence: string;
      timeline: string;
    }
  >(
    t,
    sql`select t.id, sites.domain, t.title, t.why, t.status, t.kind, t.created_by, t.assignee,
        t.action, t.lever, t.hypothesis, t.reason, t.until, t.facts, t.evidence,
        coalesce(r.rep, t.change_id) change_id, t.outcome,
        t.timeline, t.created_at, t.updated_at
      from tasks t join sites on sites.id = t.site_id
      left join ${representatives(t)} r on r.id = t.change_id
      where ${owned(t, domain)}
        ${id === undefined ? sql`` : sql`and t.id = ${id}`}
      order by t.id`,
  );
  return list.map(({ domain: site, ...x }) => ({
    ...x,
    id: `T-${x.id}`,
    site,
    facts: json<Task['facts']>(x.facts),
    evidence: json<Task['evidence']>(x.evidence),
    timeline: json<Task['timeline']>(x.timeline).map((e) => ({ ...e, at: iso(e.at) })),
    created_at: iso(x.created_at),
    updated_at: iso(x.updated_at),
  }));
}

export async function getTask(t: Tenant, id: string): Promise<Task | null> {
  const n = /^T-(\d+)$/.exec(id)?.[1];
  return n ? ((await listTasks(t, undefined, Number(n)))[0] ?? null) : null;
}

export async function listAlerts(t: Tenant, domain?: string): Promise<Alert[]> {
  const { alerts, sites } = schema;
  const list = await t.db
    .select({
      id: alerts.id,
      site: sites.domain,
      kind: alerts.kind,
      metric: alerts.metric,
      z: alerts.z,
      detail: alerts.detail,
      cause: alerts.cause,
      sentAt: alerts.sentAt,
    })
    .from(alerts)
    .innerJoin(sites, eq(sites.id, alerts.siteId))
    .where(owned(t, domain))
    .orderBy(desc(alerts.sentAt), asc(alerts.key));
  return list.map(({ sentAt, ...a }) => ({
    ...a,
    kind: a.kind as Alert['kind'],
    metric: a.metric as Alert['metric'],
    sent_at: iso(sentAt),
  }));
}
