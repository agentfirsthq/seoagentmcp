import { pageRows } from '../evidence.ts';
import type { Rule } from '../types.ts';

export const deindexed: Rule = {
  id: 'deindexed',
  applies: ({ signal }) => signal.path !== null,
  check: ({ signal: s, index: { before, after } }) => {
    if (!s.path || !before || !after) return null;
    const evidence = [pageRows(s.site, s.path)];
    const next_actions = [
      { tool: 'get_page', args: { site: s.site, path: s.path }, why: 'Index status and coverage' },
    ];
    if (before.verdict === 'PASS' && after.verdict !== 'PASS')
      return {
        title: `Dropped out of Google's index by ${after.date}: ${after.coverage ?? after.verdict}`,
        confidence: 0.9,
        impact_share: 1,
        evidence,
        next_actions,
      };
    const canonical = after.google_canonical;
    if (canonical && before.google_canonical && canonical !== before.google_canonical)
      return {
        title: `Google picked another canonical: ${canonical}`,
        confidence: canonical === after.user_canonical ? 0.4 : 0.7,
        impact_share: 1,
        evidence,
        next_actions,
      };
    return null;
  },
};
