import { schema } from '@seoagentmcp/db';
import { and, eq, sql } from 'drizzle-orm';
import {
  INTERVAL_DAYS,
  isOwnHost,
  isOwnUrl,
  isSupportPrompt,
  namesBrand,
  topicPath,
} from '../ai-answers.ts';
import {
  citedSources,
  groupGain,
  JS_ONLY_MAX_TEXT,
  judgeRuns,
  type MissCause,
  missCause,
  openPromptIds,
  sourceHost,
  sourceType,
  type Tally,
  type VerdictRun,
} from '../ai-insights.ts';
import { addDays, daysBetween, toIsoDate } from '../dates.ts';
import { normalizePath } from '../normalize-path.ts';
import { robotsBlocks, visibleTextLength, type WatchSnapshot } from '../page-watch.ts';
import {
  type AnswerRow,
  lastPerDay,
  loadAnswers,
  promptRows,
  type SiteRef,
  seen,
  siteRef,
  WINDOW_DAYS,
} from './ai-answers.ts';
import { dataWindow, rows } from './report.ts';
import { ownedSites, type Tenant } from './tenant.ts';

const AI_CRAWLERS = ['oai-searchbot', 'perplexitybot', 'claude-searchbot'];
const DECISION_INTENTS = new Set(['choose', 'compare', 'alternatives']);
const MIN_MISS_RUNS = 2;
const STALE_RUN_DAYS = 21;

const sinceOf = (today: string) => `${addDays(today, -WINDOW_DAYS)}T00:00:00.000Z`;
const competitorHosts = (site: SiteRef) => site.profile.competitors.map((c) => c.domain);

type PromptRow = Awaited<ReturnType<typeof promptRows>>[number];

const sitePaths = async (t: Tenant, siteId: string) => {
  const w = await dataWindow(t);
  const found = await rows<{ path: string }>(
    t,
    sql`select distinct path from gsc_page_daily where site_id = ${siteId}
        and date between ${w.cur.from} and ${w.cur.to}
      union select distinct p.value from changes c, json_each(c.paths) p where c.site_id = ${siteId}
      union select path from page_snapshots where site_id = ${siteId}`,
  );
  return found.map((r) => normalizePath(r.path)).filter((p) => !/\.(txt|xml)$/.test(p));
};

