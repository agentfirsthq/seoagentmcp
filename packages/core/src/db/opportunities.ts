import {
  type EvidenceRef,
  evidenceId,
  type SiteTuned,
  type TaskLever,
  tuningFor,
} from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { CANNIBAL, type Cannibal, findCannibals, type QueryWeek } from '../cannibal.ts';
import { expectedCtr } from '../ctr.ts';
import { addDays, daysBetween, toIsoDate } from '../dates.ts';
import {
  type Demand,
  findMissingPages,
  MISSING_PAGE,
  type MissingPage,
  type QueryLanding,
} from '../missing-page.ts';
import { isWeakNewPage } from '../new-page.ts';
import { expectedPageCtr, type QueryRow } from '../query-class.ts';
import {
  gateBySite,
  type SiteIndex,
  type SiteReach,
  type SiteState,
  type SiteVolume,
  siteStates,
} from '../site-state.ts';
import {
  boardTasks,
  type Candidate,
  contentGain,
  gainWeek,
  pageKey,
  perWeek,
  revertGain,
  snippetGain,
  TASK_LIMITS,
} from '../tasks.ts';
import {
  findTitleMismatches,
  type PageText,
  type QueryPage,
  TITLE_MISMATCH,
  type TitleMismatch,
} from '../title-mismatch.ts';
import { metricName } from '../verdict.ts';
import { siteRef } from './ai-answers.ts';
import { aiOpportunities, aiTaskKey } from './ai-insights.ts';
import { pctText } from './changes.ts';
import { dropCauses } from './drop-alerts.ts';
import { listChanges, representatives } from './entities.ts';
import { saveEvidence } from './evidence.ts';
import { chunks } from './import.ts';
import { getIndexProblems, INDEX_CLICK_DAYS, type IndexProblem } from './index-status.ts';
import { queryPositions, shippedNewPages } from './new-pages.ts';
import { dataWindow, rows } from './report.ts';
import { readTuning } from './settings.ts';
import { owned, ownedSites, type Tenant } from './tenant.ts';

type TasksOf = (site: string) => SiteTuned['tasks'];

// Opportunities become board tasks keyed by kind and page, so a task keeps its id across daily
// refreshes; only untouched (`new`) tasks are rewritten or dropped.
export const OPPORTUNITY_KINDS = [
  'snippet',
  'content',
  'decay',
  'revert',
  'not_indexed',
  'missing_page',
  'missing_section',
  'link_new_page',
  'weak_new_page',
  'cannibal',
  'query_title_mismatch',
  'ai_own',
  'ai_contest',
  'ai_claim',
  'ai_tech',
  'ai_fact',
  'ai_earn',
  'site_drop',
  'site_index',
] as const;
export type OpportunityKind = (typeof OPPORTUNITY_KINDS)[number];
const TASK_KIND = {
  snippet: 'opportunity',
  content: 'opportunity',
  decay: 'drop',
  revert: 'change',
  not_indexed: 'index',
  missing_page: 'opportunity',
  missing_section: 'opportunity',
  link_new_page: 'opportunity',
  weak_new_page: 'opportunity',
  cannibal: 'opportunity',
  query_title_mismatch: 'opportunity',
  ai_own: 'opportunity',
  ai_contest: 'opportunity',
  ai_claim: 'opportunity',
  ai_tech: 'index',
  ai_fact: 'opportunity',
  ai_earn: 'source',
  site_drop: 'drop',
  site_index: 'index',
} as const;
const LEVER: Record<OpportunityKind, TaskLever> = {
  snippet: 'snippet',
  content: 'content',
  decay: 'content',
  revert: 'revert',
  not_indexed: 'indexing',
  missing_page: 'content',
  missing_section: 'content',
  link_new_page: 'links',
  weak_new_page: 'links',
  cannibal: 'query_intent',
  query_title_mismatch: 'query_intent',
  ai_own: 'ai',
  ai_contest: 'ai',
  ai_claim: 'ai',
  ai_tech: 'indexing',
  ai_fact: 'ai',
  ai_earn: 'ai',
  site_drop: 'site',
  site_index: 'indexing',
};
const HYPOTHESIS: Record<TaskLever, string> = {
  snippet:
    "A title and description that answer the page's main queries raise CTR at the same position.",
  content: 'Covering what the pages above it cover lifts the page to the top 5.',
  indexing: 'Once Google indexes the page, it earns impressions for its queries.',
  hreflang: 'Correct language alternates show each searcher the version in their language.',
  links: 'Internal links from related pages help Google find and rank the page.',
  query_intent: 'Matching the page to the intent of its queries lifts its position and CTR.',
  revert: 'Undoing the change brings back the clicks it cost.',
  site: 'A site-wide cause holds every page down, so it comes before any page edit.',
  ai: 'Clear, citable facts make AI answers name the site.',
};
const DAYS = 28;
const REVERT_LOOKBACK_DAYS = 90;

type Fact = { label: string; value: string };
export type Found = Candidate & {
  key: string;
  type: OpportunityKind;
  title: string;
  why: string;
  facts: Fact[];
  evidence: EvidenceRef[];
  landing?: string | null;
  owner?: 'human';
  hypothesis?: string;
  snooze?: { until: string; reason: string };
};

export type PageAgg = {
  domain: string;
  path: string;
  clicks: number;
  impressions: number;
  posw: number;
  p_clicks: number;
  recent: number;
  first_seen: string;
  site_recent: number;
  site_earlier: number;
};
type PageDays = { recentFrom: string; settleFrom: string };
type Hurt = {
  domain: string;
  id: string;
  title: string;
  date: string;
  path: string;
  metric: 'ctr' | 'clicks' | 'ai_share';
  before: string;
  after: string;
  pct: number;
};

