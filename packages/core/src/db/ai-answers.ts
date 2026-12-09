import { schema } from '@seoagentmcp/db';
import { and, eq, sql } from 'drizzle-orm';
import {
  type AnswerBrand,
  type AnswerStatus,
  analyzeAnswer,
  type BrandProfile,
  brandProfile,
  type Citation,
  DEFAULT_LOCALE,
  draftPrompts,
  type Engine,
  type Intent,
  isBrandPrompt,
  isOwnHost,
  namesBrand,
  nearestQuery,
  ownUrlPrefixes,
  promptKey,
  runDue,
  STALE_DAYS,
  splitByBrand,
} from '../ai-answers.ts';
import {
  citedSources,
  claimCounts,
  newCompetitors,
  openPromptIds,
  shareOfVoice,
} from '../ai-insights.ts';
import { addDays } from '../dates.ts';
import { normalizePath } from '../normalize-path.ts';
import { hostOf } from '../referrer.ts';
import { getSite } from './entities.ts';
import { dataWindow, rows } from './report.ts';
import { getSiteContext } from './site-context.ts';
import type { Tenant } from './tenant.ts';

const a = schema.aiAnswers;
const p = schema.aiPrompts;

export type SiteRef = {
  id: string;
  domain: string;
  profile: BrandProfile;
  context: Map<string, string>;
  ownUrls: string[];
};

export async function siteRef(t: Tenant, domain: string): Promise<SiteRef | null> {
  const [site, entries] = await Promise.all([getSite(t, domain), getSiteContext(t, domain)]);
  if (!site) return null;
  const context = new Map((entries ?? []).map((c) => [c.key, c.value]));
  return {
    id: site.id,
    domain: site.domain,
    profile: brandProfile(
      site.domain,
      site.display_name,
      context.get('competitors') ?? '',
      context.get('brand_names') ?? '',
    ),
    context,
    ownUrls: ownUrlPrefixes(context.get('own_urls') ?? ''),
  };
}

export type PromptInput = {
  text: string;
  intent: Intent;
  origin?: 'observed' | 'generated' | undefined;
  source?: 'gsc' | 'context' | 'sales' | 'support' | 'community' | 'other' | undefined;
  segment?: string | undefined;
  locales?: string[] | undefined;
  query?: string | null | undefined;
  demand?: number | null | undefined;
};

export const promptRows = (t: Tenant, siteId: string) =>
  t.db.select().from(p).where(eq(p.siteId, siteId)).orderBy(p.createdAt, p.id);

export async function saveAiPrompts(t: Tenant, domain: string, list: PromptInput[]) {
  const site = await siteRef(t, domain);
  if (!site) return null;
  const seen = new Set((await promptRows(t, site.id)).map((r) => promptKey(r.text)));
  const queries = list.length ? await topQueries(t, site.id) : [];
  const saved: { id: string; text: string }[] = [];
  const duplicates: string[] = [];
  for (const input of list) {
    const text = input.text.trim().replace(/\s+/g, ' ');
    const key = promptKey(text);
    if (!key || seen.has(key)) {
      duplicates.push(text);
      continue;
    }
    seen.add(key);
    const near = input.query === undefined ? nearestQuery(text, queries) : null;
    const [row] = await t.db
      .insert(p)
      .values({
        siteId: site.id,
        text,
        intent: input.intent,
        origin: input.origin ?? 'generated',
        source: input.source ?? 'context',
        segment: input.segment ?? null,
        locales: input.locales ?? [],
        query: input.query ?? near?.query ?? null,
        demand: input.demand ?? near?.impressions ?? null,
        isBrand: input.intent === 'brand' || isBrandPrompt(text, site.profile),
      })
      .returning({ id: p.id });
    if (row) saved.push({ id: row.id, text });
  }
  return { saved, duplicates };
}

const TOP_QUERIES = 300;

async function topQueries(t: Tenant, siteId: string) {
  const w = await dataWindow(t);
  return rows<{ query: string; impressions: number }>(
    t,
    sql`select query, sum(impressions) impressions from gsc_daily
      where site_id = ${siteId} and date between ${w.cur.from} and ${w.cur.to}
      group by query order by impressions desc limit ${TOP_QUERIES}`,
  );
}

