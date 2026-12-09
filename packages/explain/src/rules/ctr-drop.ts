import { pct, subject } from '../evidence.ts';
import type { Facts, Rule } from '../types.ts';

const MIN_SHARE = 0.4;
const MIN_CTR_DROP = -0.2;
const SNIPPET_KINDS = new Set(['title', 'description']);

/** The CTR change at an unchanged position, when it carries the drop; null otherwise. */
export function ctrFall(d: Facts): number | null {
  const atSamePosition = Math.exp(d.parts.ctr) - 1;
  if (d.shares.ctr < MIN_SHARE || atSamePosition > MIN_CTR_DROP) return null;
  return d.mix.fixed !== null && d.mix.fixed >= 1 ? null : atSamePosition;
}

export const ctrDrop: Rule = {
  id: 'ctr_drop',
  applies: () => true,
  check: ({ signal: s, d, changes }) => {
    const atSamePosition = ctrFall(d);
    if (atSamePosition === null) return null;
    const snippet = changes.find(
      (c) => SNIPPET_KINDS.has(c.kind) && (!s.path || c.paths.includes(s.path)),
    );
    return {
      title:
        `Fewer clicks per impression: CTR ${pct(atSamePosition)} at the same position` +
        (snippet ? `, after “${snippet.title}” on ${snippet.date}` : ''),
      confidence: snippet ? 0.75 : 0.55,
      impact_share: d.shares.ctr,
      evidence: [subject(s)],
      next_actions: s.path
        ? [{ tool: 'get_page', args: { site: s.site, path: s.path }, why: 'Check the snippet' }]
        : [],
    };
  },
};
