import { pageRows } from '../evidence.ts';
import type { IndexRow, Rule } from '../types.ts';

const FINE = new Set([null, 'SUCCESSFUL', 'PAGE_FETCH_STATE_UNSPECIFIED']);
const broken = (r: IndexRow | null) =>
  r && (r.robots === 'DISALLOWED' ? 'blocked by robots.txt' : FINE.has(r.fetch) ? null : r.fetch);

// note: reads Google's last crawl from index_status only; page-watch (E09-05) adds own 404/redirect checks.
export const technical: Rule = {
  id: 'technical',
  applies: ({ signal }) => signal.path !== null,
  check: ({ signal: s, index: { before, after } }) => {
    const now = broken(after);
    if (!s.path || !now || broken(before) === now) return null;
    return {
      title: `Google could not fetch the page by ${after?.date}: ${now.toLowerCase().replaceAll('_', ' ')}`,
      confidence: 0.85,
      impact_share: 1,
      evidence: [pageRows(s.site, s.path)],
      next_actions: [
        { tool: 'get_page', args: { site: s.site, path: s.path }, why: 'Crawl and index status' },
      ],
    };
  },
};
