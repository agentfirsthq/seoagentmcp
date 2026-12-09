import type { ChangeKind, Outcome } from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { addDays, toIsoDate } from '../dates.ts';
import type { Spike } from '../spike.ts';
import { moveError, type TaskMove } from '../tasks.ts';
import {
  afterSpike,
  type Expect,
  type Judged,
  judgeChange,
  outcomeOf,
  type Side,
} from '../verdict.ts';
import { aiTaskKey, checkAiVerdict } from './ai-insights.ts';
import { getTask, listChanges, representatives } from './entities.ts';
import { rows } from './report.ts';
import { ownedSites, type Tenant } from './tenant.ts';

// A verdict window closes `window` days after the change; Search Console finalizes a day 2–3 days
// late, so the verdict is due GSC_LAG_DAYS after that.
export const VERDICT_WINDOWS = [14, 28] as const;
const LAST_WINDOW = 28;
export const GSC_LAG_DAYS = 3;
export const verdictDue = (date: string, window: number) => addDays(date, window + GSC_LAG_DAYS);

export type NewChange = {
  domain: string;
  path: string | null;
  paths?: string[] | undefined;
  kind: ChangeKind;
  summary: string;
  before?: string | undefined;
  after?: string | undefined;
  actor: string;
  date: string;
  commit?: string | undefined;
  idempotencyKey?: string | undefined;
  source?: 'agent' | 'page_watch' | 'deploy';
  pr?: number | undefined;
  pending?: boolean | undefined;
};

/** `rep` is the change whose verdict covers this one: the earliest edit of the page that day. */
export type LoggedChange = {
  id: string;
  rep: string;
  date: string;
  created: boolean;
  started: boolean;
  pending: boolean;
};

const repOf = async (t: Tenant, id: string) =>
  (
    await rows<{ rep: string }>(t, sql`select rep from ${representatives(t)} r where r.id = ${id}`)
  )[0]?.rep ?? id;

async function byKey(t: Tenant, key: string): Promise<LoggedChange | undefined> {
  const ch = schema.changes;
  const [old] = await t.db
    .select({ id: ch.id, date: ch.date })
    .from(ch)
    .where(eq(ch.idempotencyKey, key));
  return (
    old && { ...old, rep: await repOf(t, old.id), created: false, started: false, pending: false }
  );
}

export async function logChange(t: Tenant, c: NewChange): Promise<LoggedChange> {
  const ch = schema.changes;
  const earlier = c.idempotencyKey ? await byKey(t, c.idempotencyKey) : undefined;
  if (earlier) return earlier;
  const [site] = await t.db
    .select({ id: schema.sites.id })
    .from(schema.sites)
    .where(and(eq(schema.sites.domain, c.domain), sql`${schema.sites.id} in ${ownedSites(t)}`));
  if (!site) throw new Error(`site ${c.domain} not found`);
  const pending = c.pr !== undefined && c.pending === true;
  if (c.pr !== undefined) {
    const [open] = await t.db
      .select({ id: ch.id, date: ch.date, pending: ch.pending })
      .from(ch)
      .where(
        and(
          eq(ch.siteId, site.id),
          eq(ch.pr, c.pr),
          sql`json_extract(${ch.paths}, '$[0]') is ${c.paths?.[0] ?? c.path ?? null}`,
        ),
      );
    if (open) {
      const starts = open.pending && !pending;
      if (starts)
        await t.db.update(ch).set({ pending: false, date: c.date }).where(eq(ch.id, open.id));
      return {
        id: open.id,
        rep: await repOf(t, open.id),
        date: starts ? c.date : open.date,
        created: false,
        started: starts,
        pending: open.pending && !starts,
      };
    }
  }
  const note = [c.before && `Before: ${c.before}`, c.after && `After: ${c.after}`]
    .filter(Boolean)
    .join('\n');
  const [row] = await t.db
    .insert(ch)
    .values({
      siteId: site.id,
      date: c.date,
      title: c.summary,
      note: note || null,
      paths: c.paths ?? (c.path ? [c.path] : []),
      kind: c.kind,
      source: c.source ?? 'agent',
      commit: c.commit ?? null,
      pr: c.pr ?? null,
      pending,
      createdBy: c.actor,
      idempotencyKey: c.idempotencyKey ?? null,
    })
    .onConflictDoNothing({ target: ch.idempotencyKey })
    .returning({ id: ch.id });
  // a concurrent delivery with the same key may have inserted it between the check above and this insert
  const raced = !row && c.idempotencyKey ? await byKey(t, c.idempotencyKey) : undefined;
  if (raced) return raced;
  if (!row) throw new Error('change was not saved');
  return {
    id: row.id,
    rep: await repOf(t, row.id),
    date: c.date,
    created: true,
    started: !pending,
    pending,
  };
}