export async function suggestAiPrompts(
  t: Tenant,
  domain: string,
  questions: { text: string; source: 'sales' | 'support' | 'community' | 'other' }[] = [],
) {
  const site = await siteRef(t, domain);
  if (!site) return null;
  const existing = (await promptRows(t, site.id)).map((r) => r.text);
  const queries = await topQueries(t, site.id);
  const drafts = draftPrompts({
    name: site.profile.terms.find((x) => !x.includes('.')) ?? site.domain,
    product: site.context.get('product') ?? '',
    audience: site.context.get('audience') ?? '',
    competitors: site.profile.competitors.map((c) => c.domain),
    queries,
    existing: [...existing, ...questions.map((q) => q.text)],
  });
  const asked = questions.map((q) => ({
    text: q.text,
    intent: 'how' as const,
    origin: 'observed' as const,
    source: q.source,
    query: null,
    demand: null,
  }));
  return { drafts: [...asked, ...drafts], saved: existing.length };
}

export type Due = {
  prompt_id: string;
  prompt: string;
  engine: Engine;
  locale: string;
  reason: 'new' | 'repeat';
  last_run: string | null;
};

// A provider waits a day longer than the schedule for a slot the agent has answered before.
export async function aiRunsDue(
  t: Tenant,
  domain: string,
  opts: {
    engines: readonly Engine[];
    collector: 'agent' | 'provider';
    now: string;
    limit?: number;
  },
): Promise<Due[] | null> {
  const site = await siteRef(t, domain);
  if (!site) return null;
  const prompts = (await promptRows(t, site.id)).filter((r) => r.active);
  const runs = await t.db
    .select({
      promptId: a.promptId,
      engine: a.engine,
      locale: a.locale,
      collector: a.collector,
      at: a.answeredAt,
      status: a.status,
      mentioned: a.mentioned,
      cited: a.cited,
    })
    .from(a)
    .where(eq(a.siteId, site.id))
    .orderBy(a.answeredAt);
  const bySlot = new Map<string, typeof runs>();
  for (const r of runs) {
    const k = `${r.promptId}|${r.engine}|${r.locale}`;
    bySlot.set(k, [...(bySlot.get(k) ?? []), r]);
  }
  const due: (Due & { demand: number })[] = [];
  for (const prompt of prompts)
    for (const locale of prompt.locales.length ? prompt.locales : [DEFAULT_LOCALE])
      for (const engine of opts.engines) {
        const slot = bySlot.get(`${prompt.id}|${engine}|${locale}`) ?? [];
        const agentDelivers =
          opts.collector === 'provider' && slot.some((r) => r.collector === 'agent');
        const reason = runDue(slot, opts.now, agentDelivers ? 1 : 0);
        if (reason)
          due.push({
            prompt_id: prompt.id,
            prompt: prompt.text,
            engine,
            locale,
            reason,
            last_run: slot.at(-1)?.at ?? null,
            demand: prompt.demand ?? 0,
          });
      }
  return due
    .sort((x, y) => Number(y.reason === 'new') - Number(x.reason === 'new') || y.demand - x.demand)
    .slice(0, opts.limit ?? 40)
    .map(({ demand: _, ...d }) => d);
}

export type AnswerInput = {
  prompt_id: string;
  engine: Engine;
  model?: string | undefined;
  answered_at: string;
  status: AnswerStatus;
  text?: string | undefined;
  citations: Citation[];
  brands?: AnswerBrand[] | undefined;
  claims?:
    | { text: string; fact_key: string; verdict: string; source_url?: string | undefined }[]
    | undefined;
  logged_in?: boolean | undefined;
  locale?: string | undefined;
};

export type AnswerSource = {
  collector: 'agent' | 'provider';
  surface: 'ui' | 'api';
  costUsd: number;
};

const DAY_MS = 864e5;
const OLDEST_MS = 730 * DAY_MS;

