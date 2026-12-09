import { expectedCtr } from './ctr.ts';
import { addDays } from './dates.ts';

// Gains are rough clicks per week, used only for order.
// A page edited within `cooldownDays` waits for its verdict and gets no new task, unless urgent.
// A page whose last `goneDays` of impressions shrank to under `goneRatio` of the site's own change
// has left search; a page first seen within `settleDays` still moves too much to judge its position.
export const TASK_LIMITS = {
  cooldownDays: 28,
  goneDays: 7,
  goneRatio: 0.1,
  settleDays: 14,
  targetPosition: 5,
  snippetPositions: [4, 15],
  contentPositions: [10, 30],
  decayRatio: 0.7,
  minGain: 2,
  perSite: 5,
};

export const perWeek = (total: number, days: number) => (total * 7) / days;

export const snippetGain = (impressions: number, ctr: number, position: number, days: number) =>
  perWeek(Math.max(0, impressions * (expectedCtr(position) - ctr)), days);

export const contentGain = (impressions: number, clicks: number, days: number) =>
  perWeek(Math.max(0, impressions * expectedCtr(TASK_LIMITS.targetPosition) - clicks), days);

export const revertGain = (
  metric: 'ctr' | 'clicks' | 'ai_share',
  beforePerDay: number,
  afterPerDay: number,
) =>
  metric === 'clicks' ? Math.max(0, (beforePerDay - afterPerDay) * 7) : Number.MAX_SAFE_INTEGER;

export interface Candidate {
  site: string;
  path: string | null;
  gain: number;
  urgent?: boolean;
}

export function rankTasks<T extends Candidate>(
  candidates: T[],
  changes: { site: string; path: string | null; date: string }[],
  today: string,
  limits = TASK_LIMITS,
): T[] {
  const since = addDays(today, -(limits.cooldownDays - 1));
  const cooling = new Set(
    changes.filter((c) => c.path && c.date >= since).map((c) => `${c.site}${c.path}`),
  );
  const seen = new Set<string>();
  return candidates
    .filter((t) => t.urgent || !t.path || !cooling.has(`${t.site}${t.path}`))
    .sort((a, b) => b.gain - a.gain)
    .filter((t) => {
      if (!t.path) return true;
      const id = `${t.site}${t.path}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
}

const UNCAPPED = new Set(['missing_page', 'weak_new_page']);

// A cannibal task points at the leading page, which usually holds its own page task, so it is
// ranked apart: sharing the per-page dedup and the per-site cap would always drop it.
export function boardTasks<T extends Candidate & { type: string }>(
  found: T[],
  changes: { site: string; path: string | null; date: string }[],
  today: string,
  perSite: (site: string) => number,
): T[] {
  const isCannibal = (f: T) => f.type === 'cannibal';
  const taken = new Map<string, number>();
  const pages = rankTasks(
    found.filter((f) => !isCannibal(f)),
    changes,
    today,
  ).filter((f) => {
    if (f.urgent || UNCAPPED.has(f.type)) return true;
    const n = taken.get(f.site) ?? 0;
    taken.set(f.site, n + 1);
    return n < perSite(f.site);
  });
  return [...pages, ...rankTasks(found.filter(isCannibal), changes, today)];
}
