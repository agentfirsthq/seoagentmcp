import type { Dashboard, Metric, Widget } from '@seoagentmcp/contracts';
import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { MEASURE_LABEL } from '~/components/metric';
import { SitePicker } from '~/components/page';
import { Button } from '~/components/ui/primitives';
import { dashboardData, WidgetView } from '~/components/widgets';
import { deleteDashboard, saveDashboard } from '~/lib/dashboard-store';
import { type ListSearch, listSearch, source } from '~/lib/data';

type Search = ListSearch & { id?: string };

export const Route = createFileRoute('/_app/dashboards/edit')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...listSearch(s),
    ...(typeof s.id === 'string' ? { id: s.id } : {}),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source({ ...(deps.ds ? { ds: deps.ds } : {}) });
    const existing = deps.id ? await ds.getDashboard(deps.id) : null;
    const site = deps.site ?? existing?.site ?? null;
    // Every trend metric is loaded once so any widget the owner adds previews without a reload.
    const probe = {
      ...(existing ?? BLANK),
      site,
      widgets: [{ ...ADD.trend, metrics: ['clicks', 'impressions', 'ctr', 'position'] }],
    } as Dashboard;
    return { existing, site, data: await dashboardData(ds, probe) };
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.existing ? 'Edit' : 'New'} dashboard · seoagentmcp` }],
  }),
  component: Editor,
});

const now = () => new Date().toISOString();
const BLANK: Dashboard = {
  id: 'new',
  title: '',
  site: null,
  created_by: 'me',
  prompt: null,
  widgets: [],
  created_at: now(),
  updated_at: now(),
};

type Kind = Widget['type'];
const ADD: { [K in Kind]: Extract<Widget, { type: K }> } = {
  metric: { type: 'metric', title: 'Clicks', span: 3, measure: 'clicks' },
  trend: { type: 'trend', title: 'Clicks trend', span: 8, metrics: ['clicks'], days: 28 },
  table: {
    type: 'table',
    title: 'Top queries',
    span: 6,
    object: 'queries',
    view: 'top',
    limit: 10,
  },
  changes: { type: 'changes', title: 'Recent changes', span: 6, limit: 5 },
  outcomes: { type: 'outcomes', title: 'Outcomes', span: 4 },
  sites: { type: 'sites', title: 'Sites', span: 6, limit: 10 },
  tasks: { type: 'tasks', title: 'Tasks', span: 6, limit: 5 },
};
const KIND_LABEL: Record<Kind, string> = {
  metric: 'Number',
  trend: 'Trend',
  table: 'Table',
  changes: 'Changes',
  outcomes: 'Outcomes',
  sites: 'Sites',
  tasks: 'Tasks',
};
const SPANS = [
  [3, '¼ width'],
  [4, '⅓ width'],
  [6, '½ width'],
  [8, '⅔ width'],
  [12, 'Full width'],
] as const;
const METRICS: Metric[] = ['clicks', 'impressions', 'ctr', 'position'];
const VIEWS = { top: 'Top', dropping: 'Dropping', growing: 'Growing', page2: 'On page 2' };

const slug = (s: string) =>
  `${
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'dashboard'
  }-${Math.random().toString(36).slice(2, 6)}`;

const uniqueTitles = (ws: Widget[]) => {
  const seen = new Map<string, number>();
  return ws.map((w) => {
    const base = w.title.trim() || KIND_LABEL[w.type];
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...w, title: n > 1 ? `${base} ${n}` : base };
  });
};

function Editor() {
  const { existing, site, data } = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const [title, setTitle] = useState(existing?.title ?? '');
  const [widgets, setWidgets] = useState<Widget[]>(
    existing?.widgets ?? [
      ADD.metric,
      { ...ADD.metric, title: 'Impressions', measure: 'impressions' },
      ADD.trend,
      ADD.table,
    ],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (i: number, w: Widget) => setWidgets((ws) => ws.map((x, j) => (j === i ? w : x)));
  const move = (i: number, d: -1 | 1) =>
    setWidgets((ws) => {
      const next = [...ws];
      const [w] = next.splice(i, 1);
      if (w) next.splice(i + d, 0, w);
      return next;
    });
  const draft: Dashboard = {
    ...(existing ?? BLANK),
    title: title.trim(),
    site,
    widgets: uniqueTitles(widgets),
  };

  const save = async () => {
    if (!draft.title) return setError('Give the dashboard a name.');
    if (!draft.widgets.length) return setError('Add at least one widget.');
    setBusy(true);
    setError('');
    try {
      const d = { ...draft, id: existing?.id ?? slug(draft.title), updated_at: now() };
      await saveDashboard({ data: d });
      await router.invalidate();
      await navigate({ to: '/dashboards/$id', params: { id: d.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!existing || !confirm(`Delete “${existing.title}”? This can't be undone.`)) return;
    setBusy(true);
    await deleteDashboard({ data: existing.id });
    await router.invalidate();
    await navigate({ to: '/dashboards' });
  };

  return (
    <>
      <div className="head">
        <Link to="/dashboards" className="crumb">
          Dashboards
        </Link>
        <span className="slash">/</span>
        <h1>{existing ? `Edit ${existing.title}` : 'New dashboard'}</h1>
        <span className="sp" />
        {existing && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={remove}>
            <Trash2 />
            Delete
          </Button>
        )}
        <Button size="sm" variant="primary" disabled={busy} onClick={save}>
          {existing ? 'Save' : 'Create dashboard'}
        </Button>
      </div>
      <div className="dedit">
        <div className="card dedit-form">
          <label className="pop-field">
            <span>Name</span>
            <input
              className="field"
              value={title}
              placeholder="Weekly growth"
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <div className="pop-field">
            <span>Site</span>
            <SitePicker
              single
              sites={data.sites.map((s) => s.domain)}
              value={site ? [site] : []}
              onChange={(v) =>
                navigate({ to: '.', search: { ...search, site: v[0] } as Search, replace: true })
              }
            />
          </div>
          <div className="dedit-list">
            {widgets.map((w, i) => (
              <WidgetRow
                // biome-ignore lint/suspicious/noArrayIndexKey: rows reorder by index and hold no state
                key={i}
                w={w}
                onChange={(n) => set(i, n)}
                onUp={i > 0 ? () => move(i, -1) : undefined}
                onDown={i < widgets.length - 1 ? () => move(i, 1) : undefined}
                onRemove={() => setWidgets((ws) => ws.filter((_, j) => j !== i))}
              />
            ))}
          </div>
          <div className="dedit-add">
            {(Object.keys(ADD) as Kind[]).map((k) => (
              <Button key={k} size="sm" onClick={() => setWidgets((ws) => [...ws, ADD[k]])}>
                <Plus />
                {KIND_LABEL[k]}
              </Button>
            ))}
          </div>
          {error && <div className="small text-[var(--danger)]">{error}</div>}
        </div>
        <div className="dash dedit-preview">
          {draft.widgets.map((w) => (
            <WidgetView key={w.title} w={w} data={{ ...data, dash: draft }} />
          ))}
        </div>
      </div>
    </>
  );
}