// A repeat of the same prompt, engine, locale and collector in one slot replaces the earlier row. The slot is
// the hour for scheduled providers and the minute for agents, whose back-to-back passes are separate samples.
export async function recordAiAnswers(
  t: Tenant,
  domain: string,
  list: AnswerInput[],
  source: AnswerSource,
  now = new Date(),
) {
  const nowMs = now.getTime();
  const site = await siteRef(t, domain);
  if (!site) return null;
  const known = new Set((await promptRows(t, site.id)).map((r) => r.id));
  const rejected: { index: number; reason: string }[] = [];
  let saved = 0;
  for (const [index, answer] of list.entries()) {
    if (!known.has(answer.prompt_id)) {
      rejected.push({ index, reason: 'unknown prompt_id' });
      continue;
    }
    const answeredAt = Date.parse(answer.answered_at);
    if (Number.isNaN(answeredAt) || answeredAt > nowMs + DAY_MS || answeredAt < nowMs - OLDEST_MS) {
      rejected.push({ index, reason: 'answered_at is not a date within the last two years' });
      continue;
    }
    const text = answer.text ?? '';
    const found = analyzeAnswer(site.profile, {
      text,
      citations: answer.citations,
      brands: answer.brands,
    });
    const at = new Date(answer.answered_at).toISOString();
    const set = {
      model: answer.model ?? null,
      surface: source.surface,
      status: answer.status,
      answeredAt: at,
      text,
      citations: found.citations,
      brands: answer.brands ?? [],
      claims: (answer.claims ?? []).map((c) => ({ ...c })),
      mentioned: found.mentioned,
      cited: found.cited,
      competitors: found.competitors,
      recommended: found.recommended,
      loggedIn: answer.logged_in ?? null,
      costUsd: source.costUsd,
    };
    await t.db
      .insert(a)
      .values({
        ...set,
        siteId: site.id,
        promptId: answer.prompt_id,
        engine: answer.engine,
        locale: answer.locale ?? DEFAULT_LOCALE,
        collector: source.collector,
        hour: at.slice(0, source.collector === 'agent' ? 16 : 13),
      })
      .onConflictDoUpdate({ target: [a.promptId, a.engine, a.locale, a.collector, a.hour], set });
    saved += 1;
  }
  return { saved, rejected };
}

export const WINDOW_DAYS = 28;

export type AnswerRow = {
  promptId: string;
  engine: string;
  locale: string;
  collector: string;
  model: string | null;
  status: string;
  at: string;
  mentioned: boolean;
  cited: boolean;
  recommended: boolean | null;
  competitors: string[];
  citations: Citation[];
  brands: AnswerBrand[];
  claims: { text: string; fact_key: string; verdict: string; source_url?: string | undefined }[];
  brand: boolean;
};

export const loadAnswers = (t: Tenant, siteId: string, from: string) =>
  t.db
    .select({
      promptId: a.promptId,
      engine: a.engine,
      locale: a.locale,
      collector: a.collector,
      model: a.model,
      status: a.status,
      at: a.answeredAt,
      mentioned: a.mentioned,
      cited: a.cited,
      recommended: a.recommended,
      competitors: a.competitors,
      citations: a.citations,
      brands: a.brands,
      claims: a.claims,
      brand: p.isBrand,
    })
    .from(a)
    .innerJoin(p, eq(p.id, a.promptId))
    .where(and(eq(a.siteId, siteId), sql`${a.answeredAt} >= ${from}`))
    .orderBy(a.answeredAt) as Promise<AnswerRow[]>;

export const lastPerDay = (list: AnswerRow[]) => {
  const m = new Map<string, AnswerRow>();
  for (const r of list) m.set(`${r.promptId}|${r.engine}|${r.locale}|${r.at.slice(0, 10)}`, r);
  return [...m.values()];
};

export const seen = (r: AnswerRow) => r.mentioned || r.cited;

const outcomeOf = (r: Pick<AnswerRow, 'status' | 'recommended' | 'cited' | 'mentioned'>) =>
  r.status !== 'ok'
    ? r.status
    : r.recommended
      ? 'recommended'
      : r.cited
        ? 'cited'
        : r.mentioned
          ? 'mentioned'
          : 'absent';

const slotKey = (r: AnswerRow) => `${r.promptId}|${r.engine}|${r.locale}`;

/** Latest answer per prompt, engine and locale, however old: the state the screen and the agent start from. */
export const currentState = (daily: AnswerRow[]) => [
  ...new Map(daily.map((r) => [slotKey(r), r])).values(),
];

/** Every pass of each slot's latest day: the sample the hit rate is taken over. */
export const latestPasses = (all: AnswerRow[]) => {
  const last = new Map(all.map((r) => [slotKey(r), r.at.slice(0, 10)]));
  return all.filter((r) => last.get(slotKey(r)) === r.at.slice(0, 10));
};

const OUTCOME_RANK = [
  'failed',
  'timeout',
  'signed_out',
  'absent',
  'mentioned',
  'cited',
  'recommended',
];
const bestOutcome = (passes: AnswerRow[]) =>
  passes
    .map(outcomeOf)
    .reduce((x, y) => (OUTCOME_RANK.indexOf(y) > OUTCOME_RANK.indexOf(x) ? y : x));

