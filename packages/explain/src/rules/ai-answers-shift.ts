import type { Period } from '@seoagentmcp/contracts';
import { addDays, daysBetween } from '@seoagentmcp/core';
import { pct, subject, where } from '../evidence.ts';
import type { Rule } from '../types.ts';
import { ctrFall } from './ctr-drop.ts';

const MIN_SESSIONS = 5;
const MIN_GROWTH = 0.2;

const days = (p: Period) => daysBetween(p.from, addDays(p.to, 1));

/** Clicks lost at the same position while AI assistants send more people: answers replace the visit. */
export const aiAnswersShift: Rule = {
  id: 'ai_answers_shift',
  applies: ({ ai }) => Boolean(ai?.referrals),
  check: ({ signal: s, d, ai }) => {
    const r = ai?.referrals;
    const atSamePosition = ctrFall(d);
    if (!r || atSamePosition === null || r.after < MIN_SESSIONS) return null;
    const before = r.before / days(s.before);
    const growth = before > 0 ? r.after / days(s.after) / before - 1 : null;
    if (growth !== null && growth < MIN_GROWTH) return null;
    return {
      title:
        `CTR ${pct(atSamePosition)} at the same position while AI assistants sent ` +
        `${r.after} visits to ${where(s)} (${growth === null ? `none before` : `${pct(growth)} a day`})`,
      confidence: 0.65,
      impact_share: d.shares.ctr,
      evidence: [subject(s)],
      next_actions: s.path
        ? [
            {
              tool: 'get_page',
              args: { site: s.site, path: s.path },
              why: 'AI referrals by assistant',
            },
          ]
        : [],
    };
  },
};
