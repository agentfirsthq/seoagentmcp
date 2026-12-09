import { addDays } from '@seoagentmcp/core';
import { breadth } from '../control.ts';
import { change, clamp } from '../decompose.ts';
import { clicksSeries, pct } from '../evidence.ts';
import type { Rule } from '../types.ts';

const SLACK_DAYS = 3;
const ROLLOUT_DAYS = 14;
const MIN_BREADTH = 0.3;

export const googleUpdate: Rule = {
  id: 'google_update',
  applies: () => true,
  check: ({ signal: s, d, updates, pages }) => {
    const start = s.after.from;
    const update = updates.find(
      (u) =>
        start >= addDays(u.start, -SLACK_DAYS) &&
        start <= addDays(u.end ?? addDays(u.start, ROLLOUT_DAYS), SLACK_DAYS),
    );
    if (!update || d.clicks === null || d.clicks >= 0) return null;
    const hit = breadth(pages);
    if (hit < MIN_BREADTH) return null;
    const site = d.controls[0]?.pair;
    const siteChange = site ? change(site.before.clicks, site.after.clicks) : d.clicks;
    return {
      title: `${update.title} (${update.start}..${update.end ?? 'ongoing'}): ${Math.round(hit * 100)}% of the site's pages lost a fifth of clicks or more, site ${pct(siteChange)}`,
      confidence: clamp(0.3 + 0.6 * hit, 0, 0.85),
      impact_share: s.path ? clamp(Math.max((siteChange ?? 0) / d.clicks, 0.3)) : 1,
      evidence: [clicksSeries(s.site, { from: s.before.from, to: s.after.to })],
      next_actions: [],
    };
  },
};