export type PrChange = { id: string; kind: ChangeKind; path: string | null; pending: boolean };

/** Every change logged for a pull request: a daily pull request bundles one change per page. */
export async function changesForPr(t: Tenant, domain: string, pr: number): Promise<PrChange[]> {
  const ch = schema.changes;
  const found = await t.db
    .select({ id: ch.id, kind: ch.kind, paths: ch.paths, pending: ch.pending })
    .from(ch)
    .where(and(eq(ch.pr, pr), sql`${ch.siteId} in ${ownedSites(t, domain)}`))
    .orderBy(ch.createdAt);
  return found.map((row) => ({
    id: row.id,
    kind: row.kind as ChangeKind,
    path: row.paths[0] ?? null,
    pending: row.pending,
  }));
}

export async function pageClicks28(
  t: Tenant,
  domain: string,
  path: string,
): Promise<number | null> {
  const [row] = await rows<{ seen: number; clicks: number | null }>(
    t,
    sql`select count(*) seen, sum(case when p.final = 1 and p.date > (select date(max(date), '-28 days')
        from gsc_site_daily where site_id in ${ownedSites(t, domain)} and final = 1) then p.clicks end) clicks
      from gsc_page_daily p
      where p.site_id in ${ownedSites(t, domain)} and p.path = ${path}`,
  );
  return row?.clicks ?? null;
}

export async function landChange(
  t: Tenant,
  domain: string,
  pr: number,
  landed: { merged: true; date: string } | { merged: false },
): Promise<{ changes: LoggedChange[] } | { dropped: string[] } | null> {
  const found = (await changesForPr(t, domain, pr)).filter((c) => c.pending);
  if (!found.length) return null;
  const ids = found.map((c) => c.id);
  const ch = schema.changes;
  if (landed.merged) {
    await t.db.update(ch).set({ pending: false, date: landed.date }).where(inArray(ch.id, ids));
    return {
      changes: await Promise.all(
        ids.map(async (id) => ({
          id,
          rep: await repOf(t, id),
          date: landed.date,
          created: false,
          started: true,
          pending: false,
        })),
      ),
    };
  }
  const tk = schema.tasks;
  await t.db.batch([
    t.db
      .update(tk)
      .set({
        status: 'new',
        changeId: null,
        claimedBy: null,
        claimedUntil: null,
        updatedAt: new Date().toISOString(),
      })
      .where(inArray(tk.changeId, ids)),
    t.db.delete(ch).where(inArray(ch.id, ids)),
  ]);
  return { dropped: ids };
}

type Day = { date: string; site: number; clicks: number; impressions: number; posw: number };

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** Totals of a stretch of days, scaled to `window` days so a gap in the data does not read as a drop. */
const sideOf = (days: Day[], window: number): Side => {
  const k = days.length ? window / days.length : 0;
  const impressions = sum(days.map((d) => d.impressions));
  return {
    clicks: sum(days.map((d) => d.clicks)) * k,
    impressions: impressions * k,
    position: impressions ? sum(days.map((d) => d.posw)) / impressions : null,
  };
};

type VerdictBase = {
  change_id: string;
  window: number;
  day: number;
  ready: boolean;
  outcome: Outcome;
  pct: number;
  z: number;
  baseline: number | null;
  expect: Expect | null;
  series: { before: number[]; after: number[]; expected: number[] };
  spike: Spike | null;
  reason: string;
};

export type AiSide = { hits: number; runs: number };

export type VerdictCheck = VerdictBase &
  (
    | { metric: Judged['metric']; before: Side; after: Side }
    | { metric: 'ai_share'; before: AiSide; after: AiSide }
  );

export const pctText = (p: number, metric?: string) =>
  `${p >= 0 ? '+' : '−'}${Math.abs(Math.round(p * 100))}${metric === 'ai_share' ? ' pp' : '%'}`;

