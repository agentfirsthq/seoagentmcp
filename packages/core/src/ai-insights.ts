import {
  type AnswerBrand,
  type BrandProfile,
  type Citation,
  isOwnUrl,
  namesBrand,
} from './ai-answers.ts';
import { hostOf } from './referrer.ts';
import { direction, type Judged, type Outcome, outcomeOf, rate } from './verdict.ts';

export type SourceType = 'listing' | 'forum' | 'media' | 'competitor' | 'other';

const KNOWN: Record<'listing' | 'forum' | 'media', string[]> = {
  listing: [
    'alternativeto.net',
    'g2.com',
    'capterra.com',
    'getapp.com',
    'softwareadvice.com',
    'trustradius.com',
    'trustpilot.com',
    'producthunt.com',
    'saashub.com',
    'slant.co',
    'sourceforge.net',
    'apps.apple.com',
    'play.google.com',
    'f-droid.org',
  ],
  forum: [
    'reddit.com',
    'news.ycombinator.com',
    'quora.com',
    'stackoverflow.com',
    'stackexchange.com',
    'lemmy.world',
  ],
  media: [
    'medium.com',
    'substack.com',
    'dev.to',
    'hackernoon.com',
    'techcrunch.com',
    'theverge.com',
    'wired.com',
    'forbes.com',
    'youtube.com',
    'wikipedia.org',
  ],
};

const inside = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** Host of a cited URL with subdomains of known sources folded in: old.reddit.com is reddit.com. */
export function sourceHost(url: string): string {
  const host = hostOf(url);
  for (const list of Object.values(KNOWN)) for (const d of list) if (inside(host, d)) return d;
  return host;
}

const BEST_OF = /\b(best|top\s*\d+|alternatives?|vs\.?|compared?)\b/i;

export function sourceType(c: Citation, competitorHosts: string[]): SourceType {
  const host = sourceHost(c.url);
  if (competitorHosts.some((d) => inside(host, d))) return 'competitor';
  if (KNOWN.listing.includes(host)) return 'listing';
  if (host === 'github.com' && /\/awesome[-_]/i.test(c.url)) return 'listing';
  if (KNOWN.forum.includes(host) || /^(community|forums?|discuss)\./.test(host)) return 'forum';
  if (KNOWN.media.includes(host))
    return BEST_OF.test(`${c.title ?? ''} ${c.url}`) ? 'listing' : 'media';
  return BEST_OF.test(`${c.title ?? ''} ${new URL(c.url).pathname}`) ? 'listing' : 'other';
}

export type SourceRun = {
  promptId: string;
  status: string;
  mentioned: boolean;
  cited: boolean;
  competitors: string[];
  citations: Citation[];
};

type Owner = Pick<BrandProfile, 'domain' | 'own'>;

export function citedSources(runs: SourceRun[], site: Owner, competitorHosts: string[]) {
  type Acc = {
    type: SourceType;
    prompts: Set<string>;
    withCompetitors: Set<string>;
    withSite: Set<string>;
    threads: Map<string, { url: string; title?: string | undefined; prompts: Set<string> }>;
    rivals: Set<string>;
  };
  const by = new Map<string, Acc>();
  for (const r of runs.filter((x) => x.status === 'ok'))
    for (const c of r.citations) {
      const host = sourceHost(c.url);
      if (isOwnUrl(c.url, site.domain, site.own)) continue;
      const acc: Acc = by.get(host) ?? {
        type: sourceType(c, competitorHosts),
        prompts: new Set(),
        withCompetitors: new Set(),
        withSite: new Set(),
        threads: new Map(),
        rivals: new Set(),
      };
      by.set(host, acc);
      if (sourceType(c, competitorHosts) === 'listing') acc.type = 'listing';
      acc.prompts.add(r.promptId);
      if (r.competitors.length) acc.withCompetitors.add(r.promptId);
      for (const x of r.competitors) acc.rivals.add(x);
      if (r.mentioned || r.cited) acc.withSite.add(r.promptId);
      if (acc.type === 'forum') {
        const t = acc.threads.get(c.url) ?? { url: c.url, title: c.title, prompts: new Set() };
        t.prompts.add(r.promptId);
        acc.threads.set(c.url, t);
      }
    }
  const gap = (a: { type: SourceType; competitors: number; site: number }) =>
    Number(a.type === 'listing' && a.competitors > 0 && a.site === 0);
  return [...by]
    .map(([host, a]) => ({
      domain: host,
      type: a.type,
      prompts: a.prompts.size,
      competitors: a.withCompetitors.size,
      site: a.withSite.size,
      ...(a.type === 'forum'
        ? {
            threads: [...a.threads.values()]
              .map((t) => ({ url: t.url, title: t.title, prompts: t.prompts.size }))
              .sort((x, y) => y.prompts - x.prompts)
              .slice(0, 5),
          }
        : {}),
    }))
    .sort((x, y) => gap(y) - gap(x) || y.prompts - x.prompts || x.domain.localeCompare(y.domain));
}

