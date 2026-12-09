import { expectedCtr } from './ctr.ts';
import { stem, words } from './missing-page.ts';

export const TITLE_MISMATCH = {
  minShare: 0.5,
  minImpressions: 100,
  days: 90,
  perSite: 3,
  maxPx: 580,
};
export type QueryPage = {
  path: string;
  query: string;
  clicks: number;
  impressions: number;
  posw: number;
};
export type PageText = { title: string | null; h1: string | null };
export type TitleMismatch = {
  path: string;
  query: string;
  share: number;
  impressions: number;
  clicks: number;
  position: number;
  title: string | null;
  proposed: string;
  proposedChars: number;
  proposedPx: number;
  gain: number;
};

const NARROW = new Set("iljtf.,:;|!'");
const round1 = (n: number) => Math.round(n * 10) / 10;

// note: width table approximates 20px Arial, measure with canvas if titles get cut early.
function titlePx(s: string): number {
  let px = 0;
  for (const ch of s) {
    if (ch === ' ') px += 5;
    else if (ch === 'M' || ch === 'W') px += 15;
    else if (ch === 'm' || ch === 'w') px += 13;
    else if (NARROW.has(ch)) px += 5;
    else if (ch >= 'A' && ch <= 'Z') px += 12;
    else px += 9;
  }
  return px;
}

const propose = (query: string, old: string, maxPx: number) => {
  const head = query.charAt(0).toUpperCase() + query.slice(1);
  const tail = old.split(/\s+/).filter(Boolean);
  let out = tail.length ? `${head} – ${tail.join(' ')}` : head;
  while (titlePx(out) > maxPx && tail.length) {
    tail.pop();
    out = tail.length ? `${head} – ${tail.join(' ')}` : head;
  }
  return out;
};

export function findTitleMismatches(
  rows: QueryPage[],
  pages: Map<string, PageText>,
  limits = TITLE_MISMATCH,
): TitleMismatch[] {
  const byPath = new Map<string, Map<string, QueryPage>>();
  for (const r of rows) {
    let qs = byPath.get(r.path);
    if (!qs) {
      qs = new Map();
      byPath.set(r.path, qs);
    }
    const q = qs.get(r.query);
    if (q)
      Object.assign(q, {
        clicks: q.clicks + r.clicks,
        impressions: q.impressions + r.impressions,
        posw: q.posw + r.posw,
      });
    else qs.set(r.query, { ...r });
  }
  const out: TitleMismatch[] = [];
  for (const [path, qs] of byPath) {
    const total = [...qs.values()].reduce((s, q) => s + q.impressions, 0);
    if (total < limits.minImpressions) continue;
    const top = [...qs.values()].sort(
      (a, b) => b.impressions - a.impressions || a.query.localeCompare(b.query),
    )[0];
    if (!top || top.impressions / total < limits.minShare) continue;
    const page = pages.get(path);
    if (!page || (page.title === null && page.h1 === null)) continue;
    const queryWords = words(top.query);
    if (queryWords.length === 0) continue;
    const present = new Set(words(`${page.title ?? ''} ${page.h1 ?? ''}`).map(stem));
    const missing = queryWords.filter((w) => !present.has(stem(w))).length;
    if (missing * 2 < queryWords.length) continue;
    const position = round1(top.posw / top.impressions);
    const gain = round1(
      Math.max(
        0,
        (top.impressions / (limits.days / 7)) *
          (expectedCtr(position) - top.clicks / top.impressions),
      ),
    );
    const proposed = propose(top.query, page.title ?? page.h1 ?? '', limits.maxPx);
    out.push({
      path,
      query: top.query,
      share: top.impressions / total,
      impressions: top.impressions,
      clicks: top.clicks,
      position,
      title: page.title,
      proposed,
      proposedChars: proposed.length,
      proposedPx: titlePx(proposed),
      gain,
    });
  }
  return out
    .sort((a, b) => b.gain - a.gain || a.path.localeCompare(b.path))
    .slice(0, limits.perSite);
}