export function verdictReason(
  v: Pick<VerdictBase, 'ready' | 'day' | 'window' | 'baseline'> & { before: Side; after: Side },
  j: Judged | null,
  scope: 'page' | 'site',
): string {
  if (!v.ready) return `Measuring, day ${v.day} of ${v.window}.`;
  if (!j)
    return v.before.clicks > 0
      ? 'Too few clicks, or the rest of the site moved too much, to judge the change.'
      : `No clicks in the ${v.window} days before the change, so there is nothing to compare with.`;
  if (j.metric === 'ctr')
    return `CTR adjusted for position ${pctText(j.ratio - 1)}: ${(j.before * 100).toFixed(1)}% → ${(j.after * 100).toFixed(1)}%.`;
  const perDay = (n: number) => Math.round((n / v.window) * 10) / 10;
  const rest = v.baseline === null ? '' : `, rest of the site ${pctText(v.baseline - 1)}`;
  return `${scope === 'page' ? 'Page' : 'Site'} clicks ${pctText(j.ratio - 1)} against expected: ${perDay(j.before)} → ${perDay(j.after)} a day${rest}.`;
}

const groupTasks = (t: Tenant, rep: string) =>
  sql`select tk.id, tk.key from tasks tk join ${representatives(t)} r on r.id = tk.change_id
    where r.rep = ${rep} and tk.site_id in ${ownedSites(t)}`;

const groupTaskKeys = async (t: Tenant, rep: string) =>
  (await rows<{ key: string }>(t, sql`${groupTasks(t, rep)} order by tk.key`)).map((r) => r.key);

/**
 * Judges one change over `window` days before and after it, on final Search Console days only.
 * The change day itself is left out: it is half before, half after.
 */
export async function checkVerdict(
  t: Tenant,
  changeId: string,
  window: number,
): Promise<VerdictCheck | null> {
  const c = schema.changes;
  const [ch] = await t.db
    .select({ siteId: c.siteId, date: c.date, title: c.title, kind: c.kind, paths: c.paths })
    .from(c)
    .where(and(eq(c.id, changeId), sql`${c.siteId} in ${ownedSites(t)}`));
  if (!ch) return null;
  const keys = (await groupTaskKeys(t, changeId)).map(aiTaskKey);
  const aiKeys = keys.filter((k) => k !== null);
  // note: a group with AI and other tasks is judged by clicks for all of them, the AI task included; per-kind verdicts need one verdict row per metric.
  if (aiKeys.length && aiKeys.length === keys.length)
    return checkAiVerdict(t, { id: changeId, ...ch }, aiKeys, window);
  const path = ch.paths[0] ?? null;
  const page = path
    ? sql`coalesce(p.clicks, 0) clicks, coalesce(p.impressions, 0) impressions,
        coalesce(p.position * p.impressions, 0) posw`
    : sql`s.clicks, s.impressions, s.position * s.impressions posw`;
  const days = await rows<Day>(
    t,
    sql`select s.date, s.clicks site, ${page}
      from gsc_site_daily s
      left join gsc_page_daily p on p.site_id = s.site_id and p.date = s.date
        and p.path = ${path} and p.final = 1
      where s.site_id = ${ch.siteId} and s.final = 1
        and s.date between ${addDays(ch.date, -window)} and ${addDays(ch.date, window)}
      order by s.date`,
  );
  const [last] = await rows<{ day: string | null }>(
    t,
    sql`select max(date) day from gsc_site_daily where site_id = ${ch.siteId} and final = 1`,
  );
  const before = days.filter((d) => d.date < ch.date);
  const after = days.filter((d) => d.date > ch.date);
  const ready = (last?.day ?? '') >= addDays(ch.date, window);
  const control = (d: Day) => Math.max(0, d.site - d.clicks);
  const perWindow = (list: number[]) => (list.length ? (sum(list) / list.length) * window : 0);
  const rest = path
    ? { before: perWindow(before.map(control)), after: perWindow(after.map(control)) }
    : undefined;
  const sides = { before: sideOf(before, window), after: sideOf(after, window) };
  const [task] = await t.db
    .select({ expect: schema.tasks.expect })
    .from(schema.tasks)
    .where(eq(schema.tasks.changeId, changeId))
    .limit(1);
  const expect = task?.expect ?? null;
  const j = judgeChange([ch.kind, ch.title], sides, rest, expect?.metric);
  const base = before.length ? sum(before.map((d) => d.clicks)) / before.length : 0;
  const cBase = before.length ? sum(before.map(control)) / before.length : 0;
  const series = {
    before: before.map((d) => d.clicks),
    after: after.map((d) => d.clicks),
    expected: after.map(
      (d) => Math.round(base * (path && cBase > 0 ? control(d) / cBase : 1) * 100) / 100,
    ),
  };
  const spike = afterSpike(
    after.map((d) => d.date),
    series.after,
    series.expected,
  );
  const outcome = ready ? outcomeOf(j) : ('measuring' as const);
  const spiked = spike !== null && (outcome === 'helped' || outcome === 'hurt');
  const v = {
    change_id: changeId,
    window,
    day: after.length,
    ready,
    outcome: spiked ? ('inconclusive' as const) : outcome,
    metric: j?.metric ?? 'clicks',
    pct: j ? Math.round((j.ratio - 1) * 10_000) / 10_000 : 0,
    z: j ? Math.round(j.z * 100) / 100 : 0,
    baseline: j?.baseline ?? null,
    expect,
    ...sides,
    series,
    spike,
  };
  const reason = spiked
    ? `One-off spike on ${spike.days.join(', ')} (${Math.round(spike.share * 100)}% of the gap), not a new level.`
    : verdictReason(v, j, path ? 'page' : 'site');
  return { ...v, reason };
}