export type MissCause =
  | 'no_page'
  | 'weak_page'
  | 'not_indexed'
  | 'js_only'
  | 'cited_not_recommended'
  | 'third_party';

export type MissEvidence = {
  ok: number;
  visible: number;
  recommended: number;
  citedNotRecommended: number;
  thirdPartyOnly: boolean;
  page: {
    indexed: boolean | null;
    blocked: boolean;
    jsOnly: boolean | null;
    position: number | null;
  } | null;
};

export const WEAK_POSITION = 10;

export const GAIN_PER_IMPRESSION = 0.05 / 4;
const OPEN_BOOST = 1.5;
const EARN_BOOST = 1.2;

/** Clicks a week a prompt group may win: the share of answers that miss us times the topic's 28-day impressions at a 5% CTR. */
export const groupGain = (g: {
  runs: number;
  misses: number;
  demand: number;
  open: boolean;
  earn: boolean;
}) =>
  Math.max(1, g.runs ? (g.misses / g.runs) * g.demand * GAIN_PER_IMPRESSION : 0) *
  (g.open ? OPEN_BOOST : 1) *
  (g.earn ? EARN_BOOST : 1);

export function missCause(e: MissEvidence): MissCause | null {
  if (e.ok === 0) return null;
  if (e.citedNotRecommended > 0 && e.recommended === 0) return 'cited_not_recommended';
  if (e.visible === e.ok) return null;
  if (!e.page) return e.thirdPartyOnly ? 'third_party' : 'no_page';
  if (e.page.indexed === false || e.page.blocked) return 'not_indexed';
  if (e.page.jsOnly) return 'js_only';
  if (e.page.position === null || e.page.position > WEAK_POSITION) return 'weak_page';
  return e.thirdPartyOnly ? 'third_party' : 'weak_page';
}

export const JS_ONLY_MAX_TEXT = 300;

type BrandRun = { promptId: string; status: string; brands: AnswerBrand[] };
const nameKey = (n: string) => n.trim().toLowerCase();

export function shareOfVoice(runs: BrandRun[], profile: BrandProfile) {
  const listed = runs.filter((r) => r.status === 'ok' && r.brands.length);
  const count = new Map<string, { name: string; answers: number }>();
  for (const r of listed)
    for (const b of new Map(r.brands.map((x) => [nameKey(x.name), x])).values()) {
      const k = namesBrand(profile, b.name) ? '' : nameKey(b.name);
      const cur = count.get(k) ?? { name: k === '' ? profile.domain : b.name, answers: 0 };
      cur.answers += 1;
      count.set(k, cur);
    }
  if (!listed.length) return [];
  const own = count.get('') ?? { name: profile.domain, answers: 0 };
  const share = (n: number) => Math.round((n / listed.length) * 1000) / 1000;
  const top = [...[...count].filter(([k]) => k !== '').map(([, v]) => v), own]
    .sort((x, y) => y.answers - x.answers || x.name.localeCompare(y.name))
    .slice(0, 10);
  if (!top.includes(own)) top[top.length - 1] = own;
  return top.map((v) => ({
    name: v.name,
    own: v === own,
    answers: v.answers,
    share: share(v.answers),
  }));
}

export const NEW_COMPETITOR_PROMPTS = 3;

export function newCompetitors(runs: BrandRun[], profile: BrandProfile) {
  const seen = new Map<string, { name: string; prompts: Set<string>; answers: number }>();
  for (const r of runs.filter((x) => x.status === 'ok'))
    for (const b of r.brands) {
      if (namesBrand(profile, b.name) || profile.competitors.some((c) => namesBrand(c, b.name)))
        continue;
      const cur = seen.get(nameKey(b.name)) ?? { name: b.name, prompts: new Set(), answers: 0 };
      cur.prompts.add(r.promptId);
      cur.answers += 1;
      seen.set(nameKey(b.name), cur);
    }
  return [...seen.values()]
    .filter((v) => v.prompts.size >= NEW_COMPETITOR_PROMPTS)
    .map((v) => ({ name: v.name, prompts: v.prompts.size, answers: v.answers }))
    .sort((x, y) => y.prompts - x.prompts || x.name.localeCompare(y.name))
    .slice(0, 10);
}

/**
 * Prompts where the agent labelled the brands and no run recommends any of them. Runs with no
 * brands from a provider say nothing about recommendations, so only agent runs count.
 */
export function openPromptIds(
  runs: (BrandRun & { collector: string })[],
  brandPrompts: Set<string>,
): string[] {
  const state = new Map<string, { labelled: boolean; recommended: boolean }>();
  for (const r of runs) {
    if (r.status !== 'ok' || r.collector !== 'agent' || brandPrompts.has(r.promptId)) continue;
    const s = state.get(r.promptId) ?? { labelled: false, recommended: false };
    if (r.brands.length) s.labelled = true;
    if (r.brands.some((b) => b.recommended)) s.recommended = true;
    state.set(r.promptId, s);
  }
  return [...state].filter(([, s]) => s.labelled && !s.recommended).map(([id]) => id);
}

export type ClaimRun = {
  status: string;
  engine: string;
  claims: { text: string; fact_key: string; verdict: string; source_url?: string | undefined }[];
};

