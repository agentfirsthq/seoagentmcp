import { Spark } from '@seoagentmcp/ui/charts';
import { num, pct } from '@seoagentmcp/ui/format';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { createColumnHelper } from '@tanstack/react-table';
import { Globe, Plus } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '~/components/data-table';
import { Delta, Head } from '~/components/page';
import { Button, Dot, Fav, Tabs } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';
import { SOURCE_TONE } from '~/lib/source-status';
import { inSiteView, type SiteRow as Row, SITE_VIEWS, type SiteView, siteRow } from '~/lib/views';

export const Route = createFileRoute('/_app/sites/')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const [sites, summaries, tasks] = await Promise.all([
      ds.listSites(),
      ds.listSummaries(),
      ds.listTasks(),
    ]);
    const series = await Promise.all(sites.map((s) => ds.getSeries(s.domain, 'clicks')));
    return sites.map((site, i) =>
      siteRow(
        site,
        summaries,
        tasks.filter((t) => t.site === site.domain && t.status !== 'done').length,
        series[i]?.points.map((p) => p.value) ?? [],
      ),
    );
  },
  head: () => ({ meta: [{ title: 'Sites · seoagentmcp' }] }),
  component: Sites,
});

const trendTone = (delta: number | null) => (!delta ? 'flat' : delta > 0 ? 'up' : 'down');

const col = createColumnHelper<Row>();
const columns = [
  col.accessor((r) => r.site.display_name, {
    id: 'site',
    header: 'Site',
    meta: { icon: Globe },
    cell: (c) => (
      <span className="inline-flex items-center gap-2">
        <Fav domain={c.row.original.site.domain} />
        <b className="font-medium">{c.getValue()}</b>
      </span>
    ),
  }),
  col.accessor('spark', {
    header: 'Clicks · 28d',
    enableSorting: false,
    meta: { width: 150, hideSm: true },
    cell: (c) =>
      c.getValue().length ? (
        <Spark values={c.getValue()} tone={trendTone(c.row.original.delta)} />
      ) : (
        <span className="muted">—</span>
      ),
  }),
  col.accessor('clicks', {
    header: 'Clicks',
    meta: { num: true },
    cell: (c) => num(c.getValue()),
  }),
  col.accessor('delta', {
    header: 'Δ',
    meta: { num: true },
    cell: (c) => <Delta v={c.getValue()} fmt={pct} />,
  }),
  // note: AI visits columns show "—" until Cloudflare/Umami collection lands; the snapshot has no such data.
  col.display({
    id: 'ai',
    header: 'AI visits',
    meta: { num: true, hideSm: true },
    cell: () => <span className="muted">—</span>,
  }),
  col.accessor('sources', {
    header: 'Sources',
    enableSorting: false,
    meta: { hideSm: true },
    cell: (c) => {
      const src = c.getValue();
      const broken = src.find((s) => s.status === 'broken' || s.status === 'revoked');
      return (
        <>
          <span className="srcdots" title={src.map((s) => `${s.kind}: ${s.status}`).join(', ')}>
            {src.map((s) => (
              <Dot key={s.kind} tone={SOURCE_TONE[s.status].dot} />
            ))}
          </span>
          {broken && <span className="down">{broken.kind.toUpperCase()} broken</span>}
        </>
      );
    },
  }),
  col.accessor('open', {
    header: 'Open tasks',
    meta: { num: true },
    cell: (c) => c.getValue() || <span className="muted">—</span>,
  }),
];

function Sites() {
  const rows = Route.useLoaderData();
  const navigate = useNavigate();
  const [view, setView] = useState<SiteView>('All');
  const shown = rows.filter((r) => inSiteView(r, view));
  return (
    <>
      <Head
        title="Sites"
        count={rows.length}
        api={
          <>
            <span className="k">query</span>({'{'} object: <span className="s">"sites"</span>,
            fields: [<span className="s">"clicks_28d"</span>, <span className="s">"sources"</span>,{' '}
            <span className="s">"open_tasks"</span>] {'}'})
          </>
        }
      >
        <Button size="sm" onClick={() => navigate({ to: '/onboarding/sites' })}>
          <Plus />
          Add site
        </Button>
      </Head>
      <div className="page">
        <DataTable
          data={shown}
          columns={columns}
          tools
          bar={<Tabs value={view} items={SITE_VIEWS} onChange={setView} />}
          sort={[{ id: 'clicks', desc: true }]}
          onRowClick={(r) => navigate({ to: '/sites/$domain', params: { domain: r.site.domain } })}
          empty={
            rows.length ? 'No sites in this view.' : 'No sites yet. Add one from Search Console.'
          }
          footer={(list) => [
            null,
            null,
            `Sum ${num(list.reduce((a, r) => a + (r.clicks ?? 0), 0))}`,
            null,
            null,
            null,
            null,
          ]}
        />
      </div>
    </>
  );
}