async function ownPage(
  t: Tenant,
  site: SiteRef,
  prompt: PromptRow,
  cited: string | null,
  fetcher: typeof fetch | undefined,
) {
  const w = await dataWindow(t);
  const [near] = prompt.query
    ? await rows<{ path: string; impressions: number; position: number | null }>(
        t,
        sql`select path, sum(impressions) impressions,
            sum(position * impressions) / nullif(sum(impressions), 0) position
          from gsc_daily where site_id = ${site.id} and query = ${prompt.query}
            and date between ${w.cur.from} and ${w.cur.to}
          group by path order by impressions desc limit 1`,
      )
    : [];
  const specific = near && near.path !== '/' ? near.path : null;
  const path =
    (cited !== '/' && cited) ||
    specific ||
    topicPath(`${prompt.text} ${prompt.query ?? ''}`, await sitePaths(t, site.id)) ||
    cited ||
    near?.path ||
    null;
  if (!path) return null;
  const [index] = await rows<{ verdict: string | null }>(
    t,
    sql`select verdict from index_status where site_id = ${site.id} and path = ${path}
      order by date desc limit 1`,
  );
  const snap = async (p: string) => {
    const [r] = await t.db
      .select({ snapshot: schema.pageSnapshots.snapshot })
      .from(schema.pageSnapshots)
      .where(and(eq(schema.pageSnapshots.siteId, site.id), eq(schema.pageSnapshots.path, p)));
    return (r?.snapshot ?? null) as WatchSnapshot | null;
  };
  const robots = await snap('/robots.txt');
  const page = await snap(path);
  let textLength = page?.status === 200 ? (page.textLength ?? null) : null;
  if (textLength === null && fetcher)
    try {
      const res = await fetcher(`https://${site.domain}${path}`, {
        redirect: 'follow',
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) textLength = visibleTextLength(await res.text());
    } catch {
      textLength = null;
    }
  const [onPage] = await rows<{ position: number | null; impressions: number | null }>(
    t,
    sql`select sum(position * impressions) / nullif(sum(impressions), 0) position,
        sum(impressions) impressions
      from gsc_page_daily where site_id = ${site.id} and path = ${path}
        and date between ${w.cur.from} and ${w.cur.to}`,
  );
  const position = near?.path === path ? near.position : (onPage?.position ?? null);
  return {
    path,
    impressions: onPage?.impressions ?? 0,
    position: position === null ? null : Math.round(position * 10) / 10,
    indexed: index ? index.verdict === 'PASS' : null,
    blocked: robots?.body
      ? AI_CRAWLERS.some((a) => robotsBlocks(robots.body ?? '', a, path))
      : false,
    jsOnly: textLength === null ? null : textLength < JS_ONLY_MAX_TEXT,
  };
}

async function missReport(
  t: Tenant,
  site: SiteRef,
  prompt: PromptRow,
  all: AnswerRow[],
  fetcher: typeof fetch | undefined,
  engine?: string,
) {
  const runs = lastPerDay(
    all.filter((r) => r.promptId === prompt.id && (!engine || r.engine === engine)),
  ).filter((r) => r.status === 'ok');
  const rivals = new Map<string, { name: string; runs: number; recommended: number }>();
  const cited = new Map<string, { url: string; title?: string | undefined; runs: number }>();
  for (const r of runs) {
    for (const b of new Map(r.brands.map((x) => [x.name.toLowerCase(), x])).values()) {
      if (namesBrand(site.profile, b.name)) continue;
      const cur = rivals.get(b.name.toLowerCase()) ?? { name: b.name, runs: 0, recommended: 0 };
      cur.runs += 1;
      if (b.recommended) cur.recommended += 1;
      rivals.set(b.name.toLowerCase(), cur);
    }
    for (const c of r.citations) {
      const cur = cited.get(c.url) ?? { url: c.url, title: c.title, runs: 0 };
      cur.runs += 1;
      cited.set(c.url, cur);
    }
  }
  const sources = [...cited.values()].map((c) => ({
    ...c,
    domain: sourceHost(c.url),
    own: isOwnUrl(c.url, site.domain, site.profile.own),
    onSite: isOwnHost(sourceHost(c.url), site.domain),
    type: sourceType(c, competitorHosts(site)),
  }));
  const ownCited = sources.filter((s) => s.onSite).sort((a, b) => b.runs - a.runs)[0];
  const page = runs.length
    ? await ownPage(t, site, prompt, ownCited ? normalizePath(ownCited.url) : null, fetcher)
    : null;
  const outsiders = sources.filter((s) => !s.own);
  const cause = missCause({
    ok: runs.length,
    visible: runs.filter(seen).length,
    recommended: runs.filter((r) => r.recommended).length,
    citedNotRecommended: runs.filter((r) => r.cited && r.recommended === false).length,
    thirdPartyOnly:
      outsiders.length > 0 &&
      !sources.some((s) => s.own) &&
      outsiders.every((s) => s.type !== 'competitor'),
    page,
  });
  return {
    runs,
    cause,
    page,
    rivals: [...rivals.values()].sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name)),
    sources: sources.sort((a, b) => b.runs - a.runs || a.url.localeCompare(b.url)),
  };
}

export async function explainAiMiss(
  t: Tenant,
  domain: string,
  promptId: string,
  today: string,
  opts: { engine?: string | undefined; fetcher?: typeof fetch | undefined } = {},
) {
  const site = await siteRef(t, domain);
  if (!site) return null;
  const prompt = (await promptRows(t, site.id)).find((r) => r.id === promptId);
  if (!prompt) return { error: `No prompt ${promptId}.` } as const;
  const all = await loadAnswers(t, site.id, sinceOf(today));
  const r = await missReport(t, site, prompt, all, opts.fetcher, opts.engine);
  return {
    prompt: { id: prompt.id, text: prompt.text, intent: prompt.intent, brand: prompt.isBrand },
    runs: r.runs.length,
    visible: r.runs.filter(seen).length,
    cause: r.cause,
    task_kind: r.cause
      ? taskKindOf(
          r.cause,
          prompt.intent,
          r.sources.some((s) => s.type === 'listing'),
        )
      : null,
    page: r.page
      ? {
          path: r.page.path,
          position: r.page.position,
          indexed: r.page.indexed,
          blocked_for_ai: r.page.blocked,
          js_only: r.page.jsOnly,
        }
      : null,
    rivals: r.rivals.slice(0, 8),
    cited: r.sources
      .slice(0, 10)
      .map(({ url, domain: d, type, own, runs }) => ({ url, domain: d, type, own, runs })),
  };
}

