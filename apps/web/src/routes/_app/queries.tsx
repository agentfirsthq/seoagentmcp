import type { QueryRow } from '@seoagentmcp/contracts';
import { ctr, num, pos } from '@seoagentmcp/ui/format';
import { createFileRoute } from '@tanstack/react-router';
import { createColumnHelper } from '@tanstack/react-table';
import { Globe, Search } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '~/components/data-table';
import { Delta, Head, ListApi, SiteCell, SiteChip } from '~/components/page';
import { Tabs } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';
import { inQueryView, QUERY_VIEWS, type QueryView } from '~/lib/views';

export const Route = createFileRoute('/_app/queries')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const [queries, sites] = await Promise.all([ds.listQueries(deps.site), ds.listSites()]);
    return { queries, domains: sites.map((s) => s.domain) };
  },
  head: () => ({ meta: [{ title: 'Queries · seoagentmcp' }] }),
  component: Queries,
});

const col = createColumnHelper<QueryRow>();
const columns = [
  col.accessor('query', {
    header: 'Query',
    meta: { icon: Search },
    cell: (c) =>
      c.getValue() ? (
        <b className="font-medium">{c.getValue()}</b>
      ) : (
        <span className="muted">(anonymized queries)</span>
      ),
  }),
  col.accessor('site', {
    header: 'Site',
    meta: { icon: Globe, hideSm: true },
    cell: (c) => <SiteCell domain={c.getValue()} />,
  }),
  col.accessor('clicks', { header: 'Clicks', meta: { num: true }, cell: (c) => num(c.getValue()) }),
  col.accessor('impressions', {
    header: 'Impressions',
    meta: { num: true },
    cell: (c) => num(c.getValue()),
  }),
  col.accessor('ctr', {
    header: 'CTR',
    meta: { num: true, hideSm: true },
    cell: (c) => ctr(c.getValue()),
  }),
  col.accessor('position', {
    header: 'Position',
    meta: { num: true },
    cell: (c) => pos(c.getValue()),
  }),
  col.accessor('position_delta', {
    header: 'Pos Δ',
    meta: { num: true, hideSm: true },
    // negative = moved up = good, so the colors are inverted
    cell: (c) => (
      <Delta
        v={c.getValue()}
        invert
        fmt={(v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`}
      />
    ),
  }),
  col.accessor('top_path', {
    header: 'Top page',
    meta: { hideSm: true },
    cell: (c) =>
      c.getValue() ? (
        <span className="mono">{c.getValue()}</span>
      ) : (
        <span className="muted">—</span>
      ),
  }),
];

function Queries() {
  const { queries, domains } = Route.useLoaderData();
  const { site } = Route.useSearch();
  const [view, setView] = useState<QueryView>('All');
  const shown = queries.filter((q) => inQueryView(q, view));
  return (
    <>
      <Head
        title="Queries"
        count={queries.length}
        api={<ListApi object="queries" sort="impressions" site={site} />}
      />
      <div className="page">
        <DataTable
          data={shown}
          columns={columns}
          tools
          bar={
            <>
              <Tabs value={view} items={QUERY_VIEWS} onChange={setView} />
              <SiteChip sites={domains} value={site} />
            </>
          }
          sort={[{ id: 'impressions', desc: true }]}
          empty={
            view === 'AI Overview'
              ? 'AI Overview needs AI answers data, which is not collected yet. Queries where Google shows an AI Overview will appear here once it is.'
              : queries.length
                ? 'No queries in this view.'
                : 'Search queries appear here after the first Search Console sync. Connect a site in Sites.'
          }
        />
      </div>
    </>
  );
}
