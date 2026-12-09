import { queryRows, subject } from '../evidence.ts';
import type { RivalRise, Rule } from '../types.ts';

const BASE = { ranked: 0.55, topical: 0.35 };
const WITH_CHANGE = 0.2;
const MAX_IMPACT = 0.9;
const SHOWN_QUERIES = 3;

const positionText = (r: RivalRise) =>
  r.before !== null && r.after !== null
    ? `#${r.before} → #${r.after}`
    : r.after !== null
      ? `entered at #${r.after}`
      : 'changed its page';

/** A rival moved up on queries we lost clicks on, usually right after editing or publishing the page. */
export const competitorRise: Rule = {
  id: 'competitor_rise',
  applies: ({ rivals }) => Boolean(rivals),
  check: ({ signal: s, target, queries, rivals }) => {
    if (!rivals) return null;
    const lost = new Map(
      queries.map((q) => [q.query, (q.before?.clicks ?? 0) - (q.after?.clicks ?? 0)]),
    );
    const byRival = new Map<string, { rises: RivalRise[]; loss: number }>();
    for (const r of rivals.rises) {
      const loss = lost.get(r.query) ?? 0;
      if (loss <= 0) continue;
      const entry = byRival.get(r.domain) ?? { rises: [], loss: 0 };
      if (entry.rises.some((x) => x.query === r.query)) continue;
      entry.rises.push(r);
      entry.loss += loss;
      byRival.set(r.domain, entry);
    }
    const best = [...byRival].sort((a, b) => b[1].loss - a[1].loss)[0];
    if (!best) return null;
    const [domain, { rises, loss }] = best;
    const top = [...rises].sort((a, b) => (lost.get(b.query) ?? 0) - (lost.get(a.query) ?? 0));
    const lead = top[0];
    if (!lead) return null;
    const ranked = lead.after !== null;
    const edit = top.flatMap((r) => r.changes)[0];
    const total = target.before.clicks - target.after.clicks;
    const queriesText = top
      .slice(0, SHOWN_QUERIES)
      .map((r) => `“${r.query}” ${positionText(r)}`)
      .join(', ');
    return {
      title:
        `Competitor ${domain} gained on ${top.length} of your queries: ${queriesText}` +
        (edit ? `; its page changed (${edit.field.replace('_', ' ')}) on ${edit.date}` : ''),
      confidence: ranked ? BASE.ranked + (edit ? WITH_CHANGE : 0) : BASE.topical,
      impact_share: total > 0 ? Math.min(MAX_IMPACT, loss / total) : 0.3,
      evidence: [subject(s), ...top.slice(0, SHOWN_QUERIES).map((r) => queryRows(s.site, r.query))],
      next_actions: [
        {
          tool: 'serp_snapshot',
          args: { site: s.site, keyword: lead.query },
          why: `Paid check of who ranks above you now: ${lead.url}`,
        },
        {
          tool: 'get_queries',
          args: { site: s.site, filter: lead.query },
          why: 'Your position and clicks on the query',
        },
      ],
    };
  },
};
