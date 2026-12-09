import { contentGain } from './tasks.ts';

export const CANNIBAL = {
  minImpressions: 100,
  minShare: 0.2,
  minWeekImpressions: 10,
  minFlips: 2,
  perSite: 3,
  days: 28,
};

export type QueryWeek = {
  query: string;
  week: number;
  path: string;
  clicks: number;
  impressions: number;
};
export type Cannibal = {
  query: string;
  leader: string;
  paths: { path: string; impressions: number; clicks: number; weeksLed: number }[];
  flips: number;
  impressions: number;
  clicks: number;
  gain: number;
};

const byName = (a: string, b: string) => (a < b ? -1 : 1);
const topName = <T>(entries: Iterable<[string, T]>, rank: (v: T) => number) => {
  let name = '';
  let best = -1;
  for (const [path, value] of entries) {
    const n = rank(value);
    if (n > best || (n === best && path < name)) {
      best = n;
      name = path;
    }
  }
  return name;
};

const sum = (xs: Iterable<number>) => {
  let n = 0;
  for (const x of xs) n += x;
  return n;
};

const pathTotals = (weeks: QueryWeek[]) => {
  const totals = new Map<string, { impressions: number; clicks: number }>();
  for (const r of weeks) {
    const p = totals.get(r.path) ?? { impressions: 0, clicks: 0 };
    p.impressions += r.impressions;
    p.clicks += r.clicks;
    totals.set(r.path, p);
  }
  return totals;
};

function leadership(weeks: QueryWeek[], paths: string[], minWeekImpressions: number) {
  const weeksLed = new Map(paths.map((path) => [path, 0]));
  const weekly = new Map<number, Map<string, number>>();
  for (const r of weeks) {
    if (!weeksLed.has(r.path)) continue;
    const week = weekly.get(r.week) ?? new Map<string, number>();
    week.set(r.path, (week.get(r.path) ?? 0) + r.impressions);
    weekly.set(r.week, week);
  }
  let flips = 0;
  let prev: string | null = null;
  for (const [, weekPaths] of [...weekly].sort((a, b) => a[0] - b[0])) {
    if (sum(weekPaths.values()) < minWeekImpressions) continue;
    const leader = topName(weekPaths, (n) => n);
    weeksLed.set(leader, (weeksLed.get(leader) ?? 0) + 1);
    if (prev !== null && leader !== prev) flips += 1;
    prev = leader;
  }
  return { flips, weeksLed };
}

function cannibalOf(query: string, weeks: QueryWeek[], limits: typeof CANNIBAL): Cannibal | null {
  const impressions = sum(weeks.map((r) => r.impressions));
  if (impressions < limits.minImpressions) return null;
  const paths = [...pathTotals(weeks)].filter(
    ([, p]) => p.impressions / impressions >= limits.minShare,
  );
  if (paths.length < 2) return null;
  const leader = topName(paths, (p) => p.impressions);
  paths.sort((a, b) => b[1].impressions - a[1].impressions || byName(a[0], b[0]));
  const { flips, weeksLed } = leadership(
    weeks,
    paths.map(([path]) => path),
    limits.minWeekImpressions,
  );
  if (flips < limits.minFlips) return null;
  const clicks = sum(weeks.map((r) => r.clicks));
  return {
    query,
    leader,
    paths: paths.map(([path, p]) => ({ path, ...p, weeksLed: weeksLed.get(path) ?? 0 })),
    flips,
    impressions,
    clicks,
    gain: contentGain(impressions, clicks, limits.days),
  };
}

export function findCannibals(rows: QueryWeek[], limits = CANNIBAL): Cannibal[] {
  const byQuery = new Map<string, QueryWeek[]>();
  for (const r of rows) {
    const mine = byQuery.get(r.query);
    if (mine) mine.push(r);
    else byQuery.set(r.query, [r]);
  }
  return [...byQuery]
    .flatMap(([query, weeks]) => cannibalOf(query, weeks, limits) ?? [])
    .sort((a, b) => b.gain - a.gain)
    .slice(0, limits.perSite);
}
