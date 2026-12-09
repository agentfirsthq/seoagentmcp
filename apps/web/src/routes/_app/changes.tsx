import type { Change, Task } from '@seoagentmcp/contracts';
import { day } from '@seoagentmcp/ui/format';
import { createFileRoute, Link } from '@tanstack/react-router';
import { createColumnHelper } from '@tanstack/react-table';
import { Bot, Calendar, GitCommitHorizontal, Globe, Scale } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '~/components/data-table';
import { Head, SiteCell, SiteChip } from '~/components/page';
import { Empty } from '~/components/states';
import { Av, actorName, Card, Fav, Tabs } from '~/components/ui/primitives';
import { VerdictBadge } from '~/components/ui/verdict-badge';
import { isMeasured, VerdictPlot } from '~/components/verdict-plot';
import { listSearch, source } from '~/lib/data';
import {
  CHANGE_VIEWS,
  type ChangeView,
  changeOutcome,
  changeSortValue,
  inChangeView,
  type ChangeRow as Row,
} from '~/lib/views';

export const Route = createFileRoute('/_app/changes')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const [changes, verdicts, tasks, sites] = await Promise.all([
      ds.listChanges(deps.site),
      ds.listVerdicts(deps.site),
      ds.listTasks(deps.site),
      ds.listSites(),
    ]);
    const byChange = new Map(verdicts.map((v) => [v.change_id, v]));
    const rows: Row[] = changes.map((change) => ({ change, verdict: byChange.get(change.id) }));
    return { rows, tasks, sites: sites.map((s) => s.domain) };
  },
  head: () => ({ meta: [{ title: 'Changes · seoagentmcp' }] }),
  component: Changes,
});

function RowBadge({ row }: { row: Row }) {
  return <VerdictBadge outcome={changeOutcome(row)} verdict={row.verdict} />;
}

const SOURCE: Record<Change['source'], string> = {
  manual: 'Manual',
  agent: 'Agent',
  page_watch: 'Page watch',
  import: 'Import',
  deploy: 'Deploy',
};

const col = createColumnHelper<Row>();
const columns = [
  col.accessor((r) => r.change.date, {
    id: 'date',
    header: 'Date',
    meta: { icon: Calendar },
    cell: (c) => day(c.getValue()),
  }),
  col.accessor((r) => r.change.site, {
    id: 'site',
    header: 'Site',
    meta: { icon: Globe, hideSm: true },
    cell: (c) => <SiteCell domain={c.getValue()} />,
  }),
  col.accessor((r) => r.change.title, {
    id: 'title',
    header: 'Change',
    meta: { icon: GitCommitHorizontal },
    cell: (c) => {
      const { commit } = c.row.original.change;
      return (
        <span className="inline-block max-w-[520px] truncate align-bottom" title={c.getValue()}>
          {commit && <span className="mono muted">{commit.slice(0, 7)} </span>}
          <b className="font-medium">{c.getValue()}</b>
        </span>
      );
    },
  }),
  col.accessor((r) => r.change.paths.length, {
    id: 'paths',
    header: 'Paths',
    meta: { num: true, hideSm: true },
    cell: (c) => (
      <span title={c.row.original.change.paths.join('\n')}>
        {c.getValue() || <span className="muted">—</span>}
      </span>
    ),
  }),
  col.accessor((r) => r.change.source, {
    id: 'source',
    header: 'Source',
    meta: { hideSm: true },
    cell: (c) => SOURCE[c.getValue()],
  }),
  col.accessor((r) => r.change.created_by ?? '', {
    id: 'by',
    header: 'By',
    meta: { icon: Bot, hideSm: true },
    cell: (c) =>
      c.getValue() ? (
        <span className="inline-flex items-center gap-1.5">
          <Av who={c.getValue()} />
          {actorName(c.getValue())}
        </span>
      ) : (
        <span className="muted">—</span>
      ),
  }),
  // Sorted by measured change; unmeasured rows (no verdict yet, still measuring) go last.
  col.accessor(changeSortValue, {
    id: 'verdict',
    header: 'Verdict',
    meta: { icon: Scale },
    cell: (c) => <RowBadge row={c.row.original} />,
  }),
];

function Changes() {
  const { rows, tasks, sites } = Route.useLoaderData();
  const { site } = Route.useSearch();
  const [view, setView] = useState<ChangeView>('All');
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = rows.filter((r) => inChangeView(r, view));
  const open = rows.find((r) => r.change.id === openId);
  return (
    <>
      <Head
        title="Changes"
        count={rows.length || undefined}
        api={
          <>
            <span className="k">query</span>({'{'} object: <span className="s">"changes"</span>,
            filter: {'{'} verdict: {'{'} ne: <span className="k">null</span> {'}'} {'}'}, sort: [
            {'{'} shipped: <span className="s">"desc"</span> {'}'}] {'}'})
          </>
        }
      />
      <div className="page">
        {rows.length === 0 ? (
          <Empty>
            No changes yet. Edits your agents ship, and changes the page watch finds, are listed
            here and measured 14 days against control pages.
          </Empty>
        ) : (
          <>
            {open && (
              <ChangeCard row={open} task={tasks.find((t) => t.change_id === open.change.id)} />
            )}
            <DataTable
              data={shown}
              columns={columns}
              tools
              bar={
                <>
                  <Tabs value={view} items={CHANGE_VIEWS} onChange={setView} />
                  <SiteChip sites={sites} value={site} />
                </>
              }
              sort={[{ id: 'date', desc: true }]}
              rowRole="button"
              onRowClick={(r) => setOpenId(openId === r.change.id ? null : r.change.id)}
              empty="No changes in this view."
              footer="Click a row to see its verdict"
            />
          </>
        )}
      </div>
    </>
  );
}

function ChangeCard({ row, task }: { row: Row; task: Task | undefined }) {
  const { change, verdict } = row;
  return (
    <Card className="pad mb-4">
      <div className="hstack wrap">
        <Fav domain={change.site} />
        <b>{change.title}</b>
        <span className="muted">
          {change.site} · {day(change.date)}
        </span>
        <span className="flex-1" />
        <RowBadge row={row} />
        {task && (
          <Link to="/tasks/$id" params={{ id: task.id }} search={true} className="chip">
            {task.id}
          </Link>
        )}
      </div>
      {change.note && <div className="muted">{change.note}</div>}
      {change.paths.length > 0 && (
        <div className="mono muted">
          {change.paths.slice(0, 6).join(', ')}
          {change.paths.length > 6 && ` +${change.paths.length - 6} more`}
        </div>
      )}
      {isMeasured(verdict) ? (
        <VerdictPlot verdict={verdict} date={change.date} legendClass="legend m-0" />
      ) : (
        <div className="muted">
          {verdict
            ? 'The verdict has no daily data to chart yet.'
            : 'No verdict for this change: it is not measured against control pages.'}
        </div>
      )}
    </Card>
  );
}