/**
 * Writes the verdict of one window; past `final` an unready window is written as inconclusive.
 * The last window also closes the task the change shipped.
 */
export async function saveVerdict(t: Tenant, v: VerdictCheck, opts: { final?: boolean } = {}) {
  const outcome: Outcome = v.ready ? v.outcome : opts.final ? 'inconclusive' : 'measuring';
  const vd = schema.verdicts;
  const write = [
    t.db.delete(vd).where(and(eq(vd.changeId, v.change_id), eq(vd.windowDays, v.window))),
    t.db.insert(vd).values({
      changeId: v.change_id,
      metric: v.metric,
      windowDays: v.window,
      day: Math.min(v.day, v.window),
      before: v.series.before,
      after: v.series.after,
      expected: v.series.expected,
      pct: v.pct,
      z: v.z,
      outcome,
      decidedAt: outcome === 'measuring' ? null : new Date().toISOString(),
    }),
  ] as const;
  if (v.window === LAST_WINDOW && outcome !== 'measuring') {
    const tk = schema.tasks;
    await t.db.batch([
      ...write,
      t.db
        .update(tk)
        .set({ status: 'done', outcome, updatedAt: new Date().toISOString() })
        .where(sql`${tk.id} in (select x.id from (${groupTasks(t, v.change_id)}) x)`),
    ]);
  } else await t.db.batch(write);
  return outcome;
}

/** Saved verdicts of the change's group, or a live check of the open window. */
export async function getVerdict(t: Tenant, changeId: string) {
  const rep = await repOf(t, changeId);
  const change = (await listChanges(t)).find((c) => c.id === rep);
  if (!change) return null;
  const vd = schema.verdicts;
  const saved = await t.db
    .select({ window: vd.windowDays, outcome: vd.outcome })
    .from(vd)
    .where(eq(vd.changeId, rep));
  const decided = new Set(saved.filter((s) => s.outcome !== 'measuring').map((s) => s.window));
  const open = VERDICT_WINDOWS.find((w) => !decided.has(w));
  const window: number = open ?? LAST_WINDOW;
  const check = await checkVerdict(t, rep, window);
  if (!check) return null;
  const overlapping = (await listChanges(t, change.site)).filter(
    (c) =>
      c.id !== rep &&
      c.date >= addDays(change.date, -window) &&
      c.date <= addDays(change.date, window),
  );
  return {
    change,
    group_id: rep,
    status: open === undefined ? ('decided' as const) : ('waiting' as const),
    verdict_at: open === undefined ? null : verdictDue(change.date, open),
    windows: saved,
    ...check,
    overlapping: overlapping.map(({ id, date, title, paths }) => ({ id, date, title, paths })),
  };
}

/** Marks a task shipped: the change is logged and the task waits for its verdict. */
export async function shipTask(
  t: Tenant,
  taskId: string,
  c: Omit<NewChange, 'domain'>,
  expect?: Expect,
): Promise<{ task: string; change: LoggedChange } | { error: string }> {
  const task = await getTask(t, taskId);
  if (!task) return { error: `No task ${taskId}.` };
  if (task.status === 'done' || task.status === 'measuring')
    return { error: `Task ${taskId} is already ${task.status}.` };
  const change = await logChange(t, { ...c, domain: task.site });
  const tk = schema.tasks;
  const id = Number(taskId.slice(2));
  const [raw] = await t.db.select({ timeline: tk.timeline }).from(tk).where(eq(tk.id, id));
  const at = new Date().toISOString();
  await t.db
    .update(tk)
    .set({
      status: 'measuring',
      changeId: change.rep,
      updatedAt: at,
      ...(expect && { expect }),
      timeline: [...(raw?.timeline ?? []), { who: c.actor, at, text: `Shipped: ${c.summary}` }],
    })
    .where(eq(tk.id, id));
  return { task: taskId, change };
}

/** A run claims a task for CLAIM_HOURS so parallel runs never do the same work. */
export const CLAIM_HOURS = 6;

