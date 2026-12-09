import type { PageRow } from '@seoagentmcp/contracts';
import { ctr, num, pct, pos } from '@seoagentmcp/ui/format';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { createColumnHelper } from '@tanstack/react-table';
import { FileText, Globe } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '~/components/data-table';
import { Delta, Head, ListApi, SiteCell, SiteChip } from '~/components/page';
import { Tabs } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';
import { inPageView, PAGE_VIEWS, type PageView } from '~/lib/views';

export const Route = createFileRoute('/_app/pages')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const [pages, sites] = await Promise.all([ds.listPages(deps.site), ds.listSites()]);
    return { pages, domains: sites.map((s) => s.domain) };
  },
  head: () => ({ meta: [{ title: 'Pages · seoagentmcp' }] }),
  component: Pages,
});

const col = createColumnHelper<PageRow>();
const columns = [
  col.accessor('path', {
    header: 'Page',
    meta: { icon: FileText },
    cell: (c) => <b className="mono font-medium">{c.getValue()}</b>,
  }),
  col.accessor('site', {
    header: 'Site',
    meta: { icon: Globe, hideSm: true },
    cell: (c) => <SiteCell domain={c.getValue()} />,
  }),
  col.accessor('clicks', { header: 'Clicks', meta: { num: true }, cell: (c) => num(c.getValue()) }),
  col.accessor('impressions', {
    header: 'Impressions',
    meta: { num: true, hideSm: true },
    cell: (c) => num(c.getValue()),
  }),
  col.accessor('ctr', {
    header: 'CTR',
    meta: { num: true, hideSm: true },
    cell: (c) => ctr(c.getValue()),
  }),
  col.accessor('position', {
    header: 'Position',
    meta: { num: true, hideSm: true },
    cell: (c) => pos(c.getValue()),
  }),
  col.accessor('clicks_delta', {
    header: 'Clicks Δ',
    meta: { num: true },
    cell: (c) => <Delta v={c.getValue()} fmt={pct} />,
  }),
  col.accessor('queries', {
    header: 'Queries',
    meta: { num: true, hideSm: true },
    cell: (c) => num(c.getValue()),
  }),
];

// note: views are limited to what the snapshot carries (clicks change); "Not indexed" and "No AI citations" need index and AI-answer data.

function Pages() {
  const { pages, domains } = Route.useLoaderData();
  const { site } = Route.useSearch();
  const [view, setView] = useState<PageView>('All');
  const navigate = useNavigate();
  const shown = pages.filter((p) => inPageView(p, view));
  return (
    <>
      <Head
        title="Pages"
        count={pages.length}
        api={<ListApi object="pages" sort="clicks" site={site} />}
      />
      <div className="page">
        <DataTable
          data={shown}
          columns={columns}
          tools
          bar={
            <>
              <Tabs value={view} items={PAGE_VIEWS} onChange={setView} />
              <SiteChip sites={domains} value={site} />
            </>
          }
          sort={[{ id: 'clicks', desc: true }]}
          onRowClick={(p) => navigate({ to: '/page', search: { site: p.site, path: p.path } })}
          empty={
            pages.length
              ? 'No pages in this view.'
              : 'Pages with Search Console traffic appear here after the first sync. Connect a site in Sites.'
          }
        />
      </div>
    </>
  );
}
