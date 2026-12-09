import type {
  Dashboard,
  Metric,
  MetricSeries,
  Outcome,
  SharedChange,
  SharedVerdict,
  Summary,
  Totals,
  Widget,
} from '@seoagentmcp/contracts';
import { sum } from '@seoagentmcp/ui/format';
import { changeOutcome } from './views';

/** Many sites as one: ctr comes from the summed totals, position is weighted by impressions. */
export function scopeTotals(rows: Summary[]): { current: Totals; previous: Totals } | null {
  if (!rows.length) return null;
  const add = (t: Totals[]): Totals => {
    const clicks = sum(t.map((x) => x.clicks));
    const impressions = sum(t.map((x) => x.impressions));
    const ranked = t.filter((x) => x.position != null && x.impressions > 0);
    const weight = sum(ranked.map((x) => x.impressions));
    return {
      clicks,
      impressions,
      ctr: impressions ? clicks / impressions : 0,
      position: weight ? sum(ranked.map((x) => (x.position ?? 0) * x.impressions)) / weight : null,
    };
  };
  return { current: add(rows.map((s) => s.current)), previous: add(rows.map((s) => s.previous)) };
}

// note: ctr and position cannot be added up day by day across sites, so multi-site trends
// show only these; a per-day weighted series needs clicks+impressions per day from the API.
const SUMMABLE: Metric[] = ['clicks', 'impressions'];

export const trendMetrics = (w: Extract<Widget, { type: 'trend' }>, oneSite: boolean) =>
  oneSite ? w.metrics : w.metrics.filter((m) => SUMMABLE.includes(m));

/** Adds series up by date and keeps the last `days`; partial from the earliest partial day. */
export function sumSeries(series: MetricSeries[], days: number) {
  const byDate = new Map<string, number>();
  for (const s of series)
    for (const p of s.points) byDate.set(p.date, (byDate.get(p.date) ?? 0) + p.value);
  const points = [...byDate]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-days)
    .map(([date, value]) => ({ date, value }));
  const partial = series.flatMap((s) => (s.partial_from ? [s.partial_from] : [])).sort()[0];
  return { points, partial_from: partial ?? null };
}

type Row = {
  clicks: number;
  impressions: number;
  position: number | null;
  clicks_delta: number | null;
};
const KEEP: Record<Extract<Widget, { type: 'table' }>['view'], (r: Row) => boolean> = {
  top: () => true,
  dropping: (r) => (r.clicks_delta ?? 0) < 0,
  growing: (r) => (r.clicks_delta ?? 0) > 0,
  page2: (r) => r.position != null && r.position >= 8 && r.position <= 20,
};

/** Rows for a table widget: page-2 rows by impressions (the upside), the rest by clicks. */
export function pickRows<T extends Row>(
  rows: T[],
  view: Extract<Widget, { type: 'table' }>['view'],
  limit: number,
) {
  const by = view === 'page2' ? (r: T) => r.impressions : (r: T) => r.clicks;
  return rows
    .filter(KEEP[view])
    .sort((a, b) => by(b) - by(a))
    .slice(0, limit);
}

export const OUTCOMES: Outcome[] = ['helped', 'hurt', 'no_effect', 'measuring', 'inconclusive'];

export function outcomeCounts(changes: SharedChange[], verdicts: SharedVerdict[]) {
  const byChange = new Map(verdicts.map((v) => [v.change_id, v]));
  const counts = Object.fromEntries(OUTCOMES.map((o) => [o, 0])) as Record<Outcome, number>;
  for (const change of changes) {
    const o = changeOutcome({ change, verdict: byChange.get(change.id) });
    if (o) counts[o]++;
  }
  return counts;
}

const literal = (v: unknown) => JSON.stringify(v).replace(/"(\w+)":/g, '$1: ');

/** The MCP calls an agent would make to read or rebuild this dashboard. */
export function dashboardApi(d: Dashboard) {
  return [
    `get_dashboard({ id: "${d.id}" })`,
    `save_dashboard({ id: "${d.id}", site: ${literal(d.site)}, title: ${literal(d.title)}, widgets: [`,
    ...d.widgets.map((w) => `  ${literal(w)},`),
    `]})`,
  ].join('\n');
}
