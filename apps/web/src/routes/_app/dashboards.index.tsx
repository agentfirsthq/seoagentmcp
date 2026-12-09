import type { Change, Dashboard, Summary, Task, Verdict, Widget } from '@seoagentmcp/contracts';
import { day, plural } from '@seoagentmcp/ui/format';
import { createFileRoute, Link } from '@tanstack/react-router';
import {
  ChartLine,
  Check,
  Copy,
  Globe,
  LayoutGrid,
  ListTodo,
  type LucideIcon,
  Plus,
  Rows3,
  Scale,
  Sparkles,
  SquareActivity,
} from 'lucide-react';
import { MEASURE_LABEL, type Measure, metricFigure } from '~/components/metric';
import { Bar, Head, SiteChip } from '~/components/page';
import { Av, actorName, Button, Fav } from '~/components/ui/primitives';
import { outcomeCounts } from '~/lib/dashboards';
import { listSearch, pickedSites, source } from '~/lib/data';
import { useCopy } from '~/lib/use-copy';

export const Route = createFileRoute('/_app/dashboards/')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const [dashboards, sites, summaries, tasks, changes, verdicts] = await Promise.all([
      ds.listDashboards(),
      ds.listSites(),
      ds.listSummaries(),
      ds.listTasks(),
      ds.listChanges(),
      ds.listVerdicts(),
    ]);
    return { dashboards, domains: sites.map((s) => s.domain), summaries, tasks, changes, verdicts };
  },
  head: () => ({ meta: [{ title: 'Dashboards · seoagentmcp' }] }),
  component: Dashboards,
});

const ASK =
  'Build me a dashboard of the pages that lost clicks this month and the queries behind them';

const API = `list_dashboards()
get_dashboard({ id: "trailgear-weekly" })
save_dashboard({ site: "trailgear.example", title: "TrailGear weekly", widgets: [
  { type: "metric", title: "Clicks", span: 3, measure: "clicks" },
  { type: "table", title: "Dropping queries", span: 6, object: "queries", view: "dropping", limit: 5 },
]})`;

type Scope = { summaries: Summary[]; tasks: Task[]; changes: Change[]; verdicts: Verdict[] };

function Dashboards() {
  const { dashboards, domains, ...all } = Route.useLoaderData();
  const { site } = Route.useSearch();
  const shown = dashboards
    .filter((d) => !site || d.site === null || pickedSites(site).includes(d.site))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const scope = (d: Dashboard): Scope => {
    const mine = <T extends { site: string }>(rows: T[]) =>
      d.site ? rows.filter((r) => r.site === d.site) : rows;
    return {
      summaries: mine(all.summaries),
      tasks: mine(all.tasks),
      changes: mine(all.changes),
      verdicts: mine(all.verdicts),
    };
  };
  return (
    <>
      <Head title="Dashboards" count={dashboards.length || undefined} api={API} />
      {dashboards.length > 0 && (
        <Bar>
          <SiteChip sites={domains} value={site} />
        </Bar>
      )}
      <div className="dgrid">
        {shown.map((d) => (
          <DashCard key={d.id} d={d} scope={scope(d)} />
        ))}
        <AskCard />
        <BuildCard />
      </div>
    </>
  );
}

const FALLBACK: Measure[] = ['clicks', 'impressions', 'position'];

/** The dashboard's own metric widgets first, topped up to three with the basics. */
const headline = (d: Dashboard) =>
  [
    ...new Set([
      ...d.widgets.flatMap((w) => (w.type === 'metric' ? [w.measure] : [])),
      ...FALLBACK,
    ]),
  ].slice(0, 3);

const ICON: Record<Exclude<Widget['type'], 'metric'>, LucideIcon> = {
  trend: ChartLine,
  table: Rows3,
  changes: SquareActivity,
  outcomes: Scale,
  sites: Globe,
  tasks: ListTodo,
};

function DashCard({ d, scope }: { d: Dashboard; scope: Scope }) {
  const inside = d.widgets.flatMap((w) => (w.type === 'metric' ? [] : [w]));
  const waiting = scope.tasks.filter((t) => t.status === 'new').length;
  const { hurt, helped } = outcomeCounts(scope.changes, scope.verdicts);
  const signals = [
    waiting > 0 && {
      k: 'warn',
      text: waiting === 1 ? '1 task waits for you' : `${waiting} tasks wait for you`,
    },
    hurt > 0 && { k: 'bad', text: `${plural(hurt, 'change')} hurt` },
    helped > 0 && { k: 'ok', text: `${helped} helped` },
  ].filter((x) => x !== false);
  return (
    <Link to="/dashboards/$id" params={{ id: d.id }} className="card dcard">
      <div className="dc-head">
        <span className="t">{d.title}</span>
        <span className="sub">
          {d.site ? <Fav domain={d.site} size={16} /> : <Globe />}
          <span className="nm">{d.site ?? 'All sites'}</span>
          <span className="sp" />
          <Av who={d.created_by} />
          <span title={`Built by ${actorName(d.created_by)}`}>{day(d.updated_at)}</span>
        </span>
      </div>
      <div className="dc-kpis">
        {headline(d).map((m) => {
          const f = metricFigure(m, scope.summaries, scope.tasks);
          return (
            <div key={m}>
              <span className="muted">{MEASURE_LABEL[m]}</span>
              <b>{f.value}</b>
              <span className="kpi-d">{f.delta}</span>
            </div>
          );
        })}
      </div>
      {inside.length > 0 && (
        <div className="dc-in">
          {inside.slice(0, 4).map((w) => {
            const Icon = ICON[w.type];
            return (
              <span key={w.title} className="chip">
                <Icon />
                {w.title}
              </span>
            );
          })}
          {inside.length > 4 && <span className="muted">+{inside.length - 4}</span>}
        </div>
      )}
      <div className="dc-foot">
        {signals.length ? (
          signals.map((s) => (
            <span key={s.k} className={`flag ${s.k}`}>
              <i />
              {s.text}
            </span>
          ))
        ) : (
          <span className="muted">Nothing needs you · {plural(d.widgets.length, 'widget')}</span>
        )}
      </div>
    </Link>
  );
}

function CopyAsk() {
  const [copied, copy] = useCopy(ASK);
  return (
    <Button size="sm" onClick={copy}>
      {copied ? <Check /> : <Copy />}
      {copied ? 'Copied' : 'Copy prompt'}
    </Button>
  );
}

function BuildCard() {
  return (
    <div className="card dcard ask">
      <LayoutGrid />
      <b>Build one yourself</b>
      <span>Pick a site, add numbers, trends and tables, and see the result as you go.</span>
      <Link to="/dashboards/edit" className="btn sm">
        <Plus />
        New dashboard
      </Link>
    </div>
  );
}

function AskCard() {
  return (
    <div className="card dcard ask">
      <Sparkles />
      <b>Ask an agent for a dashboard</b>
      <span>“{ASK}”</span>
      <CopyAsk />
    </div>
  );
}