export function visibilityTrend(daily: AnswerRow[]) {
  const points = new Map<
    string,
    { engine: string; date: string; prompts: number; visible: number; cited: number }
  >();
  for (const r of daily) {
    if (r.brand || r.status !== 'ok') continue;
    const date = r.at.slice(0, 10);
    const k = `${r.engine}|${date}`;
    const cur = points.get(k) ?? { engine: r.engine, date, prompts: 0, visible: 0, cited: 0 };
    cur.prompts += 1;
    if (seen(r)) cur.visible += 1;
    if (r.cited) cur.cited += 1;
    points.set(k, cur);
  }
  return [...points.values()].sort(
    (x, y) => x.date.localeCompare(y.date) || x.engine.localeCompare(y.engine),
  );
}

const siteChanges = (t: Tenant, siteId: string, from: string) =>
  t.db
    .select({ date: schema.changes.date, title: schema.changes.title })
    .from(schema.changes)
    .where(
      and(
        eq(schema.changes.siteId, siteId),
        eq(schema.changes.pending, false),
        sql`${schema.changes.date} >= ${from}`,
      ),
    )
    .orderBy(schema.changes.date)
    .limit(40);

// Per engine the latest run day is compared with the one before; `headline.non_brand` is the figure to watch.
// note: reads the site's whole answer history, fine to ~20k rows; aggregate per day in SQL past that.
const squash = (s: string) =>
  s
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

// note: a rival's own site is found by its host label matching a brand name, so a brand on an unrelated domain reads as a source.
function gapSources(runs: AnswerRow[], domain: string, profile: BrandProfile) {
  const rivals = (r: AnswerRow) =>
    r.brands.filter((b) => !namesBrand(profile, b.name)).map((b) => b.name);
  const names = [...new Set(runs.flatMap(rivals).map(squash))].filter((n) => n.length >= 4);
  const hosts = [...new Set(runs.flatMap((r) => r.citations.map((c) => hostOf(c.url))))];
  const own = hosts.filter((h) => {
    const label = squash(h.replace(/^www\./, '').split('.')[0] ?? '');
    return label.length >= 4 && names.some((n) => n.includes(label) || label.includes(n));
  });
  return citedSources(
    runs.map((r) => ({ ...r, competitors: [...r.competitors, ...rivals(r)] })),
    domain,
    [...profile.competitors.map((c) => c.domain), ...own],
  ).slice(0, 25);
}