function taskKindOf(cause: MissCause, intent: string, listings: boolean) {
  switch (cause) {
    case 'weak_page':
    case 'cited_not_recommended':
      return 'ai_own';
    case 'not_indexed':
    case 'js_only':
      return DECISION_INTENTS.has(intent) ? 'ai_tech' : null;
    case 'third_party':
      return 'ai_earn';
    case 'no_page':
      return listings
        ? 'ai_earn'
        : intent === 'compare' || intent === 'alternatives'
          ? 'ai_contest'
          : 'ai_claim';
  }
}

export async function getAiSources(t: Tenant, domain: string, today: string, intent?: string) {
  const site = await siteRef(t, domain);
  if (!site) return null;
  const prompts = (await promptRows(t, site.id)).filter((p) => !intent || p.intent === intent);
  const ids = new Set(prompts.map((p) => p.id));
  const runs = (await loadAnswers(t, site.id, sinceOf(today))).filter((r) => ids.has(r.promptId));
  return {
    window_days: WINDOW_DAYS,
    prompts: new Set(runs.filter((r) => r.status === 'ok').map((r) => r.promptId)).size,
    domains: citedSources(runs, site.profile, competitorHosts(site)).slice(0, 25),
  };
}

export type AiFound = {
  key: string;
  type: 'ai_own' | 'ai_contest' | 'ai_claim' | 'ai_tech' | 'ai_fact' | 'ai_earn';
  site: string;
  path: string | null;
  gain: number;
  title: string;
  why: string;
  facts: { label: string; value: string }[];
  owner?: 'human';
  snooze?: { until: string; reason: string };
};

const WHY: Record<MissCause, string> = {
  weak_page: 'The page exists but ranks low in Google or does not answer the question.',
  cited_not_recommended: 'The assistant cites our page but recommends someone else.',
  not_indexed: 'The page is not indexed or is closed to AI crawlers.',
  js_only: 'The served HTML has almost no text; the content appears only after scripts run.',
  third_party: 'The assistant cites only third-party sources where the site is absent.',
  no_page: 'No page of the site answers this question.',
};

const TITLE: Record<AiFound['type'], string> = {
  ai_own: 'Answer the question on the page',
  ai_contest: 'Write a comparison page for',
  ai_claim: 'Write a page that claims',
  ai_tech: 'Make the page readable for AI',
  ai_fact: 'Fix a wrong fact',
  ai_earn: 'Get into the sources for',
};

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

async function aiFactTasks(site: SiteRef, claims: AnswerRow[], today: string): Promise<AiFound[]> {
  const byFact = new Map<
    string,
    { n: number; row: AnswerRow['claims'][number]; third: number; own: string | null }
  >();
  for (const r of claims.filter((x) => x.status === 'ok'))
    for (const c of r.claims) {
      const cur = byFact.get(c.fact_key) ?? { n: 0, row: c, third: 0, own: null };
      cur.n += 1;
      if (c.source_url && isOwnHost(sourceHost(c.source_url), site.domain))
        cur.own = normalizePath(c.source_url);
      else if (c.source_url && !isOwnUrl(c.source_url, site.domain, site.profile.own))
        cur.third += 1;
      byFact.set(c.fact_key, cur);
    }
  const facts = site.context.get('facts') ?? '';
  const out: AiFound[] = [...byFact].map(([fact, v]) => {
    const correct = facts.split('\n').find((l) => l.toLowerCase().includes(fact.toLowerCase()));
    const human = v.third > 0 && !v.own;
    return {
      key: `ai_fact:${site.domain}:${slug(fact)}`,
      type: 'ai_fact',
      site: site.domain,
      path: v.own,
      gain: 2 + v.n,
      title: `AI gets "${fact}" wrong (${v.n} answers)`,
      why: human
        ? 'The wrong value comes from a third-party source: the owner has to fix it there.'
        : v.own
          ? 'The wrong value comes from our own page: update it.'
          : 'The assistants state a wrong value and cite no source: find where it comes from.',
      facts: [
        { label: 'Fact', value: fact },
        { label: 'AI says', value: v.row.text },
        ...(correct ? [{ label: 'Correct', value: correct.trim() }] : []),
        ...(v.row.source_url ? [{ label: 'Source', value: v.row.source_url }] : []),
        ...(v.own ? [{ label: 'Page', value: v.own }] : []),
      ],
      ...(human ? { owner: 'human' as const } : {}),
    };
  });
  const profiles = site.context.get('profiles');
  if (profiles && facts)
    out.push({
      key: `ai_fact:${site.domain}:profiles_${today.slice(0, 7)}`,
      type: 'ai_fact',
      site: site.domain,
      path: null,
      gain: 1,
      title: 'Check the profiles against the facts',
      why: 'Once a month: open each profile and compare price, limits and description with the facts. An outdated profile is a task for the owner.',
      facts: [{ label: 'Profiles', value: profiles }],
    });
  return out;
}

