import { normalizePath } from './normalize-path.ts';
import { hostOf } from './referrer.ts';

export const ENGINES = [
  'chatgpt',
  'perplexity',
  'gemini',
  'claude',
  'copilot',
  'google_aio',
  'google_ai_mode',
] as const;
export type Engine = (typeof ENGINES)[number];
export const INTENTS = ['choose', 'compare', 'alternatives', 'how', 'brand'] as const;
export type Intent = (typeof INTENTS)[number];
export const ANSWER_STATUSES = ['ok', 'failed', 'timeout', 'signed_out'] as const;
export type AnswerStatus = (typeof ANSWER_STATUSES)[number];
export const DEFAULT_LOCALE = 'en-US';

export type Citation = { url: string; title?: string | undefined };

const NOT_CITED = new Set([
  '',
  'chatgpt.com',
  'chat.openai.com',
  'gemini.google.com',
  'claude.ai',
  'copilot.microsoft.com',
  'perplexity.ai',
  'google.com',
  'bing.com',
]);

export function cleanCitations(list: Citation[]): Citation[] {
  const seen = new Map<string, Citation>();
  for (const c of list) {
    let u: URL;
    try {
      u = new URL(c.url.trim());
    } catch {
      continue;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
    const host = hostOf(u.hostname);
    if (NOT_CITED.has(host)) continue;
    for (const k of [...u.searchParams.keys()]) if (k.startsWith('utm_')) u.searchParams.delete(k);
    u.searchParams.sort();
    const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : '';
    const url = `${u.protocol}//${host}${path}${u.search}`;
    if (!seen.has(url)) seen.set(url, c.title ? { url, title: c.title } : { url });
  }
  return [...seen.values()];
}

const bare = (domain: string) => domain.toLowerCase().replace(/^www\./, '');
export const isOwnHost = (host: string, domain: string) => {
  const own = bare(domain);
  return host === own || host.endsWith(`.${own}`);
};

const urlKey = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '');

// `own_urls` context: one host or `host/path` prefix per line; `*` stands for any part, as in `apps.apple.com/*/id123`.
export const ownUrlPrefixes = (value: string) =>
  value
    .split(/[\n,]/)
    .map(urlKey)
    .filter((p) => p.includes('.'));

export const isOwnUrl = (url: string, domain: string, own: string[]) => {
  const key = urlKey(url);
  const host = key.split('/')[0] ?? '';
  return (
    isOwnHost(host, domain) ||
    own.some((p) =>
      p.includes('/')
        ? new RegExp(`^${escapeRegex(p).replace(/\\\*/g, '.*')}(/|$)`).test(key)
        : isOwnHost(host, p),
    )
  );
};

type Named = { domain: string; terms: string[] };
export type BrandProfile = Named & { competitors: Named[]; own: string[] };

const labelOf = (domain: string) => bare(domain).split('.')[0] ?? '';
// getfrostline.example is searched as "frostline": a call-to-action prefix is not part of the name.
const unprefixed = (label: string) => label.replace(/^(get|try|use|join)(?=[a-z0-9]{5})/, '');
const named = (domain: string, ...extra: string[]): Named => ({
  domain: bare(domain),
  terms: [
    ...new Set(
      [bare(domain), labelOf(domain), unprefixed(labelOf(domain)), ...extra]
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length >= 3),
    ),
  ],
});