const num = (n: number) => Math.round(n).toLocaleString('en-US');
const share = (r: number) => `${(r * 100).toFixed(1)}%`;
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const pageParams = (path: string) => ({ tool: 'get_pages', filter: path.toLowerCase() });
const pageRef = (site: string, path: string): EvidenceRef => ({
  id: evidenceId(site, 'rows', pageParams(path)),
  kind: 'rows',
  label: `Page ${path}, ${DAYS} days`,
});

export function pageOpportunities(p: PageAgg, days: PageDays, snippetCtr?: number): Found[] {
  const L = TASK_LIMITS;
  const position = p.impressions ? p.posw / p.impressions : null;
  const ctr = p.impressions ? p.clicks / p.impressions : 0;
  const base = { site: p.domain, path: p.path, evidence: [pageRef(p.domain, p.path)] };
  const facts: Fact[] = [
    { label: 'Page', value: p.path },
    { label: `Clicks, ${DAYS} days`, value: num(p.clicks) },
    ...(position ? [{ label: 'Position', value: position.toFixed(1) }] : []),
  ];
  const earlier = p.impressions - p.recent;
  if (earlier >= 30 && p.recent * p.site_earlier < L.goneRatio * earlier * p.site_recent) {
    return [
      {
        ...base,
        key: `decay:${p.domain}${p.path}`,
        type: 'decay',
        gain: perWeek(p.clicks, DAYS - L.goneDays),
        title: `Find out why ${p.path} left search`,
        why: `${num(earlier)} impressions in the ${DAYS - L.goneDays} days before ${days.recentFrom}, ${num(p.recent)} since, a far steeper fall than the site as a whole. Check that it is indexed and still answers its queries.`,
        facts: [...facts, { label: `Impressions since ${days.recentFrom}`, value: num(p.recent) }],
      },
    ];
  }
  const out: Found[] = [];
  const [sLo = 0, sHi = 0] = L.snippetPositions;
  const expected = position ? (snippetCtr ?? expectedCtr(position)) : 0;
  if (position && position >= sLo && position <= sHi && ctr < expected) {
    const gain = snippetGain(p.impressions, ctr, expected, DAYS);
    out.push({
      ...base,
      key: `snippet:${p.domain}${p.path}`,
      type: 'snippet',
      gain,
      title: `Rewrite the title and description of ${p.path}`,
      why: `Position ${position.toFixed(1)}, CTR ${share(ctr)} against ${share(expected)} expected for its queries there. A snippet that earns it adds about ${num(gain)} clicks a week.`,
      facts: [...facts, { label: 'CTR', value: share(ctr) }],
    });
  }
  const [cLo = 0, cHi = 0] = L.contentPositions;
  if (position && position > cLo && position <= cHi && p.first_seen < days.settleFrom) {
    const gain = contentGain(p.impressions, p.clicks, DAYS);
    out.push({
      ...base,
      key: `content:${p.domain}${p.path}`,
      type: 'content',
      gain,
      title: `Lift ${p.path} to page 1`,
      why: `Position ${position.toFixed(1)}, ${num(p.impressions)} impressions in ${DAYS} days. At position ${L.targetPosition} it gets about ${num(gain)} more clicks a week.`,
      facts: [...facts, { label: `Impressions, ${DAYS} days`, value: num(p.impressions) }],
    });
  }
  if (p.p_clicks >= DAYS && p.clicks < p.p_clicks * L.decayRatio) {
    const gain = perWeek(p.p_clicks - p.clicks, DAYS);
    out.push({
      ...base,
      key: `decay:${p.domain}${p.path}`,
      type: 'decay',
      gain,
      title: `Win back clicks on ${p.path}`,
      why: `Clicks ${pctText(p.clicks / p.p_clicks - 1)} against the previous ${DAYS} days: ${num(p.p_clicks)} → ${num(p.clicks)}. About ${num(gain)} clicks a week lost.`,
      facts: [...facts, { label: `Clicks, previous ${DAYS} days`, value: num(p.p_clicks) }],
    });
  }
  return out;
}

const revertOpportunity = (h: Hurt): Found => ({
  site: h.domain,
  path: h.path,
  urgent: true,
  key: `revert:${h.id}`,
  type: 'revert',
  gain: revertGain(h.metric, mean(JSON.parse(h.before)), mean(JSON.parse(h.after))),
  title: `Revert “${h.title}”`,
  why: `The change on ${h.date} hurt ${metricName(h.metric)}: ${pctText(h.pct, h.metric)}${h.metric === 'ai_share' ? '' : ' against expected'}. Undo it or try another version.`,
  facts: [
    { label: 'Page', value: h.path },
    { label: 'Change', value: h.id },
  ],
  evidence: [pageRef(h.domain, h.path)],
});

const indexOpportunity = (p: IndexProblem): Found => {
  const canonical = p.verdict === 'PASS';
  return {
    site: p.domain,
    path: p.path,
    urgent: true,
    key: `not_indexed:${p.domain}${p.path}`,
    type: 'not_indexed',
    gain: perWeek(p.clicks, INDEX_CLICK_DAYS),
    title: canonical
      ? `Google picked another canonical for ${p.path}`
      : `Get ${p.path} back into Google's index`,
    why: canonical
      ? `URL Inspection on ${p.date}: Google indexes ${p.google_canonical} instead of the declared ${p.user_canonical}. Fix duplicates and internal links, or the canonical tag.`
      : `URL Inspection on ${p.date}: ${p.coverage_state ?? p.verdict ?? 'not indexed'}. ${p.money ? 'It is a money page. ' : ''}${num(p.clicks)} clicks in the last ${INDEX_CLICK_DAYS} days are at stake.`,
    facts: [
      { label: 'Page', value: p.path },
      { label: 'Coverage', value: p.coverage_state ?? p.verdict ?? 'unknown' },
      { label: `Clicks, ${INDEX_CLICK_DAYS} days`, value: num(p.clicks) },
    ],
    evidence: [pageRef(p.domain, p.path)],
  };
};

