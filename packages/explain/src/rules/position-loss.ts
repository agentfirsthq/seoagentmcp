import { expectedCtr } from '@seoagentmcp/core';
import { clamp, position } from '../decompose.ts';
import { pos, queryRows, subject } from '../evidence.ts';
import type { Rule } from '../types.ts';

const MIN_SHIFT = 1.5;

export const positionLoss: Rule = {
  id: 'position_loss',
  applies: () => true,
  check: ({ signal: s, d, queries }) => {
    const { fixed } = d.mix;
    if (fixed === null || fixed < MIN_SHIFT || d.posBefore === null || d.loss <= 0) return null;
    const lost = 1 - expectedCtr(d.posBefore + fixed) / expectedCtr(d.posBefore);
    const top = queries.find((q) => position(q.before) !== null && position(q.after) !== null);
    return {
      title:
        `Rankings fell: the same queries sit ${fixed.toFixed(1)} positions lower` +
        (top ? ` (“${top.query}” ${pos(position(top.before))} → ${pos(position(top.after))})` : ''),
      confidence: clamp(0.5 + (fixed - MIN_SHIFT) * 0.1, 0.5, 0.9),
      impact_share: clamp(Math.max(lost / d.loss, d.shares.position + d.shares.impressions / 2)),
      evidence: [subject(s), ...(top ? [queryRows(s.site, top.query)] : [])],
      next_actions: s.path
        ? [
            {
              tool: 'get_page',
              args: { site: s.site, path: s.path },
              why: 'Queries and positions now',
            },
          ]
        : [],
    };
  },
};
