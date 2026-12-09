import { addDays } from '@seoagentmcp/core';
import { subject } from '../evidence.ts';
import type { ChangeRow, Rule, Signal } from '../types.ts';

const BEFORE_DAYS = 21;
const AFTER_DAYS = 3;
const CONFIDENCE: Record<string, number> = { hurt: 0.9, no_effect: 0.3 };

const onPage = (c: ChangeRow, s: Signal) => !s.path || c.paths.includes(s.path);
const sitewide = (c: ChangeRow) => !c.paths.length || c.kind === 'template';

export const ownChange: Rule = {
  id: 'own_change',
  applies: () => true,
  check: ({ signal: s, changes }) => {
    const from = addDays(s.after.from, -BEFORE_DAYS);
    const to = addDays(s.after.from, AFTER_DAYS);
    const scored = changes
      .filter((c) => c.date >= from && c.date <= to && c.outcome !== 'helped')
      .filter((c) => onPage(c, s) || sitewide(c))
      .map((c) => ({
        c,
        page: onPage(c, s),
        confidence: (CONFIDENCE[c.outcome ?? ''] ?? 0.6) * (onPage(c, s) ? 1 : 0.7),
      }))
      .sort((a, b) => b.confidence - a.confidence);
    const best = scored[0];
    if (!best) return null;
    const verdict = best.c.outcome ? `, verdict: ${best.c.outcome.replace('_', ' ')}` : '';
    return {
      title: `Your change “${best.c.title}” on ${best.c.date}${verdict}`,
      confidence: best.confidence,
      impact_share: best.page ? 0.8 : 0.5,
      evidence: [subject(s)],
      next_actions: [
        {
          tool: 'get_verdict',
          args: { change_id: best.c.id },
          why: 'Measured effect of the change',
        },
      ],
    };
  },
};