const missingOpportunity = (domain: string, m: MissingPage): Found => {
  const n = m.queries.length;
  const list = m.queries
    .map((q) =>
      q.volume !== null
        ? `${q.query} (${num(q.volume)}/mo)`
        : `${q.query} (${num(q.impressions)} impr, pos ${q.position})`,
    )
    .join('; ');
  const lands = m.landing === '/' ? 'the home page' : m.landing;
  const queries = { label: 'Queries', value: list };
  if (m.source === 'gsc' && m.landing && m.impressions < MISSING_PAGE.sectionBelow)
    return {
      site: domain,
      path: m.landing,
      gain: m.gain,
      key: `missing_section:${domain}${m.path}`,
      type: 'missing_section',
      title: `Add a section on ${m.landing} for "${m.queries[0]?.query ?? m.path}"`,
      why: `${n} ${n === 1 ? 'query' : 'queries'}, ${num(m.impressions)} impressions in ${MISSING_PAGE.days} days, land on ${lands} past page 1. Too little demand for a new page: answer them in an H2 section there.`,
      facts: [
        { label: 'Page', value: m.landing },
        queries,
        { label: `Impressions, ${MISSING_PAGE.days} days`, value: num(m.impressions) },
      ],
      evidence: [pageRef(domain, m.landing)],
    };
  return {
    site: domain,
    path: m.path,
    landing: m.landing,
    gain: m.gain,
    key: `missing_page:${domain}${m.path}`,
    type: 'missing_page',
    title: `Create ${m.path}`,
    why:
      m.source === 'gsc'
        ? `${n} ${n === 1 ? 'query' : 'queries'}, ${num(m.impressions)} impressions in ${MISSING_PAGE.days} days, now land on ${lands} past page 1. No page on the site is about them.`
        : `${n} ${n === 1 ? 'query' : 'queries'}, ${num(m.volume)} searches a month (${m.demandSource}), no impressions yet and no page about them.`,
    facts: [
      { label: 'New page', value: m.path },
      ...(m.landing ? [{ label: 'Lands on', value: m.landing }] : []),
      queries,
      m.source === 'gsc'
        ? { label: `Impressions, ${MISSING_PAGE.days} days`, value: num(m.impressions) }
        : { label: 'Searches a month', value: num(m.volume) },
      {
        label: 'Demand source',
        value: m.source === 'agent' ? `agent: ${m.demandSource}` : m.source,
      },
    ],
    evidence: m.landing ? [pageRef(domain, m.landing)] : [],
  };
};

const cannibalOpportunity = (domain: string, c: Cannibal): Found => ({
  site: domain,
  path: c.leader,
  key: `cannibal:${domain}:${c.query}`,
  type: 'cannibal',
  gain: c.gain,
  title: `Pick one page for "${c.query}"`,
  why: `${c.paths.length} pages take turns ranking for "${c.query}": the leading page changed ${c.flips} times in ${DAYS} days, so Google splits the clicks. Merge them, or make one the clear target with internal links and a canonical.`,
  facts: [
    { label: 'Query', value: c.query },
    {
      label: 'Pages',
      value: c.paths.map((p) => `${p.path} (${num(p.impressions)} impr.)`).join(', '),
    },
    { label: `Impressions, ${DAYS} days`, value: num(c.impressions) },
  ],
  evidence: c.paths.map((p) => pageRef(domain, p.path)),
});

const titleMismatchOpportunity = (domain: string, m: TitleMismatch): Found => ({
  site: domain,
  path: m.path,
  key: `query_title_mismatch:${domain}:${m.path}`,
  type: 'query_title_mismatch',
  gain: m.gain,
  title: `Put "${m.query}" in the title of ${m.path}`,
  why: `"${m.query}" brings ${share(m.share)} of the page's impressions and neither its title nor H1 has the query's words, so a title that does should earn about ${num(m.gain)} more clicks a week.`,
  facts: [
    { label: 'Query', value: m.query },
    { label: 'Share of impressions', value: share(m.share) },
    { label: 'Position', value: m.position.toFixed(1) },
    { label: 'Clicks', value: num(m.clicks) },
    { label: 'Current title', value: m.title ?? '(no title)' },
    {
      label: 'Proposed title',
      value: `${m.proposed} (${m.proposedChars} chars, ~${m.proposedPx} px)`,
    },
  ],
  evidence: [pageRef(domain, m.path)],
});

