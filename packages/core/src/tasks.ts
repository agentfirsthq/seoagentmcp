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

export const snippetGain = (impressions: number, ctr: number, expected: number, days: number) =>
  perWeek(Math.max(0, impressions * (expected - ctr)), days);

export const contentGain = (impressions: number, clicks: number, days: number) =>
  perWeek(Math.max(0, impressions * expectedCtr(TASK_LIMITS.targetPosition) - clicks), days);

export const revertGain = (
  metric: 'ctr' | 'clicks' | 'ai_share',
  beforePerDay: number,
  afterPerDay: number,
) =>
  metric === 'clicks' ? Math.max(0, (beforePerDay - afterPerDay) * 7) : Number.MAX_SAFE_INTEGER;

export const gainWeek = (gain: number | null) =>
  gain !== null && gain < Number.MAX_SAFE_INTEGER ? Math.round(gain) : null;

export type PastChange = {
  site: string;
  path: string | null;
  date: string;
  title?: string;
  verdict?: string | null;
};

// Language versions (/de/…, /en-gb/…) of one page share a key, so they get one task between them.
export const pageKey = (site: string, path: string) =>
  `${site}${path.replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/)/i, '')}`;

const SNIPPET_EDIT = /\b(title|description|meta|snippet)\b/i;

// note: two snippet edits on different days with no "helped" verdict count as a failed lever,
// a verdict per lever (not per change) would tell a slow win from a miss.
export function spentSnippets(changes: PastChange[]): Set<string> {
  const tries = new Map<string, { days: Set<string>; helped: boolean }>();
  for (const c of changes) {
    if (!c.path || !c.title || !SNIPPET_EDIT.test(c.title)) continue;
    const key = pageKey(c.site, c.path);
    const t = tries.get(key) ?? { days: new Set(), helped: false };
    t.days.add(c.date);
    t.helped ||= c.verdict === 'helped';
    tries.set(key, t);
  }
  return new Set([...tries].filter(([, t]) => t.days.size >= 2 && !t.helped).map(([k]) => k));
}

export interface Candidate {
  site: string;
  path: string | null;
  gain: number;
  urgent?: boolean;
}

export function rankTasks<T extends Candidate>(
  candidates: T[],
  changes: PastChange[],
  today: string,
  limits = TASK_LIMITS,
): T[] {
  const since = addDays(today, -(limits.cooldownDays - 1));
  const cooling = new Set(
    changes.flatMap((c) => (c.path && c.date >= since ? [pageKey(c.site, c.path)] : [])),
  );
  const seen = new Set<string>();
  return candidates
    .filter((t) => t.urgent || !t.path || !cooling.has(pageKey(t.site, t.path)))
    .sort((a, b) => b.gain - a.gain)
    .filter((t) => {
      if (!t.path) return true;
      const id = pageKey(t.site, t.path);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
}

const UNCAPPED = new Set(['missing_page', 'missing_section', 'weak_new_page']);

// A cannibal task points at the leading page, which usually holds its own page task, so it is
// ranked apart: sharing the per-page dedup and the per-site cap would always drop it.
export function boardTasks<T extends Candidate & { type: string }>(
  found: T[],
  changes: PastChange[],
  today: string,
  perSite: (site: string) => number,
): T[] {
  const isCannibal = (f: T) => f.type === 'cannibal';
  const spent = spentSnippets(changes);
  const open = found.filter(
    (f) => f.type !== 'snippet' || !f.path || !spent.has(pageKey(f.site, f.path)),
  );
  const taken = new Map<string, number>();
  const pages = rankTasks(
    open.filter((f) => !isCannibal(f)),
    changes,
    today,
  ).filter((f) => {
    if (f.urgent || UNCAPPED.has(f.type)) return true;
    const n = taken.get(f.site) ?? 0;
    taken.set(f.site, n + 1);
    return n < perSite(f.site);
  });
  return [...pages, ...rankTasks(open.filter(isCannibal), changes, today)];
}

export type MoveTo = 'new' | 'agent' | 'blocked' | 'snoozed' | 'dismissed';
export type TaskMove = { to: MoveTo; reason?: string | undefined; until?: string | undefined };

const MOVES: Record<string, MoveTo[]> = {
  new: ['agent', 'blocked', 'snoozed', 'dismissed'],
  agent: ['new', 'agent', 'blocked', 'snoozed', 'dismissed'],
  blocked: ['new', 'agent', 'snoozed', 'dismissed'],
  snoozed: ['new', 'agent', 'dismissed'],
  dismissed: ['new'],
  done: ['new'],
  measuring: [],
};

export function moveError(from: string, m: TaskMove, today: string): string | null {
  if (!MOVES[from]?.includes(m.to)) return `A ${from} task cannot move to ${m.to}.`;
  if ((m.to === 'blocked' || m.to === 'dismissed') && !m.reason?.trim())
    return `Moving to ${m.to} needs a reason.`;
  if (m.to === 'snoozed' && !(m.until && m.until > today))
    return 'Snoozing needs until, a date after today.';
  return null;
}
