import { pos, subject } from '../evidence.ts';
import type { Rule } from '../types.ts';

const MIN_AVERAGE_SHIFT = 2;
const MAX_FIXED_SHIFT = 1;

export const queryMix: Rule = {
  id: 'query_mix',
  applies: () => true,
  check: ({ signal: s, d }) => {
    const { total, fixed } = d.mix;
    if (total === null || fixed === null || total < MIN_AVERAGE_SHIFT) return null;
    if (Math.abs(fixed) >= MAX_FIXED_SHIFT || d.loss <= 0) return null;
    return {
      title:
        `Average position ${pos(d.posBefore)} → ${pos(d.posAfter)} is a query-mix shift: ` +
        `the same queries moved only ${fixed >= 0 ? '+' : ''}${fixed.toFixed(1)}, weaker ones took the impressions`,
      confidence: 0.65,
      impact_share: d.shares.impressions,
      evidence: [subject(s)],
      next_actions: [],
    };
  },
};
