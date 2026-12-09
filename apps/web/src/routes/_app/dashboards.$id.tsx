import { type Dashboard, type Period, Range } from '@seoagentmcp/contracts';
import { day, range } from '@seoagentmcp/ui/format';
import { createFileRoute, Link } from '@tanstack/react-router';
import { CalendarDays, Check, CodeXml, Copy, Pencil, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { ShareButton } from '~/components/share-dialog';
import { Empty } from '~/components/states';
import { Av, actorName, Button, Code, Fav, Popover, Tabs } from '~/components/ui/primitives';
import { type Data, dashboardData, WidgetView } from '~/components/widgets';
import { dashboardApi } from '~/lib/dashboards';
import { type ListSearch, listSearch, source } from '~/lib/data';
import { useCopy } from '~/lib/use-copy';

const DEFAULT_DAYS = 28;
const PRESETS = [
  { value: '7', label: '7 days' },
  { value: '28', label: '28 days' },
  { value: '90', label: '3 months' },
  { value: '180', label: '6 months' },
  { value: '365', label: '12 months' },
];

type DashSearch = ListSearch & { days?: number; from?: string; to?: string };

function dashSearch(s: Record<string, unknown>): DashSearch {
  const custom = Range.safeParse({ from: s.from, to: s.to });
  const preset = Range.safeParse({ days: Number(s.days) });
  const picked = custom.success ? custom.data : preset.success ? preset.data : null;
  const isDefault = picked && 'days' in picked && picked.days === DEFAULT_DAYS;
  return { ...listSearch(s), ...(picked && !isDefault ? picked : {}) };
}

const rangeOf = ({
  days,
  from,
  to,
}: {
  days?: number | undefined;
  from?: string | undefined;
  to?: string | undefined;
}): Range => (from && to ? { from, to } : { days: days ?? DEFAULT_DAYS });

export const Route = createFileRoute('/_app/dashboards/$id')({
  validateSearch: dashSearch,
  loaderDeps: ({ search: { ds, days, from, to } }) => ({ ds, days, from, to }),
  loader: async ({ params, deps }) => {
    const ds = source(deps);
    const dash = await ds.getDashboard(params.id);
    return dash ? dashboardData(ds, dash, rangeOf(deps)) : null;
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.dash.title ?? 'Dashboard'} · seoagentmcp` }],
  }),
  component: DashboardPage,
});

function DashboardPage() {
  const data = Route.useLoaderData();
  if (!data)
    return (
      <>
        <div className="head">
          <Link to="/dashboards" className="crumb">
            Dashboards
          </Link>
          <span className="slash">/</span>
          <h1>Not found</h1>
        </div>
        <div className="page">
          <Empty>
            This dashboard does not exist or was deleted. Pick one from{' '}
            <Link to="/dashboards" className="underline">
              Dashboards
            </Link>
            .
          </Empty>
        </div>
      </>
    );
  return <Loaded {...data} />;
}

function Loaded(data: Data) {
  const { dash } = data;
  const [api, setApi] = useState(false);
  return (
    <>
      <div className="head">
        <Link to="/dashboards" className="crumb">
          Dashboards
        </Link>
        <span className="slash">/</span>
        <h1>{dash.title}</h1>
        <span className="sp" />
        <Button
          variant="ghost"
          size="sm"
          className="hide-sm"
          onClick={() => setApi(!api)}
          aria-expanded={api}
        >
          <CodeXml />
          API
        </Button>
        <ShareButton dash={dash} />
        <Link to="/dashboards/edit" search={{ id: dash.id }} className="btn sm">
          <Pencil />
          Edit
        </Link>
        <Popover
          label={
            <>
              <Sparkles />
              Ask agent to change
            </>
          }
        >
          <AskChange dash={dash} />
        </Popover>
      </div>
      {api && (
        <div className="apibox">
          <button type="button" className="x" onClick={() => setApi(false)} aria-label="Close">
            <X />
          </button>
          <Code>{dashboardApi(dash)}</Code>
        </div>
      )}
      <div className="dmeta">
        <span className="made">
          <Av who={dash.created_by} />
          Built by {actorName(dash.created_by)} · {day(dash.updated_at)}
        </span>
        <span className="made">
          {dash.site ? (
            <>
              <Fav domain={dash.site} size={16} />
              {dash.site}
            </>
          ) : (
            'All sites'
          )}
        </span>
        {dash.prompt ? (
          <span className="prompt">
            Prompt: <q>{dash.prompt}</q>
          </span>
        ) : dash.created_by === 'system' ? (
          <span className="prompt">Kept up to date by monitoring as verdicts come in.</span>
        ) : null}
      </div>
      <PeriodPicker period={data.period} compare={data.summaries[0]?.compare ?? null} />
      <div className="dash">
        {dash.widgets.map((w) => (
          <WidgetView key={w.title} w={w} data={data} />
        ))}
      </div>
    </>
  );
}

function PeriodPicker({ period, compare }: { period: Period | null; compare: Period | null }) {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const custom = search.from && search.to ? { from: search.from, to: search.to } : null;
  const go = (r: { days?: number } | Period) =>
    navigate({ search: (prev) => ({ ...listSearch(prev), ...r }), replace: true });
  return (
    <div className="dmeta">
      <Tabs
        value={custom ? 'custom' : String(search.days ?? DEFAULT_DAYS)}
        items={[...PRESETS, ...(custom ? [{ value: 'custom', label: range(custom) }] : [])]}
        onChange={(v) =>
          v !== 'custom' && go(Number(v) === DEFAULT_DAYS ? {} : { days: Number(v) })
        }
      />
      <Popover
        align="start"
        label={
          <>
            <CalendarDays />
            Custom dates
          </>
        }
      >
        {(close) => (
          <CustomRange
            period={period}
            onApply={(p) => {
              go(p);
              close();
            }}
          />
        )}
      </Popover>
      {period && (
        <span className="made">
          {range(period)}
          {compare ? ` · compared with ${range(compare)}` : ''}
        </span>
      )}
    </div>
  );
}

function CustomRange({ period, onApply }: { period: Period | null; onApply: (p: Period) => void }) {
  const [from, setFrom] = useState(period?.from ?? '');
  const [to, setTo] = useState(period?.to ?? '');
  const valid = Range.safeParse({ from, to }).success;
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onApply({ from, to });
      }}
    >
      <label className="grid gap-1">
        From
        <input
          className="field"
          type="date"
          value={from}
          max={to || undefined}
          onChange={(e) => setFrom(e.target.value)}
        />
      </label>
      <label className="grid gap-1">
        To
        <input
          className="field"
          type="date"
          value={to}
          min={from || undefined}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
      <Button size="sm" variant="primary" type="submit" disabled={!valid}>
        Apply
      </Button>
    </form>
  );
}

function AskChange({ dash }: { dash: Dashboard }) {
  const [text, setText] = useState(
    `Change my dashboard "${dash.title}" (id ${dash.id}): add a widget with `,
  );
  const [copied, copy] = useCopy(text);
  return (
    <div className="ask-change">
      <textarea value={text} onChange={(e) => setText(e.target.value)} aria-label="Request" />
      <span className="muted">
        Paste it into Claude Code, Cursor or Codex. The agent reads the dashboard and saves the new
        version.
      </span>
      <Button size="sm" variant="primary" onClick={copy}>
        {copied ? <Check /> : <Copy />}
        {copied ? 'Copied' : 'Copy request'}
      </Button>
    </div>
  );
}