type MissReport = Awaited<ReturnType<typeof missReport>>;
type ActivePrompt = Awaited<ReturnType<typeof promptRows>>[number];

const joinedFact = (label: string, shown: boolean, values: string[]) =>
  shown ? [{ label, value: values.slice(0, 4).join(', ') }] : [];

type Miss = {
  type: AiFound['type'];
  prompt: ActivePrompt;
  rep: MissReport;
  cause: MissCause;
  open: boolean;
};
type Edit = { date: string; paths: string[] };

const byCount = (items: { key: string; n: number }[]) => {
  const total = new Map<string, number>();
  for (const i of items) total.set(i.key, (total.get(i.key) ?? 0) + i.n);
  return [...total].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
};

function groupTask(
  domain: string,
  misses: Miss[],
  edits: Edit[],
  paths: string[],
  today: string,
): AiFound {
  const sorted = [...misses].sort(
    (a, b) =>
      (b.prompt.demand ?? 0) - (a.prompt.demand ?? 0) || a.prompt.text.localeCompare(b.prompt.text),
  );
  const [lead] = sorted as [Miss, ...Miss[]];
  const type = byCount(sorted.map((m) => ({ key: m.type, n: 1 })))[0] as AiFound['type'];
  const page = lead.rep.page;
  const human = type === 'ai_earn';
  const runs = sorted.flatMap((m) =>
    m.rep.runs.map((r) => ({
      at: r.at,
      miss: m.cause === 'cited_not_recommended' ? r.recommended !== true : !seen(r),
    })),
  );
  const missed = runs.filter((r) => r.miss).length;
  const demand = Math.max(
    sorted.reduce((sum, m) => sum + (m.prompt.demand ?? 0), 0),
    page && page.path !== '/' ? page.impressions : 0,
  );
  const causes = byCount(sorted.map((m) => ({ key: m.cause, n: 1 }))) as MissCause[];
  const rivals = byCount(
    sorted.flatMap((m) => m.rep.rivals.map((r) => ({ key: r.name, n: r.runs }))),
  );
  const cited = byCount(
    sorted.flatMap((m) =>
      m.rep.sources
        .filter((x) => !x.own)
        .map((x) => ({ key: `${x.domain} (${x.type})`, n: x.runs })),
    ),
  );
  const more = sorted.length > 1 ? ` and ${sorted.length - 1} more` : '';
  const room = 120 - TITLE[type].length - more.length - 3;
  const text =
    lead.prompt.text.length > room ? `${lead.prompt.text.slice(0, room - 1)}…` : lead.prompt.text;
  const lastRun = (
    runs
      .map((r) => r.at)
      .sort()
      .at(-1) ?? ''
  ).slice(0, 10);
  const onTopic = (path: string) =>
    path === page?.path ||
    sorted.some((m) => topicPath(m.prompt.text, [...new Set([...paths, path])]) === path);
  const edit = edits
    .filter((e) => e.date >= lastRun)
    .flatMap((e) => e.paths.filter(onTopic).map((path) => ({ date: e.date, path })))[0];
  const wake = addDays(lastRun, INTERVAL_DAYS.settled);
  const age = daysBetween(lastRun, today);
  return {
    key: `${type}:${domain}:@${page?.path ?? 'site'}`,
    type,
    site: domain,
    path: page?.path ?? null,
    gain: groupGain({
      runs: runs.length,
      misses: missed,
      demand,
      open: sorted.some((m) => m.open),
      earn: human,
    }),
    title: `${TITLE[type]} "${text}"${more}`,
    why: WHY[causes[0] ?? lead.cause],
    facts: [
      ...sorted.map((m) => ({ label: 'Prompt', value: m.prompt.text })),
      { label: 'Missed', value: `${missed} of ${runs.length} answers` },
      { label: 'Cause', value: causes.join(', ') },
      ...(page ? [{ label: 'Page', value: page.path }] : []),
      ...joinedFact('Recommended or named', rivals.length > 0, rivals),
      ...joinedFact('Cited', cited.length > 0, cited),
    ],
    ...(human ? { owner: 'human' as const } : {}),
    ...(edit
      ? {
          snooze: {
            until: wake > today ? wake : addDays(today, 1),
            reason: `${edit.path} changed on ${edit.date}, after the last AI answers on ${lastRun}: wait for the next run.`,
          },
        }
      : age > STALE_RUN_DAYS
        ? {
            snooze: {
              until: addDays(today, INTERVAL_DAYS.settled),
              reason: `The last AI answers are ${age} days old (${lastRun}): rerun the prompts before acting on them.`,
            },
          }
        : {}),
  };
}

