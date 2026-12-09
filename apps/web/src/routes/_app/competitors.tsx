import type { RivalPage } from '@seoagentmcp/contracts';
import { day } from '@seoagentmcp/ui/format';
import { createFileRoute } from '@tanstack/react-router';
import { createColumnHelper } from '@tanstack/react-table';
import { Calendar, FileText, Globe, Search } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '~/components/data-table';
import { Head, SiteCell, SiteChip } from '~/components/page';
import { Empty } from '~/components/states';
import { Tabs } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';

export const Route = createFileRoute('/_app/competitors')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const [pages, reads, sites] = await Promise.all([
      ds.listRivalPages(deps.site),
      ds.listRivalReads(deps.site),
      ds.listSites(),
    ]);
    return { pages, failed: reads.filter((r) => r.error), sites: sites.map((s) => s.domain) };
  },
  head: () => ({ meta: [{ title: 'Competitor pages · seoagentmcp' }] }),
  component: Competitors,
});

const VIEWS = ['All', 'New pages', 'Edited', 'Ranking'] as const;
type View = (typeof VIEWS)[number];

const WHAT: Record<NonNullable<RivalPage['change']>, string> = {
  new_page: 'New page',
  title: 'Title changed',
  h1: 'H1 changed',
  content: 'Content changed',
};

const inView = (p: RivalPage, view: View) =>
  view === 'All' ||
  (view === 'New pages' && p.change === 'new_page') ||
  (view === 'Edited' && p.change !== null && p.change !== 'new_page') ||
  (view === 'Ranking' && p.queries > 0);

const pathOf = (url: string) => {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
};

const isWebUrl = (url: string) => /^https?:\/\//i.test(url);

const col = createColumnHelper<RivalPage>();
const columns = [
  col.accessor((p) => p.changed_at ?? p.first_seen, {
    id: 'date',
    header: 'Date',
    meta: { icon: Calendar },
    cell: (c) => day(c.getValue()),
  }),
  col.accessor('rival', {
    header: 'Competitor',
    meta: { icon: Globe, hideSm: true },
    cell: (c) => <SiteCell domain={c.getValue()} />,
  }),
  col.accessor((p) => p.title ?? pathOf(p.url), {
    id: 'page',
    header: 'Page',
    meta: { icon: FileText },
    cell: (c) => {
      const url = c.row.original.url;
      const label = (
        <>
          <b className="font-medium">{c.getValue()}</b>{' '}
          <span className="mono muted">{pathOf(url)}</span>
        </>
      );
      const className = 'inline-block max-w-[520px] truncate align-bottom';
      return isWebUrl(url) ? (
        <a href={url} target="_blank" rel="noreferrer" className={className} title={url}>
          {label}
        </a>
      ) : (
        <span className={className} title={url}>
          {label}
        </span>
      );
    },
  }),
  col.accessor((p) => (p.change ? WHAT[p.change] : ''), {
    id: 'change',
    header: 'Change',
    cell: (c) => c.getValue() || <span className="muted">—</span>,
  }),
  col.accessor((p) => p.position ?? 999, {
    id: 'rank',
    header: 'Ranks for',
    meta: { icon: Search, hideSm: true },
    cell: (c) => {
      const p = c.row.original;
      if (!p.top_query) return <span className="muted">—</span>;
      return (
        <span title={`${p.queries} of your queries`}>
          #{p.position} {p.top_query}
          {p.queries > 1 && <span className="muted"> +{p.queries - 1}</span>}
        </span>
      );
    },
  }),
];

function Competitors() {
  const { pages, failed, sites } = Route.useLoaderData();
  const { site } = Route.useSearch();
  const [view, setView] = useState<View>('All');
  return (
    <>
      <Head title="Competitor pages" count={pages.length || undefined} />
      <div className="page">
        {failed.map((r) => (
          <div key={`${r.site}/${r.rival}`} role="alert" className="small text-[var(--danger)]">
            {r.rival}: {r.error}
            {r.checked_at ? ` (last good read ${day(r.checked_at)})` : ' (never read)'}
          </div>
        ))}
        {pages.length === 0 ? (
          <Empty>
            No competitor pages yet. Add competitors to a site's context: their sitemaps are read
            weekly, and pages that rank for your queries are watched for edits.
          </Empty>
        ) : (
          <DataTable
            data={pages.filter((p) => inView(p, view))}
            columns={columns}
            tools
            bar={
              <>
                <Tabs value={view} items={VIEWS} onChange={setView} />
                <SiteChip sites={sites} value={site} />
              </>
            }
            sort={[{ id: 'date', desc: true }]}
            empty="No pages in this view."
            footer="Sitemaps weekly; edits from the live page and the Internet Archive"
          />
        )}
      </div>
    </>
  );
}
