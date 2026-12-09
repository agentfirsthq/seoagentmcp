import { addDays, eachDay, type IsoDate } from '../dates.ts';

// note: final GSC data lands about two days late, so collection stops at today-2 and re-reads the
// three newest days. The two newer days come as fresh `dataState: all` rows stored not final.
export const GSC_LAG_DAYS = 2;
const REREAD_DAYS = 3;
const CATCH_UP_DAYS = 14;
const HISTORY_MONTHS = 16;

/** Backfill steps, newest first: the last 28 days, then one step per month back `historyMonths`. */
export function backfillPlan(
  today: string,
  done: Set<string>,
  lag = GSC_LAG_DAYS,
  historyMonths = HISTORY_MONTHS,
) {
  const end = addDays(today, -lag);
  const recentFrom = addDays(end, -27);
  const start = new Date(`${end}T00:00:00Z`);
  start.setUTCMonth(start.getUTCMonth() - historyMonths);
  const months = new Map<string, IsoDate[]>();
  for (const d of eachDay(start.toISOString().slice(0, 10), addDays(recentFrom, -1)).reverse()) {
    const m = d.slice(0, 7);
    months.set(m, [...(months.get(m) ?? []), d]);
  }
  const steps = [
    { name: 'recent-28d', days: eachDay(recentFrom, end).reverse() },
    ...[...months].map(([m, days]) => ({ name: `month-${m}`, days })),
  ];
  const total = steps.reduce((n, s) => n + s.days.length, 0);
  return {
    total,
    steps: steps.map((s) => ({ ...s, days: s.days.filter((d) => !done.has(d)) })),
  };
}

/** Days the daily run collects: the newest few again, plus any gap since the last success. */
export function dailyDays(today: string, lastDay: string | null, lag = GSC_LAG_DAYS): IsoDate[] {
  const end = addDays(today, -lag);
  const reread = addDays(end, -(REREAD_DAYS - 1));
  const floor = addDays(end, -(CATCH_UP_DAYS - 1));
  const after = lastDay ? addDays(lastDay, 1) : reread;
  const earliest = [after, reread].sort()[0] ?? reread;
  return eachDay([earliest, floor].sort()[1] ?? floor, end);
}
