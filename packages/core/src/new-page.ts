import { addDays, daysBetween } from './dates.ts';

export const NEW_PAGE = {
  listed: 20,
  minPages: 5,
  weakDays: 28,
  funnelDays: 90,
  checkpoints: [28, 90],
} as const;

export type Checkpoint = { clicks: number; impressions: number; posw: number };
export type NewPageRow = {
  path: string;
  deployed: string;
  indexed: string | null;
  firstImpression: string | null;
  firstClick: string | null;
  /** Group queries on the page over [deployed, deployed + days); null until that span has data. */
  checkpoints: Partial<Record<number, Checkpoint>>;
};

const MILESTONES = ['index', 'impressions', 'clicks'] as const;
type Milestone = (typeof MILESTONES)[number];

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

const daysTo = (r: NewPageRow): Record<Milestone, number | null> => {
  const since = (d: string | null) => (d ? daysBetween(r.deployed, d) : null);
  return {
    index: since(r.indexed),
    impressions: since(r.firstImpression),
    clicks: since(r.firstClick),
  };
};

/** Days to each milestone per page, against the site's median once it has `minPages` such pages. */
export function newPageMilestones(rows: NewPageRow[]) {
  const all = rows.map(daysTo);
  const medians = Object.fromEntries(
    MILESTONES.map((m) => {
      const seen = all.map((d) => d[m]).filter((d): d is number => d !== null);
      return [m, seen.length >= NEW_PAGE.minPages ? median(seen) : null];
    }),
  ) as Record<Milestone, number | null>;
  return {
    site_median_days: medians,
    pages: rows
      .map((r, i) => ({
        path: r.path,
        deployed: r.deployed,
        days_to: all[i] as Record<Milestone, number | null>,
        checkpoints: NEW_PAGE.checkpoints.flatMap((day) => {
          const c = r.checkpoints[day];
          if (!c) return [];
          const position = c.impressions ? Math.round((c.posw / c.impressions) * 10) / 10 : null;
          return [{ day, clicks: c.clicks, impressions: c.impressions, position }];
        }),
      }))
      .reverse()
      .slice(0, NEW_PAGE.listed),
  };
}

/** Indexed at least `weakDays` before `lastDay` and still without a single impression. */
export const isWeakNewPage = (r: NewPageRow, lastDay: string) =>
  !!r.indexed && !r.firstImpression && daysBetween(r.indexed, lastDay) >= NEW_PAGE.weakDays;

/** Pages shipped in the last `funnelDays` up to `lastDay` and how far each got. */
export function contentFunnel(rows: NewPageRow[], lastDay: string) {
  const recent = rows.filter((r) => r.deployed > addDays(lastDay, -NEW_PAGE.funnelDays));
  return {
    days: NEW_PAGE.funnelDays,
    shipped: recent.length,
    indexed: recent.filter((r) => r.indexed).length,
    with_impressions: recent.filter((r) => r.firstImpression).length,
    with_clicks: recent.filter((r) => r.firstClick).length,
  };
}