function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <select
      className="field"
      aria-label={label}
      value={String(value)}
      onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)?.[0] as T)}
    >
      {options.map(([v, l]) => (
        <option key={v} value={String(v)}>
          {l}
        </option>
      ))}
    </select>
  );
}

const LIMITS = [3, 5, 10, 20].map((n) => [n, `${n} rows`] as const);
const metricOptions = METRICS.map((m) => [m, MEASURE_LABEL[m]] as const);

function WidgetRow({
  w,
  onChange,
  onUp,
  onDown,
  onRemove,
}: {
  w: Widget;
  onChange: (w: Widget) => void;
  onUp?: (() => void) | undefined;
  onDown?: (() => void) | undefined;
  onRemove: () => void;
}) {
  return (
    <div className="dedit-row">
      <div className="hstack">
        <span className="chip">{KIND_LABEL[w.type]}</span>
        <input
          className="field grow"
          aria-label="Widget title"
          value={w.title}
          onChange={(e) => onChange({ ...w, title: e.target.value })}
        />
        <Button size="sm" variant="ghost" aria-label="Move up" disabled={!onUp} onClick={onUp}>
          <ArrowUp />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label="Move down"
          disabled={!onDown}
          onClick={onDown}
        >
          <ArrowDown />
        </Button>
        <Button size="sm" variant="ghost" aria-label="Remove" onClick={onRemove}>
          <X />
        </Button>
      </div>
      <div className="dedit-opts">
        <Select
          label="Width"
          value={w.span}
          options={SPANS}
          onChange={(span) => onChange({ ...w, span })}
        />
        {w.type === 'metric' && (
          <Select
            label="Number"
            value={w.measure}
            options={[...metricOptions, ['tasks', MEASURE_LABEL.tasks]]}
            onChange={(measure) => onChange({ ...w, measure })}
          />
        )}
        {w.type === 'trend' && (
          <>
            <Select
              label="Metric"
              value={w.metrics[0] ?? 'clicks'}
              options={metricOptions}
              onChange={(m) =>
                onChange({ ...w, metrics: [m, ...w.metrics.slice(1).filter((x) => x !== m)] })
              }
            />
            <Select
              label="Second metric"
              value={w.metrics[1] ?? ''}
              options={[
                ['', 'No second line'],
                ...metricOptions.filter(([m]) => m !== w.metrics[0]),
              ]}
              onChange={(m) =>
                onChange({
                  ...w,
                  metrics: m ? [w.metrics[0] ?? 'clicks', m] : w.metrics.slice(0, 1),
                })
              }
            />
            <Select
              label="Period"
              value={w.days}
              options={[
                [28, '28 days'],
                [90, '90 days'],
              ]}
              onChange={(days) => onChange({ ...w, days })}
            />
          </>
        )}
        {w.type === 'table' && (
          <>
            <Select
              label="Rows"
              value={w.object}
              options={[
                ['queries', 'Queries'],
                ['pages', 'Pages'],
              ]}
              onChange={(object) => onChange({ ...w, object })}
            />
            <Select
              label="View"
              value={w.view}
              options={Object.entries(VIEWS) as [typeof w.view, string][]}
              onChange={(view) => onChange({ ...w, view })}
            />
          </>
        )}
        {'limit' in w && (
          <Select
            label="Limit"
            value={w.limit}
            options={LIMITS}
            onChange={(limit) => onChange({ ...w, limit })}
          />
        )}
      </div>
    </div>
  );
}
