export type Contribution = { id: string; delta: number };

export type Spike = { days: string[]; pages: string[]; share: number };

export const SPIKE_LIMITS = {
  share: 0.6,
  maxItems: 2,
  minDays: 7,
  minPages: 3,
  minMove: 0.1,
  minChange: { clicks: 20, impressions: 200 },
};

export type DayValue = { date: string; value: number };
export type MetricSpike = Spike & { metric: 'clicks' | 'impressions' };

// Each day against the other window's mean for the same weekday, so a weekly rhythm is not a spike.
// Only a change of `minChange` or more made of a few days counts; a few pages alone are where, not when.
export function spikeAgainst(
  metric: MetricSpike['metric'],
  days: DayValue[],
  other: DayValue[],
  pages: Contribution[] = [],
): MetricSpike | null {
  const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
  const mean = (list: DayValue[]) => list.reduce((n, d) => n + d.value, 0) / list.length;
  if (!other.length) return null;
  const all = mean(other);
  const base = (date: string) => {
    const same = other.filter((d) => weekday(d.date) === weekday(date));
    return same.length ? mean(same) : all;
  };
  const deltas = days.map((d) => ({ id: d.date, delta: d.value - base(d.date) }));
  if (Math.abs(deltas.reduce((n, d) => n + d.delta, 0)) < SPIKE_LIMITS.minChange[metric])
    return null;
  const byDay = findSpike(deltas);
  if (!byDay?.days.length) return null;
  const byPage = findSpike(pages, [], { ...SPIKE_LIMITS, minDays: SPIKE_LIMITS.minPages });
  return { metric, days: byDay.days, pages: byPage?.days ?? [], share: Math.min(byDay.share, 1) };
}

export const SPIKE_CAUSE = 'Back to the usual level after a';

export const spikeText = (s: MetricSpike) =>
  `one-off ${s.metric} spike on ${s.days.join(', ')} (${Math.round(s.share * 100)}% of the change)${s.pages.length ? `, mostly on ${s.pages.join(', ')}` : ''}`;

export function findSpike(
  days: Contribution[],
  pages: Contribution[] = [],
  limits: typeof SPIKE_LIMITS = SPIKE_LIMITS,
): Spike | null {
  const daysTotal = total(days);
  if (daysTotal === 0) return null;

  const daySpike = topShare(days, daysTotal, limits.minDays, limits);
  const pageSpike = topShare(pages, total(pages), limits.minPages, limits);
  if (daySpike === null && pageSpike === null) return null;

  return {
    days: daySpike === null ? [] : [...daySpike.ids].sort(),
    pages: pageSpike === null ? [] : pageSpike.ids,
    share: round2(Math.max(daySpike?.share ?? 0, pageSpike?.share ?? 0)),
  };
}

function total(items: Contribution[]): number {
  return items.reduce((sum, item) => sum + item.delta, 0);
}

function topShare(
  items: Contribution[],
  listTotal: number,
  minItems: number,
  limits: typeof SPIKE_LIMITS,
): { ids: string[]; share: number } | null {
  if (items.length < minItems || listTotal === 0) return null;
  const totalSign = listTotal > 0 ? 1 : -1;
  const top = items
    .filter((item) => Math.sign(item.delta) === totalSign)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, limits.maxItems);
  const share = total(top) / listTotal;
  if (share <= limits.share) return null;
  return { ids: top.map((item) => item.id), share };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
