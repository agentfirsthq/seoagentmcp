import { expectedCtr } from './ctr.ts';
import { contentGain, TASK_LIMITS } from './tasks.ts';

// note: a page "covers" a query when half of the query's words appear in its URL path, because
// titles and H1s are not fetched yet; switch to title/H1 once the light fetch (E21-08) or the
// crawl (E12-05) stores them.
export const MISSING_PAGE = {
  perSite: 3,
  minPosition: 10,
  floor: 30,
  cap: 200,
  shareOfSite: 0.03,
  groupOverlap: 0.5,
  days: 28,
  sectionBelow: 100,
};

export type QueryLanding = {
  query: string;
  path: string;
  clicks: number;
  impressions: number;
  posw: number;
};
export type Demand = { query: string; volume: number; source: string };

export const MARKET_SOURCE = 'dataforseo';
export type MissingPage = {
  path: string;
  source: 'gsc' | 'market' | 'agent';
  demandSource: string;
  landing: string | null;
  queries: { query: string; impressions: number; position: number | null; volume: number | null }[];
  impressions: number;
  volume: number;
  gain: number;
};

const STOP = new Set(
  'the and for with how what why who are can does from your you that this best top free online app apps tool tools near com www http https'.split(
    ' ',
  ),
);
export const stem = (w: string) => w.slice(0, 5);

export const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !STOP.has(w));

const missingPageThreshold = (siteImpressions: number) =>
  Math.max(
    MISSING_PAGE.floor,
    Math.min(MISSING_PAGE.cap, MISSING_PAGE.shareOfSite * siteImpressions),
  );

const covers = (path: string, query: string[]) => {
  const have = new Set(words(path).map(stem));
  const hit = query.filter((w) => have.has(stem(w))).length;
  return query.length > 0 && hit / query.length >= 0.5;
};

const overlap = (a: string[], b: string[]) => {
  const x = new Set(a.map(stem));
  const y = new Set(b.map(stem));
  const both = [...x].filter((w) => y.has(w)).length;
  return both / (x.size + y.size - both);
};

type Item = {
  query: string;
  words: string[];
  impressions: number;
  clicks: number;
  posw: number;
  volume: number;
  landing: string | null;
  demandSource: string;
};

function group(items: Item[]) {
  const groups: Item[][] = [];
  for (const it of items) {
    const g = groups.find(
      ([head]) => head && overlap(head.words, it.words) >= MISSING_PAGE.groupOverlap,
    );
    if (g) g.push(it);
    else groups.push([it]);
  }
  return groups;
}

/**
 * Pages the site lacks, best first: query groups that rank past page 1 with no page about them,
 * then demand the agent brought (the caller passes only queries with no impressions yet). `taken`
 * holds paths of open tasks.
 */
export function findMissingPages(input: {
  domain: string;
  landings: QueryLanding[];
  sitePaths: string[];
  demand: Demand[];
  siteImpressions: number;
  taken: string[];
  slots: number;
}): MissingPage[] {
  const brand = input.domain.toLowerCase().split('.').at(-2) ?? '';
  const isBrand = (q: string) =>
    brand.length >= 4 && q.replace(/[^\p{L}\p{N}]/gu, '').includes(brand);
  const covered = (w: string[]) => input.sitePaths.some((p) => p !== '/' && covers(p, w));
  const onTopic = (it: Item) =>
    !!it.landing && it.landing !== '/' && overlap(words(it.landing), it.words) > 0;

  const byQuery = new Map<string, Item & { top: number }>();
  for (const r of input.landings) {
    const it = byQuery.get(r.query);
    if (!it) {
      byQuery.set(r.query, {
        query: r.query,
        words: words(r.query),
        impressions: r.impressions,
        clicks: r.clicks,
        posw: r.posw,
        volume: 0,
        landing: r.path,
        top: r.impressions,
        demandSource: 'Search Console',
      });
      continue;
    }
    it.impressions += r.impressions;
    it.clicks += r.clicks;
    it.posw += r.posw;
    if (r.impressions > it.top) Object.assign(it, { landing: r.path, top: r.impressions });
  }
  const threshold = missingPageThreshold(input.siteImpressions);
  const usable = (it: Item) =>
    it.words.length > 0 && !isBrand(it.query) && !covered(it.words) && !onTopic(it);

  const gsc = group(
    [...byQuery.values()]
      .filter((it) => it.impressions > 0 && it.posw / it.impressions > MISSING_PAGE.minPosition)
      .filter(usable)
      .sort((a, b) => b.impressions - a.impressions || a.query.localeCompare(b.query)),
  ).filter((g) => g.reduce((s, it) => s + it.impressions, 0) >= threshold);

  const demand = group(
    input.demand
      .filter((d) => d.volume > 0)
      .map((d) => ({
        query: d.query.toLowerCase(),
        words: words(d.query),
        impressions: 0,
        clicks: 0,
        posw: 0,
        volume: d.volume,
        landing: null,
        demandSource: d.source,
      }))
      .filter(usable)
      .sort((a, b) => b.volume - a.volume || a.query.localeCompare(b.query)),
  );

  const taken = new Set(input.taken);
  const out: MissingPage[] = [];
  for (const [origin, groups] of [
    ['gsc', gsc],
    ['demand', demand],
  ] as const) {
    const shaped = groups.map((g): MissingPage => {
      const head = g[0] as Item;
      const source =
        origin === 'gsc'
          ? 'gsc'
          : g.every((it) => it.demandSource === MARKET_SOURCE)
            ? 'market'
            : 'agent';
      const impressions = g.reduce((s, it) => s + it.impressions, 0);
      const clicks = g.reduce((s, it) => s + it.clicks, 0);
      const volume = g.reduce((s, it) => s + it.volume, 0);
      return {
        path: `/${head.words.join('-')}`,
        source,
        demandSource: head.demandSource,
        landing: head.landing,
        queries: g.map((it) => ({
          query: it.query,
          impressions: it.impressions,
          position: it.impressions ? Math.round((it.posw / it.impressions) * 10) / 10 : null,
          volume: it.volume || null,
        })),
        impressions,
        volume,
        gain:
          source === 'gsc'
            ? contentGain(impressions, clicks, MISSING_PAGE.days)
            : ((volume * 12) / 52) * expectedCtr(TASK_LIMITS.targetPosition),
      };
    });
    for (const m of shaped.sort((a, b) => b.gain - a.gain)) {
      if (out.length >= input.slots) return out;
      if (taken.has(m.path) || out.some((o) => o.path === m.path)) continue;
      out.push(m);
    }
  }
  return out;
}