export function brandProfile(
  domain: string,
  displayName: string,
  competitors: string,
  names = '',
  ownUrls = '',
): BrandProfile {
  const list = competitors
    .split(/[\n,]/)
    .map((c) => hostOf(c.trim()))
    .filter((c) => c.includes('.') && !isOwnHost(c, domain));
  const aliases = names.split(/[\n,]/);
  return {
    ...named(domain, displayName, ...aliases),
    competitors: [...new Set(list)].map((c) => named(c)),
    own: ownUrlPrefixes(ownUrls),
  };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasTerm = (text: string, terms: string[]) =>
  terms.some((t) =>
    new RegExp(`(^|[^a-z0-9])${escapeRegex(t)}($|[^a-z0-9])`).test(text.toLowerCase()),
  );

export const namesBrand = (n: Pick<Named, 'terms'>, name: string) => hasTerm(name, n.terms);

export const isBrandPrompt = (text: string, profile: Pick<Named, 'terms'>) =>
  hasTerm(text, profile.terms);

export type AnswerBrand = { name: string; position: number; recommended: boolean };

export function analyzeAnswer(
  profile: BrandProfile,
  a: { text: string; citations: Citation[]; brands?: AnswerBrand[] | undefined },
) {
  const citations = cleanCitations(a.citations);
  const brands = a.brands?.length ? a.brands : null;
  const isOne = (n: Named) => (b: AnswerBrand) => hasTerm(b.name, n.terms);
  const mention = (n: Named) => hasTerm(a.text, n.terms) || !!brands?.some(isOne(n));
  const cites = (n: Named) => citations.some((c) => isOwnHost(hostOf(c.url), n.domain));
  const citesSite = citations.some((c) => isOwnUrl(c.url, profile.domain, profile.own));
  return {
    citations,
    mentioned: mention(profile),
    cited: citesSite,
    recommended: brands ? brands.some((b) => b.recommended && isOne(profile)(b)) : null,
    competitors: profile.competitors.filter((c) => mention(c) || cites(c)).map((c) => c.domain),
    ownPaths: citations
      .filter((c) => isOwnHost(hostOf(c.url), profile.domain))
      .map((c) => normalizePath(c.url)),
  };
}

export type StatRow = {
  status: string;
  mentioned: boolean;
  cited: boolean;
  recommended: boolean | null;
  brand: boolean;
};

const share = (n: number, of: number) => (of ? Math.round((n / of) * 1000) / 1000 : null);

export function visibilityStats(
  rows: Pick<StatRow, 'status' | 'mentioned' | 'cited' | 'recommended'>[],
) {
  const ok = rows.filter((r) => r.status === 'ok');
  const mentioned = ok.filter((r) => r.mentioned).length;
  const cited = ok.filter((r) => r.cited).length;
  const visible = ok.filter((r) => r.mentioned || r.cited).length;
  const marked = ok.filter((r) => r.recommended !== null);
  return {
    runs: rows.length,
    ok: ok.length,
    coverage: share(ok.length, rows.length),
    mentioned,
    cited,
    mention_share: share(mentioned, ok.length),
    cited_share: share(cited, ok.length),
    visible_share: share(visible, ok.length),
    recommended_share: share(marked.filter((r) => r.recommended).length, marked.length),
  };
}

/** Branded prompts grow with awareness, not edits, so the headline figure is `non_brand`. */
export const splitByBrand = (rows: StatRow[]) => ({
  non_brand: visibilityStats(rows.filter((r) => !r.brand)),
  brand: visibilityStats(rows.filter((r) => r.brand)),
});

export type Run = { at: string; status: string; mentioned: boolean; cited: boolean };
const dayOf = (at: string) => at.slice(0, 10);
const daysApart = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

export const FIRST_DAY_RUNS = 3;
export const INTERVAL_DAYS = { active: 2, settled: 7 } as const;
export const STALE_DAYS = INTERVAL_DAYS.settled + 3;

/** Three most recent ok runs with the same outcome mean the answers stopped changing. */
const settled = (runs: Run[]) => {
  const ok = runs.filter((r) => r.status === 'ok').slice(-3);
  return (
    ok.length === 3 && ok.every((r) => r.mentioned === ok[0]?.mentioned && r.cited === ok[0]?.cited)
  );
};

// Runs oldest first; only the latest deadline is owed, `graceDays` delays a fallback collector.
export function runDue(runs: Run[], now: string, graceDays = 0): 'new' | 'repeat' | null {
  const last = runs.at(-1);
  if (!last) return 'new';
  const first = dayOf(runs[0]?.at ?? now);
  if (dayOf(now) === first && runs.filter((r) => dayOf(r.at) === first).length < FIRST_DAY_RUNS)
    return 'new';
  const every = settled(runs) ? INTERVAL_DAYS.settled : INTERVAL_DAYS.active;
  return daysApart(dayOf(last.at), dayOf(now)) >= every + graceDays ? 'repeat' : null;
}

const STOP = new Set([
  'the',
  'a',
  'an',
  'for',
  'of',
  'to',
  'in',
  'on',
  'and',
  'or',
  'is',
  'are',
  'what',
  'which',
  'best',
  'top',
]);
const tokens = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t && !STOP.has(t));

