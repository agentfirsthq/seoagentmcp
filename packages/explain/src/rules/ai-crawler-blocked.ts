import { subject, where } from '../evidence.ts';
import type { Rule } from '../types.ts';

const MIN_BEFORE = 3;
const BLOCKING_KINDS = new Set(['robots', 'redirect', 'other']);

/** Assistants stopped fetching the page for their users, after a robots, WAF or redirect change. */
export const aiCrawlerBlocked: Rule = {
  id: 'ai_crawler_blocked',
  applies: ({ ai }) => Boolean(ai?.userFetches),
  check: ({ signal: s, ai, changes, index }) => {
    const f = ai?.userFetches;
    if (!f || f.before < MIN_BEFORE || f.after > 0) return null;
    const change = changes.find(
      (c) =>
        BLOCKING_KINDS.has(c.kind) && (!s.path || c.paths.length === 0 || c.paths.includes(s.path)),
    );
    const robots = index.after?.robots === 'DISALLOWED';
    const cause = robots
      ? ', robots.txt disallows it'
      : change
        ? `, after “${change.title}” on ${change.date}`
        : '';
    return {
      title: `AI assistants stopped fetching ${where(s)} for users: ${f.before} fetches before, none after${cause}`,
      confidence: robots || change ? 0.8 : 0.5,
      impact_share: robots || change ? 1 : 0.5,
      evidence: [subject(s)],
      next_actions: [
        {
          tool: 'get_page',
          args: { site: s.site, path: s.path ?? '/' },
          why: 'AI crawler fetches by bot',
        },
        ...(change
          ? [{ tool: 'list_changes', args: { site: s.site }, why: 'Undo the blocking change' }]
          : []),
      ],
    };
  },
};
