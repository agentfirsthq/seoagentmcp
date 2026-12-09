import { DotMatrix, GlowLine } from '@seoagentmcp/ui/charts';
import { pct, range } from '@seoagentmcp/ui/format';
import { firstActive } from '@seoagentmcp/ui/stats';
import { createFileRoute, Link } from '@tanstack/react-router';
import { createColumnHelper } from '@tanstack/react-table';
import { DataTable } from '~/components/data-table';
import { Bar, Delta, Head, SiteChip } from '~/components/page';
import { Empty } from '~/components/states';
import { Badge } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';
import { periodRows, type PeriodRow as Row } from '~/lib/views';

export const Route = createFileRoute('/_app/data')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const sites = await ds.listSites();
    const domain = deps.site ?? (sites.find((s) => s.is_default) ?? sites[0])?.domain;
    if (!domain)
      return { domains: [], domain: undefined, summary: null, clicks: null, impressions: null };
    const [summary, clicks, impressions] = await Promise.all([
      ds.getSummary(domain),
      ds.getSeries(domain, 'clicks'),
      ds.getSeries(domain, 'impressions'),
    ]);
    return { domains: sites.map((s) => s.domain), domain, summary, clicks, impressions };
  },
  head: () => ({ meta: [{ title: 'Data · seoagentmcp' }] }),
  component: DataPage,
});

const col = createColumnHelper<Row>();
const columns = [
  col.accessor('metric', {
    header: 'Metric',
    enableSorting: false,
    cell: (c) => <b className="font-medium">{c.getValue()}</b>,
  }),
  col.accessor('current', { header: 'This period', enableSorting: false, meta: { num: true } }),
  col.accessor('previous', { header: 'Previous', enableSorting: false, meta: { num: true } }),
  col.accessor('delta', {
    header: 'Δ',
    enableSorting: false,
    meta: { num: true },
    cell: (c) =>
      c.row.original.position ? (
        <Delta
          v={c.getValue()}
          invert
          fmt={(v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`}
        />
      ) : (
        <Delta v={c.getValue()} fmt={pct} />
      ),
  }),
];

const statusLabel = {
  ok: ['ok', 'Complete'],
  partial: ['warn', 'Partial'],
  stale: ['bad', 'Stale'],
  backfilling: ['info', 'Backfilling'],
  no_data: [undefined, 'No data'],
} as const;

function DataPage() {
  const { domains, domain, summary, clicks, impressions } = Route.useLoaderData();
  const { site } = Route.useSearch();
  const hasSeries = !!clicks?.points.length;
  // Align impressions to the clicks dates; a missing day falls back to 0 so both lines keep one x axis.
  const imp = new Map(impressions?.points.map((p) => [p.date, p.value]));
  const allDates = clicks?.points.map((p) => p.date) ?? [];
  const allClicks = clicks?.points.map((p) => p.value) ?? [];
  const allImp = allDates.map((d) => imp.get(d) ?? 0);
  // Skip the leading days before both lines have data, so indexing to day 1 does not divide by zero.
  const from = firstActive(allClicks, allImp);
  const dates = allDates.slice(from);
  return (
    <>
      <Head title="Data" count={domain}>
        {domain && (
          <Link to="/sites/$domain" params={{ domain }} className="btn sm">
            Open site
          </Link>
        )}
      </Head>
      <Bar>
        <SiteChip sites={domains} value={site ?? domain} single />
      </Bar>
      <div className="page vstack">
        {!summary ? (
          <Empty>
            No summary yet. Totals and the period comparison appear here once the site has Search
            Console data.
          </Empty>
        ) : (
          <>
            <div className="card w">
              <header>
                <h2>Period comparison</h2>
                <Badge tone={statusLabel[summary.data_status][0]}>
                  {statusLabel[summary.data_status][1]}
                </Badge>
              </header>
              <div className="muted mb-2.5">
                <b className="strong">{range(summary.period)}</b> vs {range(summary.compare)}
                {summary.partial_days > 0 && (
                  <> · last {summary.partial_days} days are still collecting, totals may rise</>
                )}
              </div>
              <DataTable data={periodRows(summary)} columns={columns} />
            </div>
            <div className="card w">
              <header>
                <h2>Clicks per day</h2>
                {clicks && <span className="muted">{range(clicks.period)}</span>}
              </header>
              {hasSeries ? (
                <DotMatrix points={clicks.points} partialFrom={clicks.partial_from} />
              ) : (
                <Empty>No daily series for this site yet.</Empty>
              )}
            </div>
            <div className="card w">
              <header>
                <h2>Clicks vs impressions</h2>
                <span className="muted">indexed to first day = 100</span>
              </header>
              {hasSeries && clicks && impressions ? (
                <GlowLine
                  dates={dates}
                  a={{ label: 'Clicks', values: allClicks.slice(from) }}
                  c={{ label: 'Impressions', values: allImp.slice(from) }}
                />
              ) : (
                <Empty>No daily series for this site yet.</Empty>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