export async function aiOpportunities(
  t: Tenant,
  domain?: string,
  today = toIsoDate(new Date()),
): Promise<AiFound[]> {
  const sites = await rows<{ domain: string }>(
    t,
    sql`select domain from sites where status = 'active' and id in ${ownedSites(t, domain)}`,
  );
  const out: AiFound[] = [];
  for (const { domain: d } of sites) {
    const site = await siteRef(t, d);
    if (!site) continue;
    const all = await loadAnswers(t, site.id, sinceOf(today));
    if (!all.length) continue;
    const prompts = (await promptRows(t, site.id)).filter((p) => p.active && !p.isBrand);
    const lasts = lastPerDay(all);
    const taskKeys = await rows<{ key: string; status: string }>(
      t,
      sql`select key, status from tasks where site_id = ${site.id} and key like 'ai_%'`,
    );
    const status = new Map(taskKeys.map((k) => [k.key, k.status]));
    const open = new Set(
      openPromptIds(lasts, new Set(all.filter((r) => r.brand).map((r) => r.promptId))),
    );
    const groups = new Map<string, Miss[]>();
    const buyers = prompts.filter(
      (p) => !(DECISION_INTENTS.has(p.intent) && isSupportPrompt(p.text)),
    );
    for (const prompt of buyers) {
      const mine = lasts.filter((r) => r.promptId === prompt.id && r.status === 'ok');
      if (mine.length < MIN_MISS_RUNS) continue;
      const rep = await missReport(t, site, prompt, all, undefined);
      const mostlySeen = mine.filter(seen).length * 2 > mine.length;
      if (!rep.cause || (mostlySeen && rep.cause !== 'cited_not_recommended')) continue;
      const type = taskKindOf(
        rep.cause,
        prompt.intent,
        rep.sources.some((s) => s.type === 'listing'),
      );
      if (!type) continue;
      const group = rep.page ? rep.page.path : `${type}\n`;
      groups.set(group, [
        ...(groups.get(group) ?? []),
        { type: type as AiFound['type'], prompt, rep, cause: rep.cause, open: open.has(prompt.id) },
      ]);
    }
    const edits = groups.size
      ? (
          await rows<{ date: string; paths: string }>(
            t,
            sql`select date, paths from changes where site_id = ${site.id} and pending = 0
              and date >= ${addDays(today, -WINDOW_DAYS)}`,
          )
        ).map((c) => ({
          date: c.date,
          paths: (JSON.parse(c.paths) as string[]).map(normalizePath),
        }))
      : [];
    const paths = groups.size ? await sitePaths(t, site.id) : [];
    for (const misses of groups.values())
      out.push(groupTask(site.domain, misses, edits, paths, today));
    out.push(
      ...(await aiFactTasks(site, lasts, today)).filter(
        (f) => !isDone(status, f.key) || !f.key.includes('profiles_'),
      ),
    );
  }
  return out;
}

const isDone = (status: Map<string, string>, key: string) => {
  const s = status.get(key);
  return s !== undefined && s !== 'new';
};

type TaskKey = { kind: string; domain: string; ref: string };