async function missingPages(
  t: Tenant,
  w: { from: string; to: string },
  tasksOf: TasksOf,
  domain?: string,
) {
  const [landings, totals, demand, open] = await Promise.all([
    rows<QueryLanding & { domain: string }>(
      t,
      sql`with q as (
          select site_id, query from gsc_daily
          where site_id in ${ownedSites(t, domain)} and date between ${w.from} and ${w.to}
          group by 1, 2 having sum(position * impressions) > ${MISSING_PAGE.minPosition} * sum(impressions))
        select sites.domain, d.query, d.path, sum(d.clicks) clicks, sum(d.impressions) impressions,
          sum(d.position * d.impressions) posw
        from gsc_daily d join q using (site_id, query) join sites on sites.id = d.site_id
        where d.date between ${w.from} and ${w.to}
        group by 1, 2, 3`,
    ),
    rows<{ domain: string; impressions: number; paths: string }>(
      t,
      sql`with known as (
          select site_id, path from gsc_page_daily where site_id in ${ownedSites(t, domain)}
          union select site_id, path from index_status where site_id in ${ownedSites(t, domain)})
        select sites.domain,
          (select sum(impressions) from gsc_page_daily p where p.site_id = sites.id
            and p.date between ${w.from} and ${w.to}) impressions,
          json_group_array(known.path) filter (where known.path is not null) paths
        from sites left join known on known.site_id = sites.id
        where ${owned(t, domain)} group by sites.id`,
    ),
    rows<Demand & { domain: string }>(
      t,
      sql`select sites.domain, k.query, k.volume, k.source from keyword_demand k
        join sites on sites.id = k.site_id where ${owned(t, domain)}
          and not exists (select 1 from gsc_daily g where g.site_id = k.site_id
            and g.query = k.query and g.date between ${w.from} and ${w.to})`,
    ),
    rows<{ domain: string; status: string; path: string }>(
      t,
      sql`select sites.domain, k.status,
          substr(k.key, instr(k.key, '/')) path
        from tasks k join sites on sites.id = k.site_id
        where ${owned(t, domain)} and (k.key like 'missing_page:%' or k.key like 'missing_section:%')
          and k.status in ('agent', 'measuring')`,
    ),
  ]);
  return totals.flatMap((s) => {
    const mine = open.filter((o) => o.domain === s.domain);
    return findMissingPages({
      domain: s.domain,
      landings: landings.filter((l) => l.domain === s.domain),
      sitePaths: JSON.parse(s.paths) as string[],
      demand: demand.filter((d) => d.domain === s.domain),
      siteImpressions: s.impressions ?? 0,
      taken: mine.map((o) => o.path),
      slots: tasksOf(s.domain).missing_pages - mine.filter((o) => o.status === 'agent').length,
    }).map((m) => missingOpportunity(s.domain, m));
  });
}

async function weakNewPages(t: Tenant, domain?: string): Promise<Found[]> {
  const { pages, lastDay } = await shippedNewPages(t, domain);
  const weak = pages.filter((p) => isWeakNewPage(p, lastDay));
  return Promise.all(
    weak.map(async (p) => {
      const at = await queryPositions(t, p.siteId, p.queries);
      const queries = p.queries.map((q) => {
        const pos = at.get(q);
        return pos === undefined ? `${q} (no impressions)` : `${q} (site pos ${pos.toFixed(1)})`;
      });
      const days = daysBetween(p.indexed as string, lastDay);
      return {
        site: p.domain,
        path: p.path,
        gain: p.gain ?? 0,
        key: `weak_new_page:${p.domain}${p.path}`,
        type: 'weak_new_page' as const,
        title: `Rework ${p.path}: no impressions ${days} days after indexing`,
        why: `${p.path} shipped on ${p.deployed} and is in the index since ${p.indexed}, yet Google has not shown it once. Either the topic misses the demand or the page is too thin to rank; check the queries below and what ranks for them.`,
        facts: [
          { label: 'New page', value: p.path },
          { label: 'Shipped', value: p.deployed },
          { label: 'Indexed', value: p.indexed as string },
          { label: 'Queries', value: queries.join('; ') },
        ],
        evidence: [pageRef(p.domain, p.path)],
      };
    }),
  );
}

async function cannibals(
  t: Tenant,
  w: { from: string; to: string },
  tasksOf: TasksOf,
  domain?: string,
) {
  const list = await rows<QueryWeek & { domain: string }>(
    t,
    sql`select sites.domain, d.query, d.path,
        cast((julianday(d.date) - julianday(${w.from})) / 7 as integer) week,
        sum(d.clicks) clicks, sum(d.impressions) impressions
      from gsc_daily d join sites on sites.id = d.site_id
      where d.site_id in ${ownedSites(t, domain)} and d.date between ${w.from} and ${w.to}
      group by 1, 2, 3, 4`,
  );
  const byDomain = new Map<string, QueryWeek[]>();
  for (const r of list) {
    const mine = byDomain.get(r.domain);
    if (mine) mine.push(r);
    else byDomain.set(r.domain, [r]);
  }
  return [...byDomain].flatMap(([site, weeks]) =>
    findCannibals(weeks, { ...CANNIBAL, perSite: tasksOf(site).cannibals }).map((c) =>
      cannibalOpportunity(site, c),
    ),
  );
}

async function titleMismatches(t: Tenant, tasksOf: TasksOf, domain?: string) {
  const today = toIsoDate(new Date());
  const [queries, snaps] = await Promise.all([
    rows<QueryPage & { domain: string }>(
      t,
      sql`select sites.domain, d.path, d.query, sum(d.clicks) clicks,
          sum(d.impressions) impressions, sum(d.position * d.impressions) posw
        from gsc_daily d join sites on sites.id = d.site_id
        where d.site_id in ${ownedSites(t, domain)} and d.date >= ${addDays(today, -TITLE_MISMATCH.days)}
        group by 1, 2, 3`,
    ),
    rows<PageText & { domain: string; path: string }>(
      t,
      sql`select sites.domain, s.path, json_extract(s.snapshot, '$.title') title,
          json_extract(s.snapshot, '$.h1') h1
        from page_snapshots s join sites on sites.id = s.site_id
        where s.site_id in ${ownedSites(t, domain)}`,
    ),
  ]);
  const byDomain = new Map<string, { queries: QueryPage[]; pages: Map<string, PageText> }>();
  for (const r of queries) {
    const { domain: d, ...q } = r;
    const mine = byDomain.get(d);
    if (mine) mine.queries.push(q);
    else byDomain.set(d, { queries: [q], pages: new Map<string, PageText>() });
  }
  for (const s of snaps) {
    const mine = byDomain.get(s.domain);
    if (mine) mine.pages.set(s.path, { title: s.title, h1: s.h1 });
  }
  return [...byDomain].flatMap(([site, mine]) =>
    findTitleMismatches(mine.queries, mine.pages, {
      ...TITLE_MISMATCH,
      perSite: tasksOf(site).title_mismatches,
    }).map((m) => titleMismatchOpportunity(site, m)),
  );
}

