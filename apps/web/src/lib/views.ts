import type {
  Change,
  Outcome,
  PageRow,
  QueryRow,
  Site,
  Summary,
  Task,
  TaskStatus,
  Verdict,
} from '@seoagentmcp/contracts';
import { ctr, num, pos, rel } from '@seoagentmcp/ui/format';

export const TASK_VIEWS = ['needs', 'agent', 'done', 'all'] as const;
export type TaskView = (typeof TASK_VIEWS)[number];
const TASK_VIEW_STATUS: Record<Exclude<TaskView, 'all'>, readonly TaskStatus[]> = {
  needs: ['new', 'blocked'],
  agent: ['agent'],
  done: ['done'],
};
export const inTaskView = (t: Task, view: TaskView | undefined) =>
  view == null || view === 'all' || TASK_VIEW_STATUS[view].includes(t.status);

export const QUERY_VIEWS = ['All', 'Page 2 · 8–20', 'Dropping', 'AI Overview'] as const;
export type QueryView = (typeof QUERY_VIEWS)[number];
const QUERY_FILTERS: Record<QueryView, (q: QueryRow) => boolean> = {
  All: () => true,
  'Page 2 · 8–20': (q) => q.position != null && q.position >= 8 && q.position <= 20,
  Dropping: (q) => (q.clicks_delta ?? 0) < 0,
  // note: no AI answers data yet, so this view is always empty; filter on it once it is collected.
  'AI Overview': () => false,
};
export const inQueryView = (q: QueryRow, view: QueryView) => QUERY_FILTERS[view](q);

export const PAGE_VIEWS = ['All', 'Dropping', 'Growing'] as const;
export type PageView = (typeof PAGE_VIEWS)[number];
export const inPageView = (p: PageRow, view: PageView) =>
  view === 'Dropping'
    ? (p.clicks_delta ?? 0) < 0
    : view === 'Growing'
      ? (p.clicks_delta ?? 0) > 0
      : true;

export type ChangeRow = { change: Change; verdict: Verdict | undefined };
export const changeOutcome = (r: {
  change: Pick<Change, 'verdict'>;
  verdict: Pick<Verdict, 'outcome'> | undefined;
}): Outcome | null => r.verdict?.outcome ?? r.change.verdict;
export const changeSortValue = (r: ChangeRow): number | undefined =>
  r.verdict &&
  r.verdict.metric !== 'ai_share' &&
  r.verdict.outcome !== 'measuring' &&
  r.verdict.outcome !== 'inconclusive'
    ? r.verdict.pct
    : undefined;
export const CHANGE_VIEWS = ['All', 'Measuring', 'Hurt', 'Helped'] as const;
export type ChangeView = (typeof CHANGE_VIEWS)[number];
const CHANGE_VIEW_OUTCOME: Record<Exclude<ChangeView, 'All'>, Outcome> = {
  Measuring: 'measuring',
  Hurt: 'hurt',
  Helped: 'helped',
};
export const inChangeView = (r: ChangeRow, view: ChangeView) =>
  view === 'All' || changeOutcome(r) === CHANGE_VIEW_OUTCOME[view];

export type SiteRow = {
  site: Site;
  clicks: number | null;
  delta: number | null;
  sources: Site['sources'];
  open: number;
  spark: number[];
};
export function siteRow(site: Site, summaries: Summary[], open: number, spark: number[]): SiteRow {
  const s = summaries.find((x) => x.site === site.domain);
  return {
    site,
    clicks: s?.current.clicks ?? null,
    delta: rel(s?.current.clicks, s?.previous.clicks),
    sources: site.sources,
    open,
    spark,
  };
}
export const SITE_VIEWS = ['All', 'Dropping', 'Has tasks'] as const;
export type SiteView = (typeof SITE_VIEWS)[number];
export const inSiteView = (r: Pick<SiteRow, 'delta' | 'open'>, view: SiteView) =>
  view === 'Dropping' ? (r.delta ?? 0) < 0 : view === 'Has tasks' ? r.open > 0 : true;

export type PeriodRow = {
  metric: string;
  current: string;
  previous: string;
  delta: number | null;
  /** Position moves are absolute places and lower is better. */
  position?: boolean;
};
export function periodRows(s: Summary): PeriodRow[] {
  const { current: c, previous: p } = s;
  return [
    {
      metric: 'Clicks',
      current: num(c.clicks),
      previous: num(p.clicks),
      delta: rel(c.clicks, p.clicks),
    },
    {
      metric: 'Impressions',
      current: num(c.impressions),
      previous: num(p.impressions),
      delta: rel(c.impressions, p.impressions),
    },
    { metric: 'CTR', current: ctr(c.ctr), previous: ctr(p.ctr), delta: rel(c.ctr, p.ctr) },
    {
      metric: 'Avg position',
      current: pos(c.position),
      previous: pos(p.position),
      delta: c.position != null && p.position != null ? c.position - p.position : null,
      position: true,
    },
  ];
}