async function claimTask(
  t: Tenant,
  taskId: string,
  runId: string,
  now = new Date(),
): Promise<{ task: string; claimedUntil: string } | { error: string }> {
  const task = await getTask(t, taskId);
  if (!task) return { error: `No task ${taskId}.` };
  if (task.status === 'done' || task.status === 'measuring')
    return { error: `Task ${taskId} is already ${task.status}.` };
  const tk = schema.tasks;
  const id = Number(taskId.slice(2));
  const nowIso = now.toISOString();
  const claimedUntil = new Date(now.getTime() + CLAIM_HOURS * 3_600_000).toISOString();
  const [claimed] = await t.db
    .update(tk)
    .set({ claimedBy: runId, claimedUntil, status: 'agent', updatedAt: nowIso })
    .where(
      and(
        eq(tk.id, id),
        sql`(${tk.claimedBy} is null or ${tk.claimedBy} = ${runId} or ${tk.claimedUntil} < ${nowIso})`,
      ),
    )
    .returning({ id: tk.id });
  if (!claimed) {
    const [holder] = await t.db
      .select({ claimedBy: tk.claimedBy, claimedUntil: tk.claimedUntil })
      .from(tk)
      .where(eq(tk.id, id));
    const by = holder?.claimedBy ?? 'another run';
    const until = holder?.claimedUntil ?? 'unknown';
    return { error: `Task ${taskId} is claimed by ${by} until ${until}.` };
  }
  return { task: taskId, claimedUntil };
}

export type TaskUpdate = {
  to?: TaskMove['to'] | undefined;
  reason?: string | undefined;
  until?: string | undefined;
  comment?: string | undefined;
  runId?: string | undefined;
};

/** Moves a task through its lifecycle and records why on its timeline; measuring and done come from ship_task and verdicts. */
export async function updateTask(
  t: Tenant,
  taskId: string,
  u: TaskUpdate,
  who: string,
  now = new Date(),
): Promise<{ task: string; status: string; claimed_until?: string } | { error: string }> {
  const task = await getTask(t, taskId);
  if (!task) return { error: `No task ${taskId}.` };
  const to = u.to;
  if (to) {
    const e = moveError(task.status, { to, reason: u.reason, until: u.until }, toIsoDate(now));
    if (e) return { error: e };
  } else if (!u.comment) return { error: 'Nothing to update: pass a status or a comment.' };
  let claimedUntil: string | undefined;
  if (to === 'agent') {
    const r = await claimTask(t, taskId, u.runId ?? who, now);
    if ('error' in r) return r;
    claimedUntil = r.claimedUntil;
  }
  const text = [
    to && `Moved to ${to}${to === 'new' && task.outcome ? ` after ${task.outcome}` : ''}`,
    u.reason,
    to === 'snoozed' && `Until ${u.until}`,
    u.comment,
  ]
    .filter(Boolean)
    .join('. ');
  const tk = schema.tasks;
  const id = Number(taskId.slice(2));
  const at = now.toISOString();
  await t.db
    .update(tk)
    .set({
      updatedAt: at,
      timeline: sql`json_insert(${tk.timeline}, '$[#]', json(${JSON.stringify({ who, at, text })}))`,
      ...(to && {
        status: to,
        reason: u.reason ?? null,
        until: to === 'snoozed' ? (u.until ?? null) : null,
        ...(to !== 'agent' && { claimedBy: null, claimedUntil: null }),
        ...(to === 'new' && task.status === 'done' && { outcome: null, changeId: null }),
      }),
    })
    .where(eq(tk.id, id));
  return {
    task: taskId,
    status: to ?? task.status,
    ...(claimedUntil && { claimed_until: claimedUntil }),
  };
}

export async function changeSite(t: Tenant, changeId: string): Promise<string | null> {
  const [row] = await rows<{ domain: string }>(
    t,
    sql`select s.domain from changes c join sites s on s.id = c.site_id where c.id = ${changeId}`,
  );
  return row?.domain ?? null;
}

/** Records what the run did after the verdict: kept the change, reverted it, or iterated. */
export async function reviewChange(
  t: Tenant,
  changeId: string,
  outcome: 'kept' | 'reverted' | 'iterated',
  note?: string,
): Promise<{ id: string; site: string; review: string } | null> {
  const site = await changeSite(t, changeId);
  if (!site) return null;
  await t.db
    .update(schema.changes)
    .set({ review: outcome, reviewNote: note ?? null, reviewedAt: new Date().toISOString() })
    .where(eq(schema.changes.id, changeId));
  return { id: changeId, site, review: outcome };
}