/** Stores demand the agent measured elsewhere; a later volume for the same query replaces it. */
export async function recordKeywordDemand(t: Tenant, domain: string, keywords: Demand[]) {
  const [site] = await rows<{ id: string }>(t, sql`select id from sites where ${owned(t, domain)}`);
  if (!site) return 0;
  const k = schema.keywordDemand;
  const byQuery = new Map(keywords.map((d) => [d.query.trim().toLowerCase(), d]));
  const values = [...byQuery].map(([query, d]) => ({
    siteId: site.id,
    query,
    volume: d.volume,
    source: d.source,
  }));
  for (const part of chunks(k, values))
    await t.db
      .insert(k)
      .values(part)
      .onConflictDoUpdate({
        target: [k.siteId, k.query],
        set: {
          volume: sql`excluded.volume`,
          source: sql`excluded.source`,
          recordedAt: sql`excluded.recorded_at`,
        },
      });
  return values.length;
}

/** Pages worth working on now, best first: one task a page, at most `perSite` non-urgent a site. */
export async function findOpportunities(t: Tenant, domain?: string): Promise<Found[]> {
  const w = await dataWindow(t);
  const days: PageDays = {
    recentFrom: addDays(w.cur.to, -(TASK_LIMITS.goneDays - 1)),
    settleFrom: addDays(w.cur.to, -(TASK_LIMITS.settleDays - 1)),
  };
  const tuning = await readTuning(t);
  const tasksOf: TasksOf = (site) => tuningFor(tuning, site).tasks;
  const span = (from: string, to: string) =>
    sql`site_id in ${ownedSites(t, domain)} and date between ${from} and ${to}`;
  const pages = await rows<PageAgg>(
    t,
    sql`with c as (
        select site_id, path, sum(clicks) clicks, sum(impressions) impressions,
          sum(position * impressions) posw,
          sum(case when date >= ${days.recentFrom} then impressions else 0 end) recent
        from gsc_page_daily where ${span(w.cur.from, w.cur.to)} group by 1, 2),
      s as (
        select site_id, sum(recent) site_recent, sum(impressions - recent) site_earlier
        from c group by 1),
      f as (
        select site_id, path, min(date) first_seen
        from gsc_page_daily where ${span('0000-01-01', w.cur.to)} group by 1, 2),
      p as (
        select site_id, path, sum(clicks) p_clicks
        from gsc_page_daily where ${span(w.prev.from, w.prev.to)} group by 1, 2),
      k as (select site_id, path from c union select site_id, path from p)
      select sites.domain, k.path, coalesce(c.clicks, 0) clicks,
        coalesce(c.impressions, 0) impressions, coalesce(c.posw, 0) posw,
        coalesce(p.p_clicks, 0) p_clicks, coalesce(c.recent, 0) recent, f.first_seen,
        coalesce(s.site_recent, 0) site_recent, coalesce(s.site_earlier, 0) site_earlier
      from k join sites on sites.id = k.site_id
      left join c using (site_id, path) left join p using (site_id, path)
      left join f using (site_id, path) left join s using (site_id)
      where coalesce(c.impressions, 0) >= 30 or coalesce(p.p_clicks, 0) >= ${DAYS}`,
  );
  const today = toIsoDate(new Date());
  const hurt = await rows<Hurt>(
    t,
    sql`select sites.domain, c.id, c.title, c.date, json_extract(c.paths, '$[0]') path,
        v.metric, v.before, v.after, v.pct
      from verdicts v join changes c on c.id = v.change_id join sites on sites.id = c.site_id
      where ${owned(t, domain)} and v.outcome = 'hurt' and json_array_length(c.paths) > 0
        and c.date >= ${addDays(today, -REVERT_LOOKBACK_DAYS)}
        and v.window_days = (select max(x.window_days) from verdicts x
          where x.change_id = c.id and x.outcome <> 'measuring')`,
  );
  const snippetCtr = await querySnippetCtr(t, span(w.cur.from, w.cur.to));
  const states = siteStates(
    siteVolumes(pages),
    await siteIndex(t, today, domain),
    await siteReach(t, w.cur, domain),
  );
  const pageFound = [
    ...pages
      .flatMap((p) => pageOpportunities(p, days, snippetCtr.get(`${p.domain}${p.path}`)))
      .filter((f) => f.gain >= TASK_LIMITS.minGain),
    ...hurt.map(revertOpportunity),
    ...(await getIndexProblems(t, domain)).map(indexOpportunity),
    ...(await missingPages(t, w.cur, tasksOf, domain)),
    ...(await weakNewPages(t, domain)),
    ...(await cannibals(t, w.cur, tasksOf, domain)),
    ...(await titleMismatches(t, tasksOf, domain)),
  ];
  const found = [...gateBySite(pageFound, states), ...states.map((s) => siteOpportunity(s, pages))];
  const causes = await dropCauses(t, w.cur.from, domain);
  for (const f of found) {
    const cause = f.type === 'decay' && causes.get(`${f.site}${f.path}`);
    if (cause) f.why += ` Likely: ${cause}.`;
  }
  const changes = (await listChanges(t, domain)).flatMap((c) =>
    c.paths.map((path) => ({
      site: c.site,
      path,
      date: c.date,
      title: c.title,
      verdict: c.verdict,
    })),
  );
  const ranked = boardTasks(found, changes, today, (site) => tasksOf(site).per_site);
  const ai = new Map<string, number>();
  const aiFound = gateBySite(await aiOpportunities(t, domain), states, (f) => f.type === 'ai_own')
    .sort((x, y) => y.gain - x.gain || x.key.localeCompare(y.key))
    .filter((f) => {
      const n = ai.get(f.site) ?? 0;
      ai.set(f.site, n + 1);
      return n < TASK_LIMITS.perSite;
    })
    .map((f): Found => ({ ...f, evidence: [] }));
  return [...ranked, ...aiFound];
}