export const promptKey = (text: string) => [...new Set(tokens(text))].sort().join(' ');

export type QueryDemand = { query: string; impressions: number };
export type PromptDraft = {
  text: string;
  intent: Intent;
  origin: 'observed' | 'generated';
  source: 'gsc' | 'context';
  query: string | null;
  demand: number | null;
};

const stem = (word: string) => {
  const w =
    word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
  return w.length > 5 && w.endsWith('ing') ? w.slice(0, -3) : w;
};
const topicWords = (s: string) => new Set(tokens(s).map(stem));

/** The page whose slug words the text covers best: two shared words, or the one word of a one-word slug; a tie goes to the shorter path. */
export function topicPath(text: string, paths: string[]) {
  const words = topicWords(text);
  let best: { path: string; score: number } | null = null;
  for (const path of paths) {
    const slug = topicWords(path);
    const score = [...slug].filter((w) => words.has(w)).length;
    if (
      score >= Math.min(2, slug.size) &&
      score > 0 &&
      (!best || score > best.score || (score === best.score && path.length < best.path.length))
    )
      best = { path, score };
  }
  return best?.path ?? null;
}

const SUPPORT =
  /\b(fail(ed|s|ing)?|errors?|not working|broken|bug|crash(es|ed)?|timeouts?|rate limit|spending limit|webhooks?|signature|refund|cancel|log ?in|sign ?in|password|[45]\d\d)\b/i;

export const isSupportPrompt = (text: string) => SUPPORT.test(text);

export function nearestQuery(text: string, queries: QueryDemand[]) {
  const a = new Set(tokens(text));
  let best: { q: QueryDemand; score: number } | null = null;
  for (const q of queries) {
    const b = new Set(tokens(q.query));
    const both = [...a].filter((t) => b.has(t)).length;
    const score = both / (a.size + b.size - both || 1);
    if (score >= 1 / 3 && (!best || score > best.score)) best = { q, score };
  }
  return best?.q ?? null;
}

const TRAILING_STOPWORDS = /(\s+(for|of|to|and|the|a|in|on|with))+$/i;
const firstClause = (s: string, max = 60) => {
  const clause = (s.split(/[.;:\n—–]|, /)[0] ?? '').trim();
  const space = clause.lastIndexOf(' ', max);
  const cut = clause.length <= max ? clause : clause.slice(0, space > 0 ? space : max);
  return cut.replace(TRAILING_STOPWORDS, '').trim();
};
const QUESTION = /^(how|what|why|when|where|which|who|can|does|do|is|are|should|will)\b/i;

export function draftPrompts(a: {
  name: string;
  product: string;
  audience: string;
  competitors: string[];
  queries: QueryDemand[];
  existing: string[];
}): PromptDraft[] {
  const what = firstClause(a.product);
  const who = firstClause(a.audience);
  const texts: [string, Intent][] = [];
  if (what) texts.push([`Best ${what}${who ? ` for ${who}` : ''}`, 'choose']);
  for (const c of a.competitors.slice(0, 5)) {
    texts.push([`${a.name} vs ${labelOf(c)}`, 'compare']);
    texts.push([`Alternatives to ${labelOf(c)}`, 'alternatives']);
  }
  texts.push([`What is ${a.name} and who is it for?`, 'brand']);
  const seen = new Set(a.existing.map(promptKey));
  const drafts: PromptDraft[] = texts.map(([text, intent]) => {
    const q = nearestQuery(text, a.queries);
    return {
      text,
      intent,
      origin: 'generated',
      source: 'context',
      query: q?.query ?? null,
      demand: q?.impressions ?? null,
    };
  });
  for (const q of [...a.queries].sort((x, y) => y.impressions - x.impressions))
    if (QUESTION.test(q.query) && q.query.split(' ').length >= 4)
      drafts.push({
        text: q.query,
        intent: 'how',
        origin: 'observed',
        source: 'gsc',
        query: q.query,
        demand: q.impressions,
      });
  return drafts.filter((d) => {
    const k = promptKey(d.text);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
