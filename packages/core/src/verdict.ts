import { expectedCtr } from './ctr.ts';
import { daysBetween } from './dates.ts';
import { findSpike, type Spike } from './spike.ts';

// Snippet edits are judged on CTR adjusted for position, the
// rest on clicks adjusted for the rest of the site; z is the gap in Poisson-noise sigmas, so -25%
// on 28 clicks stays "flat". A zero baseline gives no verdict instead of a fake "no effect".
export const VERDICT_LIMITS = {
  better: 1.2,
  worse: 0.8,
  minClicks: 20,
  minImpressions: 200,
  maxCtrPosition: 15,
  minZ: 2,
  maxBaselineShift: 2,
};

export type Direction = 'better' | 'flat' | 'worse';

export interface Side {
  clicks: number;
  impressions: number;
  position: number | null;
}

export interface Judged {
  metric: 'ctr' | 'clicks';
  before: number;
  after: number;
  baseline: number | null;
  ratio: number;
  z: number;
}

export type Expect = { metric: Judged['metric']; pct: number };

export const zScore = (got: number, expected: number) =>
  got + expected > 0 ? (got - expected) / Math.sqrt(got + expected) : 0;

export const rate = (after: number, before: number) =>
  before > 0 ? after / before : after > 0 ? Number.POSITIVE_INFINITY : 1;

export const SNIPPET_CHANGE = /\b(title|description)/i;

export function judgeCtr(b: Side, a: Side, limits = VERDICT_LIMITS): Judged | null {
  if (Math.min(a.impressions, b.impressions) < limits.minImpressions) return null;
  if (a.position === null || b.position === null) return null;
  if (Math.max(a.position, b.position) > limits.maxCtrPosition) return null;
  const bCtr = b.clicks / b.impressions;
  const aCtr = a.clicks / a.impressions;
  if (bCtr === 0) return null;
  return {
    metric: 'ctr',
    before: bCtr,
    after: aCtr,
    baseline: null,
    ratio: rate(aCtr / expectedCtr(a.position), bCtr / expectedCtr(b.position)),
    z: zScore(a.clicks, a.impressions * bCtr * (expectedCtr(a.position) / expectedCtr(b.position))),
  };
}

export function judgeClicks(
  w: { before: number; after: number; restBefore?: number; restAfter?: number },
  limits = VERDICT_LIMITS,
): Judged | null {
  if (w.before + w.after < limits.minClicks || w.before === 0) return null;
  const rb = w.restBefore ?? 0;
  const ra = w.restAfter ?? 0;
  const baseline = Math.min(rb, ra) >= limits.minClicks ? ra / rb : null;
  if (
    baseline !== null &&
    (baseline > limits.maxBaselineShift || baseline < 1 / limits.maxBaselineShift)
  )
    return null;
  return {
    metric: 'clicks',
    before: w.before,
    after: w.after,
    baseline,
    ratio: rate(w.after, w.before) / (baseline ?? 1),
    z: zScore(w.after, w.before * (baseline ?? 1)),
  };
}

export function judgeChange(
  titles: string[],
  page: { before: Side; after: Side },
  rest?: { before: number; after: number },
  metric?: Judged['metric'],
  limits = VERDICT_LIMITS,
): Judged | null {
  if (metric === 'ctr' || (metric === undefined && titles.some((t) => SNIPPET_CHANGE.test(t)))) {
    const ctr = judgeCtr(page.before, page.after, limits);
    if (ctr) return ctr;
  }
  return judgeClicks(
    {
      before: page.before.clicks,
      after: page.after.clicks,
      ...(rest && { restBefore: rest.before, restAfter: rest.after }),
    },
    limits,
  );
}

export function direction(j: Judged, limits = VERDICT_LIMITS): Direction {
  if (j.ratio >= limits.better && j.z >= limits.minZ) return 'better';
  if (j.ratio <= limits.worse && j.z <= -limits.minZ) return 'worse';
  return 'flat';
}

/** What a verdict measured, for a sentence: an ai_share verdict is run shares, never clicks. */
export const metricName = (m: string) =>
  m === 'ctr' ? 'CTR' : m === 'ai_share' ? 'share of AI answers' : m;

export type Outcome = 'helped' | 'hurt' | 'no_effect' | 'inconclusive';

export function outcomeOf(j: Judged | null, limits = VERDICT_LIMITS): Outcome {
  if (!j) return 'inconclusive';
  const map: Record<Direction, Outcome> = { better: 'helped', worse: 'hurt', flat: 'no_effect' };
  return map[direction(j, limits)];
}

export function corridor(pre: number[]): { mean: number; sd: number; lo: number; hi: number } {
  const n = pre.length;
  const mean = n ? pre.reduce((s, v) => s + v, 0) / n : 0;
  const sd = n > 1 ? Math.sqrt(pre.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1)) : 0;
  return { mean, sd, lo: mean - 2 * sd, hi: mean + 2 * sd };
}

export interface ChangeRow {
  id: string | number;
  date: string;
  path: string | null;
  auto: boolean;
}

const AUTO_ABSORB_DAYS = 3;

export function groupChanges<T extends ChangeRow>(rows: T[]): T[][] {
  const sorted = [...rows].sort(
    (a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)),
  );
  const byDay = new Map<string, T[]>();
  const lastManual = new Map<string, { date: string; group: T[] }>();
  const out: T[][] = [];
  for (const c of sorted) {
    const page = c.path ?? '';
    const manual = lastManual.get(page);
    if (
      c.auto &&
      c.path !== null &&
      manual &&
      daysBetween(manual.date, c.date) <= AUTO_ABSORB_DAYS
    ) {
      manual.group.push(c);
      continue;
    }
    const id = `${page}\n${c.date}`;
    let group = byDay.get(id);
    if (!group) {
      group = [];
      byDay.set(id, group);
      out.push(group);
    }
    group.push(c);
    if (!c.auto) lastManual.set(page, { date: c.date, group });
  }
  return out.map((g) => [...g.filter((c) => !c.auto), ...g.filter((c) => c.auto)]);
}

export function afterSpike(dates: string[], after: number[], expected: number[]): Spike | null {
  const contributions = dates.map((date, i) => ({
    id: date,
    delta: (after[i] ?? 0) - (expected[i] ?? 0),
  }));
  return findSpike(contributions);
}