function siteVolumes(pages: PageAgg[]): SiteVolume[] {
  const bySite = new Map<string, SiteVolume>();
  for (const p of pages)
    bySite.set(p.domain, {
      site: p.domain,
      recent: p.site_recent,
      earlier: p.site_earlier,
      recentDays: TASK_LIMITS.goneDays,
      earlierDays: DAYS - TASK_LIMITS.goneDays,
    });
  return [...bySite.values()];
}

const siteIndex = (t: Tenant, today: string, domain?: string) =>
  rows<SiteIndex>(
    t,
    sql`with last as (
        select site_id, path, max(date) date from index_status
        where site_id in ${ownedSites(t, domain)} and date >= ${addDays(today, -DAYS)}
        group by 1, 2)
      select sites.domain site, count(*) inspected, sum(coalesce(i.verdict, '') = 'PASS') "indexed"
      from index_status i join last using (site_id, path, date)
        join sites on sites.id = i.site_id
      group by 1`,
  );

const siteReach = (t: Tenant, span: { from: string; to: string }, domain?: string) =>
  rows<SiteReach>(
    t,
    sql`with g as (
        select site_id, count(distinct path) shown, julianday(${span.to}) - julianday(min(date)) + 1 days
        from gsc_page_daily where site_id in ${ownedSites(t, domain)}
          and date between ${span.from} and ${span.to} and impressions > 0 group by 1),
      j as (
        select c.site_id, count(distinct p.value) known from changes c, json_each(c.paths) p
        where c.site_id in ${ownedSites(t, domain)} and c.pending = 0 group by 1),
      m as (
        select site_id, sum(submitted) known from gsc_sitemaps x
        where site_id in ${ownedSites(t, domain)} and is_index = 0
          and date = (select max(date) from gsc_sitemaps y where y.site_id = x.site_id)
        group by 1)
      select sites.domain site, max(coalesce(j.known, 0), coalesce(m.known, 0)) known,
        g.shown, g.days searchDays
      from g join sites on sites.id = g.site_id
        left join j using (site_id) left join m using (site_id)`,
  );

function siteOpportunity(s: SiteState, pages: PageAgg[]): Found {
  const clicks = pages.filter((p) => p.domain === s.site).reduce((n, p) => n + p.clicks, 0);
  const base = { site: s.site, path: null, urgent: true, evidence: [] };
  if (s.kind === 'site_drop') {
    const lost = 1 - s.recentPerDay / s.earlierPerDay;
    return {
      ...base,
      key: `site_drop:${s.site}`,
      type: 'site_drop',
      gain: perWeek(clicks * lost, DAYS),
      title: `Find what cut search across ${s.site}`,
      why: `Impressions fell to ${num(s.recentPerDay)} a day over the last ${TASK_LIMITS.goneDays} days from ${num(s.earlierPerDay)} before, across the whole site. Check manual actions, robots and noindex, a migration or a core update first; page tasks wait until this is solved.`,
      facts: [
        { label: 'Impressions a day, before', value: num(s.earlierPerDay) },
        { label: 'Impressions a day, now', value: num(s.recentPerDay) },
      ],
    };
  }
  const site = { ...base, key: `site_index:${s.site}`, type: 'site_index' as const };
  if ('known' in s)
    return {
      ...site,
      gain: Math.max(1, perWeek(clicks, DAYS)),
      title: `Get ${s.site} into Google search`,
      why: `Google showed only ${s.shown} of the ${s.known} pages the site is known to have over the last ${DAYS} days. Check the sitemap in Search Console, robots.txt, noindex and canonicals, and request indexing for the key pages; page tasks wait until Google shows them.`,
      facts: [{ label: 'Shown in search of known pages', value: `${s.shown} of ${s.known}` }],
    };
  return {
    ...site,
    gain: perWeek(clicks, DAYS),
    title: `Get ${s.site} back into Google's index`,
    why: `Only ${s.indexed} of ${s.inspected} inspected pages are indexed. Check robots.txt, noindex, canonicals and the sitemap; page tasks wait until pages are indexed again.`,
    facts: [{ label: 'Indexed of inspected', value: `${s.indexed} of ${s.inspected}` }],
  };
}

/** Expected CTR per snippet-range page from its query mix, so brand homonyms and definitions do not read as a weak snippet. */
async function querySnippetCtr(
  t: Tenant,
  span: ReturnType<typeof sql>,
): Promise<Map<string, number>> {
  const [lo = 0, hi = 0] = TASK_LIMITS.snippetPositions;
  const list = await rows<
    QueryRow & { domain: string; path: string; p_impressions: number; p_position: number }
  >(
    t,
    sql`with p as (
        select site_id, path, sum(impressions) p_impressions,
          sum(position * impressions) / sum(impressions) p_position
        from gsc_page_daily where ${span} group by 1, 2
        having sum(impressions) >= 30 and p_position between ${lo} and ${hi})
      select sites.domain, g.path, g.query, sum(g.clicks) clicks, sum(g.impressions) impressions,
        sum(g.position * g.impressions) / sum(g.impressions) position, p.p_impressions, p.p_position
      from gsc_daily g join p using (site_id, path) join sites on sites.id = g.site_id
      where ${span}
      group by 1, 2, 3 having sum(g.impressions) > 0`,
  );
  const terms = new Map<string, string[]>();
  for (const site of new Set(list.map((r) => r.domain)))
    terms.set(site, (await siteRef(t, site))?.profile.terms ?? []);
  const byPage = new Map<string, typeof list>();
  for (const r of list) {
    const key = `${r.domain}${r.path}`;
    byPage.set(key, [...(byPage.get(key) ?? []), r]);
  }
  return new Map(
    [...byPage].map(([key, qs]) => {
      const [first] = qs as [(typeof qs)[number]];
      const page = { impressions: first.p_impressions, position: first.p_position };
      return [key, expectedPageCtr(page, qs, terms.get(first.domain) ?? [])];
    }),
  );
}