export function claimCounts(runs: ClaimRun[], site: Owner) {
  const by = new Map<
    string,
    {
      answers: number;
      engines: Set<string>;
      own: number;
      third: number;
      unknown: number;
      text: string;
    }
  >();
  for (const r of runs.filter((x) => x.status === 'ok'))
    for (const c of r.claims) {
      const cur = by.get(c.fact_key) ?? {
        answers: 0,
        engines: new Set<string>(),
        own: 0,
        third: 0,
        unknown: 0,
        text: c.text,
      };
      cur.answers += 1;
      cur.engines.add(r.engine);
      if (!c.source_url) cur.unknown += 1;
      else if (isOwnUrl(c.source_url, site.domain, site.own)) cur.own += 1;
      else cur.third += 1;
      by.set(c.fact_key, cur);
    }
  return [...by]
    .map(([fact_key, v]) => ({
      fact_key,
      answers: v.answers,
      engines: [...v.engines].sort(),
      source: v.third > 0 ? ('third_party' as const) : v.own > 0 ? ('own' as const) : null,
      example: v.text,
    }))
    .sort((x, y) => y.answers - x.answers || x.fact_key.localeCompare(y.fact_key));
}

export type Tally = { n: number; hits: number };

export const MIN_VERDICT_RUNS = 8;

export type ShareVerdict = {
  outcome: Outcome;
  ratio: number;
  z: number;
  before: Tally;
  after: Tally;
  reason: string;
};

export function judgeShare(before: Tally, after: Tally): ShareVerdict {
  const base = { before, after, ratio: 1, z: 0 };
  if (Math.min(before.n, after.n) < MIN_VERDICT_RUNS)
    return {
      ...base,
      outcome: 'inconclusive',
      reason: `Too few runs to judge: ${before.n} before, ${after.n} after, ${MIN_VERDICT_RUNS} needed on each side.`,
    };
  const p1 = before.hits / before.n;
  const p2 = after.hits / after.n;
  const pooled = (before.hits + after.hits) / (before.n + after.n);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / before.n + 1 / after.n));
  const z = se > 0 ? (p2 - p1) / se : 0;
  const j: Judged = {
    metric: 'clicks',
    before: p1,
    after: p2,
    baseline: null,
    ratio: rate(p2, p1),
    z,
  };
  const dir = direction(j);
  const pct = (p: number) => `${Math.round(p * 100)}%`;
  return {
    ...base,
    ratio: j.ratio,
    z,
    outcome: outcomeOf(j),
    reason: `Share of AI answers ${pct(p1)} → ${pct(p2)} (${before.hits}/${before.n} → ${after.hits}/${after.n}), ${dir}.`,
  };
}

export type VerdictRun = { collector: string; engine: string; model: string | null; hit: boolean };

const modelOf = (r: VerdictRun) => r.model ?? '';
const tally = (list: VerdictRun[]): Tally => ({
  n: list.length,
  hits: list.filter((r) => r.hit).length,
});

/**
 * Keeps the runs a before/after comparison may use: one collector, and the models and engines both
 * sides share. A change of any would read as an effect of the edit, so a side left without runs says why.
 */
export function comparableRuns<R extends VerdictRun>(before: R[], after: R[]) {
  const collectors = new Set([...before, ...after].map((r) => r.collector));
  const byCollector = [...collectors]
    .map((c) => ({
      c,
      before: before.filter((r) => r.collector === c),
      after: after.filter((r) => r.collector === c),
    }))
    .sort(
      (x, y) =>
        Math.min(y.before.length, y.after.length) - Math.min(x.before.length, x.after.length),
    );
  const best = byCollector[0];
  if (!best?.before.length || !best.after.length)
    return {
      before: [],
      after: [],
      note: 'no collector has runs both before and after the change',
    };
  const models = new Set(best.before.map(modelOf));
  const shared = new Set(best.after.map(modelOf).filter((m) => models.has(m)));
  if (!shared.size) return { before: [], after: [], note: 'the model changed after the change' };
  const onModel = {
    before: best.before.filter((r) => shared.has(modelOf(r))),
    after: best.after.filter((r) => shared.has(modelOf(r))),
  };
  const engines = new Set(onModel.before.map((r) => r.engine));
  const sharedEngines = new Set(onModel.after.map((r) => r.engine).filter((e) => engines.has(e)));
  if (!sharedEngines.size)
    return { before: [], after: [], note: 'the engines after the change are not the ones before' };
  return {
    before: onModel.before.filter((r) => sharedEngines.has(r.engine)),
    after: onModel.after.filter((r) => sharedEngines.has(r.engine)),
    note: null,
  };
}

export function judgeRuns<R extends VerdictRun>(before: R[], after: R[]) {
  const use = comparableRuns(before, after);
  const v = judgeShare(tally(use.before), tally(use.after));
  const judged: ShareVerdict = use.note
    ? { ...v, outcome: 'inconclusive', reason: `Not comparable: ${use.note}.` }
    : v;
  return { ...judged, used: { before: use.before, after: use.after } };
}