export const aiTaskKey = (key: string | null): TaskKey | null => {
  const [kind = '', domain = '', ...rest] = (key ?? '').split(':');
  return kind.startsWith('ai_') && domain ? { kind, domain, ref: rest.join(':') } : null;
};

const fullKey = (k: TaskKey) => `${k.kind}:${k.domain}:${k.ref}`;

/** A page group (`@/path` or `@site`) is judged on the prompts its task lists. */
async function groupPrompts(t: Tenant, siteId: string, keys: TaskKey[]) {
  const groups = keys.filter((k) => k.ref.startsWith('@')).map(fullKey);
  const out = new Map<string, Set<string>>();
  if (!groups.length) return out;
  const ids = new Map((await promptRows(t, siteId)).map((p) => [p.text, p.id]));
  const tasks = await rows<{ key: string; facts: string }>(
    t,
    sql`select key, facts from tasks where site_id = ${siteId} and key in ${groups}`,
  );
  for (const task of tasks)
    out.set(
      task.key,
      new Set(
        (JSON.parse(task.facts) as { label: string; value: string }[])
          .filter((f) => f.label === 'Prompt')
          .flatMap((f) => ids.get(f.value) ?? []),
      ),
    );
  return out;
}

const isProfileKey = (k: TaskKey) => k.kind === 'ai_fact' && k.ref.startsWith('profiles_');

// note: ai_share is judged by the relative ratio and z (judgeShare) while pct reports share points; a site that starts at 0% has no finite ratio.
const shareChange = (v: { before: Tally; after: Tally }) =>
  v.before.n && v.after.n
    ? Math.round((v.after.hits / v.after.n - v.before.hits / v.before.n) * 10_000) / 10_000
    : 0;

// note: pools the runs of every task of a change into one share, so one prompt that moved against the rest is averaged out; a per-task verdict needs one verdict row per task key.
export async function checkAiVerdict(
  t: Tenant,
  change: { id: string; siteId: string; date: string },
  keys: TaskKey[],
  window: number,
  today = toIsoDate(new Date()),
) {
  const [site] = await rows<{ domain: string }>(
    t,
    sql`select domain from sites where id = ${change.siteId} and id in ${ownedSites(t)}`,
  );
  const ref = site ? await siteRef(t, site.domain) : null;
  if (!ref) return null;
  const from = `${addDays(change.date, -WINDOW_DAYS)}T00:00:00.000Z`;
  const ok = (await loadAnswers(t, ref.id, from)).filter((r) => r.status === 'ok');
  const judged = keys.filter((k) => !isProfileKey(k));
  const members = await groupPrompts(t, ref.id, judged);
  const runs = judged.flatMap((key) => {
    const fact = key.kind === 'ai_fact';
    const group = members.get(fullKey(key));
    return ok
      .filter((r) => (fact ? r.brand : group ? group.has(r.promptId) : r.promptId === key.ref))
      .map((r): VerdictRun & { day: string } => ({
        collector: r.collector,
        engine: r.engine,
        model: r.model,
        day: r.at.slice(0, 10),
        hit: fact ? !r.claims.some((c) => slug(c.fact_key) === key.ref) : seen(r),
      }));
  });
  const before = runs.filter((r) => r.day < change.date);
  const after = runs.filter((r) => r.day > change.date && r.day <= addDays(change.date, window));
  const v = judgeRuns(before, after);
  const ready = today >= addDays(change.date, window);
  const perRun = (list: (VerdictRun & { day: string })[]) =>
    [...list].sort((x, y) => x.day.localeCompare(y.day)).map((r) => (r.hit ? 100 : 0));
  const day = Math.max(0, daysBetween(change.date, today));
  return {
    change_id: change.id,
    window,
    day: Math.min(window, day),
    ready,
    outcome: ready ? v.outcome : ('measuring' as const),
    metric: 'ai_share' as const,
    pct: shareChange(v),
    z: Math.round(v.z * 100) / 100,
    baseline: null,
    expect: null,
    before: { hits: v.before.hits, runs: v.before.n },
    after: { hits: v.after.hits, runs: v.after.n },
    series: {
      before: perRun(v.used.before),
      after: perRun(v.used.after),
      expected: [] as number[],
    },
    spike: null,
    reason: !ready
      ? `Measuring, day ${day} of ${window}.`
      : judged.length
        ? v.reason
        : 'Profile tasks are done by hand: there are no answers to compare.',
  };
}