export async function getAiVisibility(t: Tenant, domain: string, today: string) {
  const site = await siteRef(t, domain);
  if (!site) return null;
  const [history, prompts] = await Promise.all([
    loadAnswers(t, site.id, '0'),
    promptRows(t, site.id),
  ]);
  const live = new Set(prompts.filter((p) => p.active).map((p) => p.id));
  const all = history.filter((r) => live.has(r.promptId));
  const daily = lastPerDay(all);
  const current = currentState(daily);
  const passes = latestPasses(all);
  const nonBrand = passes.filter((r) => !r.brand);
  const text = new Map(prompts.map((r) => [r.id, r.text]));
  const key = (r: AnswerRow) => `${r.promptId}|${r.locale}`;
  const engines = [...new Set(all.map((r) => r.engine))].sort().map((engine) => {
    const own = daily.filter((r) => r.engine === engine);
    const dates = [...new Set(own.map((r) => r.at.slice(0, 10)))].sort().reverse();
    const on = (list: AnswerRow[], date: string | undefined) =>
      list.filter((r) => r.engine === engine && r.at.slice(0, 10) === date && r.status === 'ok');
    const run = (date: string | undefined) => on(own, date);
    const [latestDate, prevDate] = dates;
    const latest = run(latestDate);
    const prev = run(prevDate);
    const before = new Map(prev.map((r) => [key(r), seen(r)]));
    const earlier = new Set(
      own
        .filter((r) => r.at.slice(0, 10) < (latestDate ?? ''))
        .flatMap((r) => r.citations.map((c) => hostOf(c.url))),
    );
    const hosts = new Map<string, number>();
    for (const r of latest)
      for (const h of new Set(r.citations.map((c) => hostOf(c.url))))
        if (!isOwnHost(h, domain)) hosts.set(h, (hosts.get(h) ?? 0) + 1);
    const tally = (list: AnswerRow[]) => ({ prompts: list.length, hits: list.filter(seen).length });
    const tallyDay = (date: string) => tally(on(all, date));
    const names = (list: AnswerRow[]) => list.map((r) => text.get(r.promptId) ?? '');
    return {
      engine,
      collectors: [...new Set(own.map((r) => r.collector))].sort(),
      models: [...new Set(own.flatMap((r) => (r.model ? [r.model] : [])))].sort(),
      latest: { date: latestDate ?? '', ...tallyDay(latestDate ?? '') },
      previous: prevDate ? { date: prevDate, ...tallyDay(prevDate) } : null,
      gained: names(latest.filter((r) => seen(r) && before.get(key(r)) === false)),
      lost: names(latest.filter((r) => !seen(r) && before.get(key(r)) === true)),
      new_hosts: prevDate ? [...hosts.keys()].filter((h) => !earlier.has(h)).sort() : [],
      competitors: [...hosts]
        .map(([host, answers]) => ({ host, answers }))
        .sort((x, y) => y.answers - x.answers || x.host.localeCompare(y.host))
        .slice(0, 8),
    };
  });
  const result = new Map<string, Record<string, string>>();
  const rate = new Map<string, Record<string, { hits: number; passes: number }>>();
  const checked = new Map<string, string>();
  for (const r of current) {
    const own = passes.filter((x) => slotKey(x) === slotKey(r));
    result.set(r.promptId, { ...result.get(r.promptId), [r.engine]: bestOutcome(own) });
    const ok = own.filter((x) => x.status === 'ok');
    rate.set(r.promptId, {
      ...rate.get(r.promptId),
      [r.engine]: { hits: ok.filter(seen).length, passes: ok.length },
    });
    const at = r.at.slice(0, 10);
    if (at > (checked.get(r.promptId) ?? '')) checked.set(r.promptId, at);
  }
  const checkedAt = all.at(-1)?.at.slice(0, 10) ?? null;
  const brandPrompts = new Set(prompts.filter((r) => r.isBrand).map((r) => r.id));
  const byId = new Map(prompts.map((r) => [r.id, r]));
  const firstDay = all[0]?.at.slice(0, 10);
  return {
    answers: all.length,
    checked_at: checkedAt,
    stale: checkedAt !== null && checkedAt < addDays(today, -STALE_DAYS),
    headline: splitByBrand(passes),
    trend: visibilityTrend(history),
    changes: firstDay ? await siteChanges(t, site.id, addDays(firstDay, -7)) : [],
    share_of_voice: shareOfVoice(nonBrand, site.profile),
    sources: gapSources(nonBrand, site.domain, site.profile),
    open_prompts: openPromptIds(current, brandPrompts)
      .map((id) => ({
        prompt_id: id,
        text: byId.get(id)?.text ?? '',
        demand: byId.get(id)?.demand ?? null,
      }))
      .sort((x, y) => (y.demand ?? 0) - (x.demand ?? 0))
      .slice(0, 10),
    new_competitors: newCompetitors(daily, site.profile),
    wrong_claims: claimCounts(current, domain),
    engines,
    prompts: prompts.map((r) => ({
      id: r.id,
      text: r.text,
      intent: r.intent as Intent,
      origin: r.origin as 'observed' | 'generated',
      brand: r.isBrand,
      query: r.query,
      demand: r.demand,
      checked: checked.get(r.id) ?? null,
      result: result.get(r.id) ?? {},
      rate: rate.get(r.id) ?? {},
    })),
  };
}

export async function getAiPromptRuns(t: Tenant, domain: string, promptId: string) {
  const site = await siteRef(t, domain);
  if (!site) return null;
  const prompt = (await promptRows(t, site.id)).find((r) => r.id === promptId);
  if (!prompt) return null;
  const list = await t.db
    .select({
      engine: a.engine,
      locale: a.locale,
      status: a.status,
      at: a.answeredAt,
      text: a.text,
      mentioned: a.mentioned,
      cited: a.cited,
      recommended: a.recommended,
      competitors: a.competitors,
      citations: a.citations,
    })
    .from(a)
    .where(eq(a.promptId, promptId))
    .orderBy(sql`${a.answeredAt} desc`)
    .limit(100);
  return {
    site: domain,
    prompt: { id: prompt.id, text: prompt.text, intent: prompt.intent as Intent },
    runs: list.map((r) => ({
      engine: r.engine,
      locale: r.locale,
      at: r.at,
      outcome: outcomeOf(r),
      text: r.text,
      competitors: r.competitors,
      links: [...new Set(r.citations.map((c) => hostOf(c.url)))].filter(Boolean),
    })),
  };
}

