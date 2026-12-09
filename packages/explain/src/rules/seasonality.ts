import { change, clamp } from '../decompose.ts';
import { pct, subject } from '../evidence.ts';
import type { Rule } from '../types.ts';

const MIN_CLICKS = 10;
const TOLERANCE = 0.3;

export const seasonality: Rule = {
  id: 'seasonality',
  applies: () => true,
  check: ({ signal: s, d, yearAgo }) => {
    if (!yearAgo || yearAgo.before.clicks < MIN_CLICKS || d.clicks === null || d.clicks >= 0)
      return null;
    const then = change(yearAgo.before.clicks, yearAgo.after.clicks);
    if (then === null || then > -0.1 || Math.abs(then - d.clicks) > TOLERANCE * Math.abs(d.clicks))
      return null;
    return {
      title: `Seasonal: the same weeks a year ago went ${pct(then)}, now ${pct(d.clicks)}`,
      confidence: 0.7,
      impact_share: clamp(then / d.clicks),
      evidence: [subject(s)],
      next_actions: [],
    };
  },
};
