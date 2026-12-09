import type { Task, TaskStatus, Verdict } from '@seoagentmcp/contracts';
import { createFileRoute, Link, Outlet, useNavigate, useParams } from '@tanstack/react-router';
import { Bar, Head, SiteChip } from '~/components/page';
import { Empty } from '~/components/states';
import { Av, actorName, Fav, Tabs } from '~/components/ui/primitives';
import { VerdictBadge } from '~/components/ui/verdict-badge';
import { type ListSearch, listSearch, source } from '~/lib/data';
import { inTaskView, TASK_VIEWS as VIEWS, type TaskView as View } from '~/lib/views';

const VIEW_LABEL: Record<View, string> = {
  needs: 'Needs you',
  agent: 'For your agent',
  done: 'Done',
  all: 'All',
};
const isView = (v: unknown): v is View => VIEWS.includes(v as View) && v !== 'all';
const STATUSES = [
  'new',
  'agent',
  'measuring',
  'done',
  'snoozed',
] as const satisfies readonly TaskStatus[];
const isStatus = (v: unknown): v is TaskStatus => (STATUSES as readonly unknown[]).includes(v);

export const Route = createFileRoute('/_app/tasks')({
  validateSearch: (
    s: Record<string, unknown>,
  ): ListSearch & { view?: View; full?: TaskStatus } => ({
    ...listSearch(s),
    ...(isView(s.view) ? { view: s.view } : {}),
    ...(isStatus(s.full) ? { full: s.full } : {}),
  }),
  loaderDeps: ({ search }) => ({ site: search.site, ds: search.ds }),
  loader: async ({ deps }) => {
    const ds = source(deps);
    const [tasks, verdicts, sites] = await Promise.all([
      ds.listTasks(deps.site),
      ds.listVerdicts(deps.site),
      ds.listSites(),
    ]);
    const broken = sites
      .filter((s) => s.status === 'active' && (!deps.site || s.domain === deps.site))
      .flatMap((s) =>
        s.sources
          .filter((src) => src.status === 'broken' || src.status === 'revoked')
          .map((src) => ({ site: s.domain, ...src })),
      );
    return { tasks, verdicts, broken, sites: sites.map((s) => s.domain) };
  },
  head: () => ({ meta: [{ title: 'Tasks · seoagentmcp' }] }),
  component: Tasks,
});

// note: a column shows its newest cards only until "N more" opens the whole column (?full=); paging or a List view comes with real volumes.
const COL_CAP = 8;

const COLS: {
  status: TaskStatus;
  also?: TaskStatus[];
  name: string;
  hint: string;
  empty: string | null;
}[] = [
  {
    status: 'new',
    also: ['blocked'],
    name: 'Needs you',
    hint: 'from monitoring',
    empty: 'Nothing waits for you right now.',
  },
  {
    status: 'agent',
    name: 'With agent',
    hint: '',
    empty: 'Hand a card to an agent and it shows here.',
  },
  {
    status: 'measuring',
    name: 'Measuring',
    hint: 'vs control pages',
    empty: 'Shipped changes are measured 14 days against control pages.',
  },
  {
    status: 'done',
    name: 'Done',
    hint: 'verdict by data',
    empty: 'Verdicts land here: helped, hurt or no effect.',
  },
  {
    status: 'snoozed',
    also: ['dismissed'],
    name: 'Parked',
    hint: 'snoozed or dismissed',
    empty: null,
  },
];

