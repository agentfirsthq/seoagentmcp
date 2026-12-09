import type {
  Dashboard,
  Metric,
  MetricSeries,
  PageRow,
  Period,
  QueryRow,
  Range,
  SharedChange,
  SharedDashboard,
  SharedSite,
  SharedTask,
  SharedVerdict,
  Summary,
  Widget,
} from '@seoagentmcp/contracts';
import { DotMatrix, GlowLine } from '@seoagentmcp/ui/charts';
import { day, num, pct, pos, rel } from '@seoagentmcp/ui/format';
import { Link, type LinkProps } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Block, Kpi } from '~/components/blocks';
import { metricFigure } from '~/components/metric';
import { Delta } from '~/components/page';
import { Empty } from '~/components/states';
import { Badge, Fav } from '~/components/ui/primitives';
import { VerdictBadge } from '~/components/ui/verdict-badge';
import { OUTCOMES, outcomeCounts, pickRows, sumSeries, trendMetrics } from '~/lib/dashboards';
import { changeOutcome } from '~/lib/views';

export type Data<D extends SharedDashboard = Dashboard> = {
  dash: D;
  sites: SharedSite[];
  summaries: Summary[];
  pages: PageRow[];
  queries: QueryRow[];
  changes: SharedChange[];
  verdicts: SharedVerdict[];
  tasks: SharedTask[];
  series: MetricSeries[];
  period: Period | null;
  days: number;
  /** Public read-only view: no links into the app. */
  shared?: boolean;
};

/** The reads a dashboard needs; the full DataSource and the public share endpoints both provide them. */
export type WidgetSource = {
  listSites(): Promise<SharedSite[]>;
  listSummaries(range?: Range): Promise<Summary[]>;
  listPages(domain?: string, range?: Range): Promise<PageRow[]>;
  listQueries(domain?: string, range?: Range): Promise<QueryRow[]>;
  listChanges(domain?: string): Promise<SharedChange[]>;
  listVerdicts(domain?: string): Promise<SharedVerdict[]>;
  listTasks(domain?: string): Promise<SharedTask[]>;
  getSeries(domain: string, metric: Metric, range?: Range): Promise<MetricSeries | null>;
};

// note: loads every list in the dashboard's scope whatever the widgets need; fine on fixtures,
// the db source should resolve per widget (E17) once lists get large.
export async function dashboardData<D extends SharedDashboard>(
  ds: WidgetSource,
  dash: D,
  range: Range = { days: 28 },
): Promise<Data<D>> {
  const sites = await ds.listSites();
  const site = dash.site ?? undefined;
  const domains = dash.site ? [dash.site] : sites.map((s) => s.domain);
  const metrics = [
    ...new Set(
      dash.widgets.flatMap((w) => (w.type === 'trend' ? trendMetrics(w, !!dash.site) : [])),
    ),
  ];
  const [summaries, pages, queries, changes, verdicts, tasks, series] = await Promise.all([
    ds.listSummaries(range),
    ds.listPages(site, range),
    ds.listQueries(site, range),
    ds.listChanges(site),
    ds.listVerdicts(site),
    ds.listTasks(site),
    Promise.all(metrics.flatMap((m) => domains.map((d) => ds.getSeries(d, m, range)))),
  ]);
  const scoped = summaries.filter((s) => domains.includes(s.site));
  const period = scoped[0]?.period ?? ('days' in range ? null : range);
  return {
    dash,
    sites,
    summaries: scoped,
    pages,
    queries,
    changes,
    verdicts,
    tasks,
    series: series.filter((s) => s != null),
    period,
    days: period ? (Date.parse(period.to) - Date.parse(period.from)) / 864e5 + 1 : 28,
  };
}

const SPAN = { 3: 's3', 4: 's4', 6: 's6', 8: 's8', 12: 's12' } as const;
const METRIC_LABEL = {
  clicks: 'Clicks',
  impressions: 'Impressions',
  ctr: 'CTR',
  position: 'Avg position',
};

function Go({
  data,
  className,
  children,
  ...to
}: LinkProps & { data: Data<SharedDashboard>; className?: string; children: ReactNode }) {
  return data.shared ? (
    <div className={className}>{children}</div>
  ) : (
    <Link {...to} className={className}>
      {children}
    </Link>
  );
}

const more = (data: Data<SharedDashboard>, link: ReactNode) => (data.shared ? undefined : link);