/** Re-reads stored answers after the brand names or competitors change; recording only reads them once. */
export async function reanalyzeAiAnswers(t: Tenant, domain: string) {
  const site = await siteRef(t, domain);
  if (!site) return null;
  const [list, prompts] = await Promise.all([
    t.db
      .select({
        id: a.id,
        text: a.text,
        citations: a.citations,
        brands: a.brands,
        mentioned: a.mentioned,
        cited: a.cited,
        recommended: a.recommended,
        competitors: a.competitors,
      })
      .from(a)
      .where(eq(a.siteId, site.id)),
    promptRows(t, site.id),
  ]);
  const updates = [];
  let answers = 0;
  for (const r of list) {
    const f = analyzeAnswer(site.profile, r);
    if (
      f.mentioned === r.mentioned &&
      f.cited === r.cited &&
      f.recommended === r.recommended &&
      f.competitors.join() === r.competitors.join()
    )
      continue;
    answers += 1;
    updates.push(
      t.db
        .update(a)
        .set({
          mentioned: f.mentioned,
          cited: f.cited,
          recommended: f.recommended,
          competitors: f.competitors,
        })
        .where(eq(a.id, r.id)),
    );
  }
  let brand = 0;
  for (const r of prompts) {
    const isBrand = r.intent === 'brand' || isBrandPrompt(r.text, site.profile);
    if (isBrand === r.isBrand) continue;
    brand += 1;
    updates.push(t.db.update(p).set({ isBrand }).where(eq(p.id, r.id)));
  }
  for (let i = 0; i < updates.length; i += 50) {
    const [first, ...rest] = updates.slice(i, i + 50);
    if (first) await t.db.batch([first, ...rest]);
  }
  return { answers, prompts: brand };
}

export async function getAiCitedPages(t: Tenant, domain: string) {
  const site = await siteRef(t, domain);
  if (!site) return null;
  const all = await loadAnswers(t, site.id, '0');
  const cited = new Map<string, { date: string; answers: number }>();
  for (const r of all.filter((x) => x.status === 'ok'))
    for (const path of new Set(
      r.citations.filter((c) => isOwnHost(hostOf(c.url), domain)).map((c) => normalizePath(c.url)),
    )) {
      const prev = cited.get(path);
      cited.set(path, { date: prev?.date ?? r.at.slice(0, 10), answers: (prev?.answers ?? 0) + 1 });
    }
  if (!cited.size) return [];
  const firstOf = async (query: ReturnType<typeof sql>) =>
    new Map((await rows<{ path: string; d: string }>(t, query)).map((x) => [x.path, x.d]));
  const [oai, user, bing] = await Promise.all([
    firstOf(
      sql`select path, min(date) d from ai_crawler_daily where site_id = ${site.id} and bot = 'OAI-SearchBot' group by path`,
    ),
    firstOf(
      sql`select path, min(date) d from ai_crawler_daily where site_id = ${site.id} and bot = 'ChatGPT-User' group by path`,
    ),
    firstOf(
      sql`select path, min(date) d from bing_page_stats where site_id = ${site.id} and impressions > 0 group by path`,
    ),
  ]);
  return [...cited]
    .map(([path, c]) => ({
      path,
      cited: c.date,
      cited_answers: c.answers,
      oai_search_bot: oai.get(path) ?? null,
      chatgpt_user: user.get(path) ?? null,
      bing: bing.get(path) ?? null,
    }))
    .sort((x, y) => y.cited_answers - x.cited_answers || x.path.localeCompare(y.path))
    .slice(0, 20);
}

export async function getPageAiAnswers(t: Tenant, domain: string, path: string, today: string) {
  const site = await siteRef(t, domain);
  if (!site) return null;
  const recent = (
    await loadAnswers(t, site.id, `${addDays(today, -WINDOW_DAYS)}T00:00:00.000Z`)
  ).filter((r) => r.status === 'ok');
  if (!recent.length) return null;
  const engines = new Map<string, number>();
  for (const r of recent)
    if (r.citations.some((c) => isOwnHost(hostOf(c.url), domain) && normalizePath(c.url) === path))
      engines.set(r.engine, (engines.get(r.engine) ?? 0) + 1);
  return {
    answers: [...engines.values()].reduce((n, v) => n + v, 0),
    by_engine: [...engines]
      .map(([engine, answers]) => ({ engine, answers }))
      .sort((x, y) => y.answers - x.answers),
  };
}