const GONE = 'The site data no longer supports this task.';

type KeyedTask = { key: string; site: string; facts: string | null };

// A missing_section key names the page it would have been; the edit lands on its Page fact.
const taskPage = ({ key, site, facts }: KeyedTask) => {
  if (key.startsWith('missing_section:'))
    return (JSON.parse(facts ?? '[]') as Fact[]).find((f) => f.label === 'Page')?.value ?? null;
  const at = key.indexOf(':@');
  const from = key.indexOf(site);
  if (at < 0 && from < 0) return null;
  const rest = at >= 0 ? key.slice(at + 2) : key.slice(from + site.length).replace(/^:/, '');
  return rest.startsWith('/') ? rest : null;
};

type PageEdit = { rep: string; site: string; date: string; title: string; paths: string };

async function pageEdits(
  t: Tenant,
  domain: string | undefined,
  tasks: (KeyedTask & { id: number; created_at: string })[],
) {
  const out = new Map<number, PageEdit>();
  if (!tasks.length) return out;
  const since = tasks.map((e) => e.created_at).sort()[0] ?? '';
  const edits = await rows<PageEdit>(
    t,
    sql`select r.rep, sites.domain site, c.date, c.title, c.paths
      from changes c join sites on sites.id = c.site_id join ${representatives(t)} r on r.id = c.id
      where ${owned(t, domain)} and c.pending = 0 and c.date >= ${since.slice(0, 10)}
      order by c.date, c.created_at`,
  );
  for (const e of tasks) {
    const path = taskPage(e);
    if (!path) continue;
    const page = pageKey(e.site, path);
    const edit = edits.find(
      (c) =>
        c.site === e.site &&
        c.date >= e.created_at.slice(0, 10) &&
        (JSON.parse(c.paths) as string[]).some((p) => pageKey(e.site, p) === page),
    );
    if (edit) out.set(e.id, edit);
  }
  return out;
}
const MERGED = 'Merged into T-';
const WAITS = 'Waits for the site task T-';
const reopens = (reason: string | null) =>
  reason === GONE || !!reason?.startsWith(MERGED) || !!reason?.startsWith(WAITS);

function promptGroups(found: Found[]) {
  const prompts = (facts: { label: string; value: string }[]) =>
    facts.filter((f) => f.label === 'Prompt').map((f) => f.value);
  const owner = new Map<string, string>();
  for (const f of found)
    if (f.type.startsWith('ai_'))
      for (const p of prompts(f.facts)) owner.set(`${f.site}\n${p}`, f.key);
  return (key: string, facts: string | null) => {
    const site = aiTaskKey(key)?.domain;
    if (!site || !facts) return null;
    for (const p of prompts(JSON.parse(facts))) {
      const into = owner.get(`${site}\n${p}`);
      if (into && into !== key) return into;
    }
    return null;
  };
}