function Tasks() {
  const { tasks, verdicts, broken, sites } = Route.useLoaderData();
  const search = Route.useSearch();
  // Not bound to the route (`Route.useNavigate`), so `to: '.'` keeps an open /tasks/$id panel.
  const navigate = useNavigate();
  const view = search.view;
  const shown = tasks
    .filter((t) => inTaskView(t, view))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const waiting =
    tasks.filter((t) => t.status === 'new' || t.status === 'blocked').length + broken.length;
  const byChange = new Map(verdicts.map((v) => [v.change_id, v]));
  return (
    <>
      <Head
        title="Tasks"
        count={
          (tasks.length > 0 || broken.length > 0) && (
            <>
              {tasks.length} · <b className="strong">{waiting} wait for you</b>
            </>
          )
        }
        api={
          <>
            <span className="c">{'// The same board, from any agent'}</span>
            {'\n'}
            <span className="k">list_tasks</span>({'{'} status: <span className="s">"new"</span>{' '}
            {'}'}){'\n'}
            <span className="k">update_task</span>(<span className="s">"T-41"</span>,{' '}
            <span className="s">"agent"</span>){'  '}
            <span className="c">{'// → With agent'}</span>
            {'\n'}
            <span className="k">ship_task</span>(<span className="s">"T-41"</span>, {'{'} commit:{' '}
            <span className="s">"c19e2aa"</span>, pages: [<span className="s">"/pricing"</span>]{' '}
            {'}'}){'  '}
            <span className="c">{'// → Measuring'}</span>
            {'\n'}
            <span className="k">create_task</span>({'{'} site:{' '}
            <span className="s">"example.com"</span>, title, why {'}'})
          </>
        }
      />
      <Bar>
        <SiteChip sites={sites} value={search.site} />
        <Tabs
          value={view ?? 'all'}
          items={VIEWS.map((v) => ({ value: v, label: VIEW_LABEL[v] }))}
          onChange={(v) =>
            navigate({
              to: '.',
              search: (({ view: _, ...rest }: Record<string, unknown>) =>
                v === 'all' ? rest : { ...rest, view: v }) as never,
              replace: true,
            })
          }
        />
      </Bar>
      {/* note: no drag and drop between columns, status changes come from agents (update_task/ship_task); add dnd with the task API */}
      {tasks.length === 0 && broken.length === 0 ? (
        <div className="page">
          <Empty
            action={
              <Link to="/onboarding/done" className="btn sm">
                Setup checklist
              </Link>
            }
          >
            No tasks yet. Drops, opportunities and agent requests show up here as history loads.
          </Empty>
        </div>
      ) : (
        <div className="board">
          {COLS.map((c) => {
            const list = shown.filter((t) => t.status === c.status || c.also?.includes(t.status));
            const full = search.full === c.status;
            const sources = c.status === 'new' && (!view || view === 'needs') ? broken : [];
            if (c.empty === null && list.length === 0) return null;
            return (
              <div className="col" key={c.status}>
                <header>
                  {c.name}
                  <span className="n">{list.length + sources.length}</span>
                  <span className="hint">{c.hint}</span>
                </header>
                {sources.map((b) => (
                  <Link
                    key={`${b.site}-${b.kind}`}
                    to="/settings/connections"
                    search={true}
                    className="tcard block text-inherit no-underline"
                  >
                    <div className="top">
                      <Fav domain={b.site} />
                      {b.site}
                    </div>
                    <div className="t">
                      {b.kind.toUpperCase()} {b.status === 'revoked' ? 'access revoked' : 'broken'}
                    </div>
                    <div className="why">
                      {b.last_error ?? 'Collection stopped.'} Reconnect it to keep data and verdicts
                      fresh.
                    </div>
                  </Link>
                ))}
                {list.length ? (
                  <>
                    {(full ? list : list.slice(0, COL_CAP)).map((t) => (
                      <TaskCard
                        key={t.id}
                        task={t}
                        verdict={t.change_id ? byChange.get(t.change_id) : undefined}
                      />
                    ))}
                    {list.length > COL_CAP && (
                      <div className="empty">
                        <Link
                          to="."
                          search={
                            ((p: Record<string, unknown>) => {
                              const { full: _, ...rest } = p;
                              return full ? rest : { ...rest, full: c.status };
                            }) as never
                          }
                          replace
                          className="underline"
                        >
                          {full ? 'Show fewer' : `${list.length - COL_CAP} more`}
                        </Link>
                      </div>
                    )}
                  </>
                ) : (
                  sources.length === 0 && <div className="empty">{c.empty}</div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <Outlet />
    </>
  );
}

function TaskCard({ task: t, verdict }: { task: Task; verdict: Verdict | undefined }) {
  const params = useParams({ strict: false }) as { id?: string };
  const who = t.assignee ?? t.created_by;
  return (
    <Link
      to="/tasks/$id"
      params={{ id: t.id }}
      search={true}
      className={`tcard block cursor-pointer text-inherit no-underline${params.id === t.id ? ' sel' : ''}`}
    >
      <div className="top">
        <Fav domain={t.site} />
        {t.site}
        <span className="id mono">{t.id}</span>
      </div>
      <div className="t">{t.title}</div>
      <div className="why">{t.why}</div>
      {t.status === 'new' && (
        <div className="f">
          <Av who={t.created_by} />
          <span>by {actorName(t.created_by)}</span>
          {t.action && <span className="btn sm">{t.action}</span>}
        </div>
      )}
      {t.status === 'blocked' && (
        <div className="f">
          <Av who="me" />
          <span className="min-w-0 truncate">Waits for you: {t.reason}</span>
        </div>
      )}
      {(t.status === 'snoozed' || t.status === 'dismissed') && (
        <div className="f">
          <span className="min-w-0 truncate">
            {t.status === 'snoozed' ? `Until ${t.until}` : `Dismissed: ${t.reason}`}
          </span>
        </div>
      )}
      {t.status === 'agent' && (
        <div className="f">
          <Av who={who} />
          <span className="min-w-0 truncate">With {actorName(who)}</span>
        </div>
      )}
      {t.status === 'measuring' && (
        <>
          <div className="f">
            <Av who={who} />
            <span>{verdict ? `Day ${verdict.day} of ${verdict.window_days}` : 'Measuring'}</span>
          </div>
          {verdict && (
            <div className="meter">
              <i
                style={{ width: `${Math.min(100, (verdict.day / verdict.window_days) * 100)}%` }}
              />
            </div>
          )}
        </>
      )}
      {t.status === 'done' && (
        <div className="f">
          <Av who={who} />
          {t.outcome && <VerdictBadge outcome={t.outcome} verdict={verdict} className="ml-auto" />}
        </div>
      )}
    </Link>
  );
}
