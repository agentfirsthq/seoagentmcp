import { expectedCtr } from '@seoagentmcp/core';
import type { Pair, QueryPair, Side } from './types.ts';

// The clicks change splits in log space, so the parts add up exactly: ln(clicks) = ln(impressions)
// + ln(expected CTR at the position) + ln(CTR against that expectation). +1 keeps zero days finite.
export type Parts = { total: number; impressions: number; position: number; ctr: number };
export type Mix = {
  total: number | null;
  fixed: number | null;
  mix: number | null;
  noData: string[];
};

export const position = (s: Side | null) => (s?.impressions ? s.posw / s.impressions : null);
export const change = (before: number, after: number) => (before > 0 ? after / before - 1 : null);
export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const ln = (after: number, before: number) => Math.log((after + 1) / (before + 1));

export function decompose({ before, after }: Pair): Parts {
  const total = ln(after.clicks, before.clicks);
  const impressions = ln(after.impressions, before.impressions);
  const pb = position(before);
  const pa = position(after);
  const pos = pb !== null && pa !== null ? Math.log(expectedCtr(pa) / expectedCtr(pb)) : 0;
  return { total, impressions, position: pos, ctr: total - impressions - pos };
}

/** Each part's share of a drop; parts that pushed the other way get 0, the rest sum to 1. */
export function shares(p: Parts): Parts {
  const raw = [p.impressions, p.position, p.ctr].map((x) =>
    p.total < 0 ? Math.max(0, x / p.total) : 0,
  );
  const sum = raw.reduce((a, b) => a + b, 0) || 1;
  const [impressions = 0, pos = 0, ctr = 0] = raw.map((x) => x / sum);
  return { total: p.total < 0 ? 1 : 0, impressions, position: pos, ctr };
}

/**
 * Average position change = shift per query at the old impression weights (`fixed`) + the change in
 * which queries take the impressions (`mix`). A query with no row after is `noData`, not position 0.
 */
export function positionMix(target: Pair, queries: QueryPair[]): Mix {
  let weight = 0;
  let shift = 0;
  const noData: string[] = [];
  for (const q of queries) {
    const pb = position(q.before);
    const pa = position(q.after);
    if (pb === null || !q.before) continue;
    if (pa === null) noData.push(q.query);
    else {
      weight += q.before.impressions;
      shift += q.before.impressions * (pa - pb);
    }
  }
  const pb = position(target.before);
  const pa = position(target.after);
  const total = pb !== null && pa !== null ? pa - pb : null;
  const fixed = weight ? shift / weight : null;
  return { total, fixed, mix: total !== null && fixed !== null ? total - fixed : null, noData };
}