export function WidgetView({ w, data }: { w: Widget; data: Data<SharedDashboard> }) {
  const cls = SPAN[w.span];
  const bySite = data.dash.site ? { site: data.dash.site } : {};
  const many = !data.dash.site;
  switch (w.type) {
    case 'metric':
      return <MetricWidget w={w} data={data} className={cls} />;
    case 'trend':
      return <TrendWidget w={w} data={data} className={cls} />;
    case 'table': {
      const rows =
        w.object === 'queries'
          ? pickRows(data.queries, w.view, w.limit).map((q) => ({
              key: `${q.site}${q.query}`,
              site: q.site,
              label: q.query,
              mono: false,
              row: q,
            }))
          : pickRows(data.pages, w.view, w.limit).map((p) => ({
              key: `${p.site}${p.path}`,
              site: p.site,
              label: p.path,
              mono: true,
              row: p,
            }));
      const to = w.object === 'queries' ? '/queries' : '/pages';
      return (
        <Block
          className={cls}
          title={w.title}
          more={more(
            data,
            <Link to={to} search={bySite}>
              All {w.object} <ArrowRight />
            </Link>,
          )}
        >
          {rows.length ? (
            rows.map((r) => (
              <div key={r.key} className="mini">
                {many && <Fav domain={r.site} size={16} />}
                <span className={r.mono ? 'mono grow ellipsis' : 'grow ellipsis'}>{r.label}</span>
                {w.view === 'page2' ? (
                  <>
                    <span className="num muted" title="Impressions">
                      {num(r.row.impressions)}
                    </span>
                    <span className="num" title="Avg position">
                      #{pos(r.row.position)}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="num">{num(r.row.clicks)}</span>
                    <span className="num delta">
                      <Delta v={r.row.clicks_delta} fmt={pct} />
                    </span>
                  </>
                )}
              </div>
            ))
          ) : (
            <div className="muted">{EMPTY_ROWS[w.view]}</div>
          )}
        </Block>
      );
    }
    case 'changes': {
      const byChange = new Map(data.verdicts.map((v) => [v.change_id, v]));
      const recent = [...data.changes]
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, w.limit);
      return (
        <Block
          className={cls}
          title={w.title}
          count={data.changes.length || undefined}
          more={more(
            data,
            <Link to="/changes" search={bySite}>
              All changes <ArrowRight />
            </Link>,
          )}
        >
          {recent.length ? (
            recent.map((c) => {
              const verdict = byChange.get(c.id);
              return (
                <Go
                  key={c.id}
                  data={data}
                  to="/changes"
                  search={{ site: c.site }}
                  className="mini link"
                >
                  <span className="muted date">{day(c.date)}</span>
                  {many && <Fav domain={c.site} size={16} />}
                  <span className="grow ellipsis">{c.title}</span>
                  <VerdictBadge outcome={changeOutcome({ change: c, verdict })} verdict={verdict} />
                </Go>
              );
            })
          ) : (
            <div className="muted">
              No changes logged yet. Agents record what they ship, and each change gets a verdict.
            </div>
          )}
        </Block>
      );
    }
    case 'outcomes':
      return <OutcomesWidget w={w} data={data} className={cls} />;
    case 'sites':
      return <SitesWidget w={w} data={data} className={cls} />;
    case 'tasks': {
      const open = data.tasks
        .filter((t) => t.status !== 'done')
        .sort((a, b) => Number(b.status === 'new') - Number(a.status === 'new'));
      return (
        <Block
          className={cls}
          title={w.title}
          count={open.length || undefined}
          more={more(
            data,
            <Link to="/tasks">
              All tasks <ArrowRight />
            </Link>,
          )}
        >
          {open.length ? (
            open.slice(0, w.limit).map((t) => (
              <Go
                key={t.id}
                data={data}
                to="/tasks/$id"
                params={{ id: t.id }}
                className="mini link"
              >
                {many && <Fav domain={t.site} size={16} />}
                <span className="grow ellipsis">{t.title}</span>
                {t.status === 'new' ? (
                  <Badge tone="warn">waits for you</Badge>
                ) : (
                  <span className="muted">agent working</span>
                )}
              </Go>
            ))
          ) : (
            <div className="muted">Nothing waits for you.</div>
          )}
        </Block>
      );
    }
  }
}

const EMPTY_ROWS = {
  top: 'No rows yet. They appear after the first Search Console sync.',
  dropping: 'Nothing is dropping against the prior period.',
  growing: 'Nothing grew against the prior period yet.',
  page2: 'No rows on positions 8–20 right now.',
};

