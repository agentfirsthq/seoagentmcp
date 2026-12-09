import { change, clamp, position } from '../decompose.ts';
import { pct, subject } from '../evidence.ts';
import type { QueryPair, Rule } from '../types.ts';

const MIN_DROP = -0.25;
const QUERY_DROP = -0.2;
const MIN_IMPRESSIONS = 20;

/** Impressions change of the queries that brought clicks, weighted by those clicks; no_data rows skipped. */
export function clickDemand(queries: QueryPair[]) {
  let w = 0;
  let sum = 0;
  for (const q of queries) {
    const c = q.before && q.after ? change(q.before.impressions, q.after.impressions) : null;
    if (c === null || !q.before?.clicks) continue;
    w += q.before.clicks;
    sum += q.before.clicks * c;
  }
  return w ? sum / w : null;
}

// Page impressions alone miss a brand query that halved while junk queries grew around it, so the
// queries that carried the clicks count too.
export const demandDrop: Rule = {
  id: 'demand_drop',
  applies: () => true,
  check: ({ signal: s, d, queries }) => {
    const demand = clickDemand(queries);
    const pageFell = d.impressions !== null && d.impressions <= MIN_DROP;
    if (!pageFell && (demand === null || demand > MIN_DROP)) return null;
    if (d.mix.fixed !== null && d.mix.fixed >= 1) return null;
    const held = queries.filter(
      (q) => q.before && q.before.impressions >= MIN_IMPRESSIONS && position(q.after) !== null,
    );
    if (!held.length) return null;
    const fell = held.filter(
      (q) => (change(q.before?.impressions ?? 0, q.after?.impressions ?? 0) ?? 0) <= QUERY_DROP,
    );
    const breadth = fell.length / held.length;
    if (breadth < 0.5) return null;
    const drop = pageFell ? d.impressions : demand;
    return {
      title: `Fewer searches: impressions ${pct(drop)} at a steady position, ${fell.length} of ${held.length} top queries searched less`,
      confidence: 0.4 + 0.4 * breadth,
      impact_share: Math.max(d.shares.impressions, clamp(-(demand ?? 0) / d.loss)),
      evidence: [subject(s)],
      next_actions: [],
    };
  },
};
