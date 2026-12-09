import { change, clamp } from '../decompose.ts';
import { clicksSeries, pct } from '../evidence.ts';
import type { Rule } from '../types.ts';

const MIN_DROP = -0.15;
const MIN_SHARE = 0.6;
const MIN_GROUP = 10;

export const sitewide: Rule = {
  id: 'sitewide',
  applies: ({ signal }) => signal.path !== null,
  check: ({ signal: s, d }) => {
    const metric = d.clicks === null ? 'impressions' : 'clicks';
    const page = d[metric];
    if (page === null || page >= 0) return null;
    for (const [i, g] of d.controls.entries()) {
      if (g.pair.before[metric] < MIN_GROUP) continue;
      const c = change(g.pair.before[metric], g.pair.after[metric]);
      if (c === null || c > MIN_DROP) continue;
      const share = clamp(c / page);
      if (share < MIN_SHARE) continue;
      return {
        title: `Not this page alone: ${g.label} fell ${pct(c)} too, against ${pct(page)} here`,
        confidence: i === 0 ? 0.8 : 0.7,
        impact_share: share,
        evidence: [clicksSeries(s.site, { from: s.before.from, to: s.after.to })],
        next_actions: [
          {
            tool: 'explain_change',
            args: { site: s.site, period: s.after },
            why: 'Explain the site-wide drop',
          },
        ],
      };
    }
    return null;
  },
};