type Props<T extends Widget['type']> = {
  w: Extract<Widget, { type: T }>;
  data: Data<SharedDashboard>;
  className: string;
};

function MetricWidget({ w, data, className }: Props<'metric'>) {
  const { value, delta } = metricFigure(w.measure, data.summaries, data.tasks);
  return <Kpi className={className} label={w.title} value={value} delta={delta} />;
}

function TrendWidget({ w, data, className }: Props<'trend'>) {
  const metrics = trendMetrics(w, !!data.dash.site);
  const lines = metrics.map((m) => ({
    m,
    ...sumSeries(
      data.series.filter((s) => s.metric === m),
      data.days,
    ),
  }));
  const [a, c] = lines;
  const partial = a?.partial_from;
  return (
    <Block
      className={className}
      title={w.title}
      more={
        <>
          {data.days} days
          {partial ? ` · from ${day(partial)} still collecting` : ''}
        </>
      }
    >
      {!a || a.points.length < 2 ? (
        <Empty>
          {metrics.length
            ? 'No daily series yet. It appears after the first Search Console sync.'
            : 'CTR and position trends need a single site: they cannot be added up across sites.'}
        </Empty>
      ) : c ? (
        <>
          <div className="legend">
            <span>
              <i className="c1" />
              {METRIC_LABEL[a.m]}
            </span>
            <span>
              <i className="base" />
              {METRIC_LABEL[c.m]}
            </span>
            <span>first day = 100</span>
          </div>
          <GlowLine
            dates={a.points.map((p) => p.date)}
            a={{ label: METRIC_LABEL[a.m], values: a.points.map((p) => p.value) }}
            c={{ label: METRIC_LABEL[c.m], values: c.points.map((p) => p.value) }}
          />
        </>
      ) : (
        <DotMatrix points={a.points} partialFrom={a.partial_from} label={METRIC_LABEL[a.m]} />
      )}
    </Block>
  );
}

const OUTCOME_LABEL = {
  helped: 'Helped',
  hurt: 'Hurt',
  no_effect: 'No effect',
  measuring: 'Measuring',
  inconclusive: 'Inconclusive',
};

function OutcomesWidget({ w, data, className }: Props<'outcomes'>) {
  const counts = outcomeCounts(data.changes, data.verdicts);
  const total = OUTCOMES.reduce((n, o) => n + counts[o], 0);
  return (
    <Block className={className} title={w.title} count={total || undefined}>
      {total ? (
        <div className="units">
          {OUTCOMES.filter((o) => counts[o]).map((o) => (
            <div key={o} className="u">
              <div className="uh">
                <span>{OUTCOME_LABEL[o]}</span>
                <span className="mono muted">{counts[o]}</span>
              </div>
              <div className={`cells unit ${o}`}>
                {Array.from({ length: counts[o] }, (_, k) => `${o}${k}`).map((id) => (
                  <i key={id} className="f" />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="muted">Verdicts appear 7–28 days after a change is logged.</div>
      )}
    </Block>
  );
}

function SitesWidget({ w, data, className }: Props<'sites'>) {
  const rows = data.sites
    .map((site) => {
      const s = data.summaries.find((x) => x.site === site.domain);
      return {
        site,
        clicks: s?.current.clicks ?? 0,
        delta: rel(s?.current.clicks, s?.previous.clicks),
      };
    })
    .sort((a, b) => b.clicks - a.clicks);
  const max = Math.max(rows[0]?.clicks ?? 0, 1);
  return (
    <Block
      className={className}
      title={w.title}
      count={rows.length || undefined}
      more={more(
        data,
        <Link to="/sites">
          All sites <ArrowRight />
        </Link>,
      )}
    >
      {rows.length ? (
        rows.slice(0, w.limit).map((r) => (
          <Go
            key={r.site.domain}
            data={data}
            to="/sites/$domain"
            params={{ domain: r.site.domain }}
            className="mini link"
          >
            <Fav domain={r.site.domain} size={16} />
            <span className="ellipsis site-nm">{r.site.domain}</span>
            <span className="hbar grow">
              <i style={{ width: `${(r.clicks / max) * 100}%` }} />
            </span>
            <span className="num">{num(r.clicks)}</span>
            <span className="num delta">
              <Delta v={r.delta} fmt={pct} />
            </span>
          </Go>
        ))
      ) : (
        <div className="muted">No sites yet.</div>
      )}
    </Block>
  );
}