/** Writes today's opportunities to the board; tasks an agent or the owner touched are kept. */
export async function refreshTasks(t: Tenant, domain?: string, now = new Date()) {
  const found = await findOpportunities(t, domain);
  const tk = schema.tasks;
  const existing = await rows<{
    id: number;
    key: string;
    status: string;
    until: string | null;
    lever: string | null;
    outcome: string | null;
    reason: string | null;
    facts: string | null;
    site: string;
    created_at: string;
  }>(
    t,
    sql`select t.id, t.key, t.status, t.until, t.lever, t.outcome, t.reason, t.facts, sites.domain site,
        t.created_at
      from tasks t join sites on sites.id = t.site_id
      where ${owned(t, domain)} and t.key is not null`,
  );
  const byKey = new Map(existing.map((e) => [e.key, e]));
  const siteIds = new Map(
    (
      await rows<{ id: string; domain: string }>(
        t,
        sql`select id, domain from sites where id in ${ownedSites(t, domain)}`,
      )
    ).map((s) => [s.domain, s.id]),
  );
  const at = now.toISOString();
  const today = toIsoDate(now);
  const note = (text: ReturnType<typeof sql> | string) =>
    sql`json_insert(${tk.timeline}, '$[#]', json_object('who', 'system', 'at', ${at}, 'text', ${text}))`;
  const batch: BatchItem<'sqlite'>[] = [];
  let created = 0;
  let woken = 0;
  for (const e of existing)
    if (e.status === 'snoozed' && (!e.until || e.until <= today)) {
      e.status = 'new';
      woken++;
      batch.push(
        t.db
          .update(tk)
          .set({
            status: 'new',
            until: null,
            reason: null,
            updatedAt: at,
            timeline: note('Snooze ended.'),
          })
          .where(eq(tk.id, e.id)),
      );
    }
  for (const f of found) {
    const old = byKey.get(f.key);
    const siteId = siteIds.get(f.site);
    const lever = LEVER[f.type];
    const fields = {
      title: f.title,
      why: f.why,
      facts: f.facts,
      evidence: f.evidence,
      gain: f.gain,
      lever,
      hypothesis: f.hypothesis ?? HYPOTHESIS[lever],
      updatedAt: at,
    };
    const snooze = f.snooze && {
      status: 'snoozed',
      until: f.snooze.until,
      reason: f.snooze.reason,
      timeline: note(f.snooze.reason),
    };
    if (old?.status === 'new')
      batch.push(
        t.db
          .update(tk)
          .set({ ...fields, ...snooze })
          .where(eq(tk.id, old.id)),
      );
    else if (old?.status === 'dismissed' && reopens(old.reason))
      batch.push(
        t.db
          .update(tk)
          .set({
            ...fields,
            status: 'new',
            reason: null,
            timeline: note('Found in the site data again.'),
            ...snooze,
          })
          .where(eq(tk.id, old.id)),
      );
    else if (siteId && (!old || old.status === 'done')) {
      if (old) batch.push(t.db.update(tk).set({ key: null }).where(eq(tk.id, old.id)));
      const tried = old?.outcome && old.outcome !== 'helped' ? old : null;
      batch.push(
        t.db.insert(tk).values({
          ...fields,
          ...(tried && {
            why: `${fields.why} Tried before with the ${tried.lever ?? 'same'} lever: ${tried.outcome}.`,
            hypothesis:
              tried.lever === lever
                ? `The last ${lever} edit gave ${tried.outcome}: check the assumption before repeating it. ${fields.hypothesis}`
                : fields.hypothesis,
          }),
          siteId,
          key: f.key,
          kind: TASK_KIND[f.type],
          ...(f.owner && { assignee: f.owner }),
          status: snooze ? 'snoozed' : 'new',
          ...(snooze && { until: snooze.until, reason: snooze.reason }),
          createdBy: 'system',
          action: 'Hand to agent',
          timeline: [
            {
              who: 'system',
              at,
              text: tried ? `Reopened after ${tried.outcome}.` : 'Found in the site data.',
            },
          ],
        }),
      );
      created++;
    }
  }
  const fresh = new Set(found.map((f) => f.key));
  const mergedInto = promptGroups(found);
  const merged = existing.flatMap((e) => {
    const gone = e.status === 'new' || (e.status === 'dismissed' && e.reason === GONE);
    const into = gone && !fresh.has(e.key) && mergedInto(e.key, e.facts);
    return into ? [{ id: e.id, into, quiet: e.status === 'dismissed' }] : [];
  });
  for (const m of merged) {
    const reason = sql`${MERGED} || (select id from tasks where key = ${m.into})`;
    batch.push(
      t.db
        .update(tk)
        .set({
          status: 'dismissed',
          reason,
          updatedAt: at,
          ...(!m.quiet && { timeline: note(reason) }),
        })
        .where(eq(tk.id, m.id)),
    );
  }
  const siteTask = new Map(
    found.filter((f) => f.type.startsWith('site_')).map((f) => [f.site, f.key]),
  );
  const stale = existing.filter(
    (e) =>
      e.status === 'new' &&
      !fresh.has(e.key) &&
      !e.key.startsWith('link_new_page:') &&
      !merged.some((m) => m.id === e.id),
  );
  const edited = await pageEdits(
    t,
    domain,
    existing.filter(
      (e) =>
        !fresh.has(e.key) && (stale.includes(e) || (e.status === 'dismissed' && e.reason === GONE)),
    ),
  );
  for (const [id, edit] of edited) {
    const reason = `Done: page edited ${edit.date} (${edit.title}).`;
    batch.push(
      t.db
        .update(tk)
        .set({
          status: 'measuring',
          changeId: edit.rep,
          reason,
          updatedAt: at,
          timeline: note(reason),
        })
        .where(eq(tk.id, id)),
    );
  }
  for (const e of stale) {
    if (edited.has(e.id)) continue;
    const blocker = siteTask.get(e.site);
    const reason = blocker ? sql`${WAITS} || (select id from tasks where key = ${blocker})` : GONE;
    batch.push(
      t.db
        .update(tk)
        .set({ status: 'dismissed', reason, updatedAt: at, timeline: note(reason) })
        .where(eq(tk.id, e.id)),
    );
  }
  await saveEvidence(
    t,
    found.flatMap((f) => {
      if (f.type.startsWith('ai_')) return [];
      const path = f.type === 'missing_page' ? f.landing : f.path;
      return path
        ? [{ id: pageRef(f.site, path).id, site: f.site, kind: 'rows', params: pageParams(path) }]
        : [];
    }),
  );
  const [first, ...rest] = batch;
  if (first) await t.db.batch([first, ...rest]);
  return { found: found.length, created, dismissed: stale.length + merged.length, woken };
}

/** Open opportunity tasks for agents, by expected clicks a week. */
export async function listOpportunityTasks(t: Tenant, domain?: string, kind?: OpportunityKind) {
  const list = await rows<{
    id: number;
    domain: string;
    key: string;
    title: string;
    why: string;
    status: string;
    gain: number | null;
    assignee: string | null;
    facts: string;
    pages: string;
    lever: string | null;
    hypothesis: string | null;
  }>(
    t,
    sql`select t.id, sites.domain, t.key, t.title, t.why, t.status, t.gain, t.assignee, t.facts,
        t.pages, t.lever, t.hypothesis
      from tasks t join sites on sites.id = t.site_id
      where ${owned(t, domain)} and t.key is not null and t.status in ('new', 'agent')
        ${kind ? sql`and t.key like ${`${kind}:%`}` : sql``}
      order by t.gain desc, t.id`,
  );
  return list.map((r) => ({
    task_id: `T-${r.id}`,
    site: r.domain,
    kind: r.key.split(':')[0] as OpportunityKind,
    path:
      (JSON.parse(r.facts) as Fact[]).find((f) => f.label === 'Page' || f.label === 'New page')
        ?.value ?? null,
    title: r.title,
    why: r.why,
    lever: r.lever,
    hypothesis: r.hypothesis,
    ...(r.assignee ? { owner: r.assignee } : {}),
    ...(r.key.startsWith('missing_page:') ||
    r.key.startsWith('missing_section:') ||
    r.key.startsWith('link_new_page:') ||
    r.key.startsWith('weak_new_page:') ||
    r.key.startsWith('ai_')
      ? { facts: JSON.parse(r.facts) as Fact[] }
      : {}),
    ...(r.key.startsWith('link_new_page:')
      ? { donors: JSON.parse(r.pages) as (typeof schema.tasks.$inferSelect)['pages'] }
      : {}),
    status: r.status,
    gain_week: gainWeek(r.gain),
  }));
}
