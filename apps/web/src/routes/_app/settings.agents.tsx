import type { AgentClient, ToolCall } from '@seoagentmcp/contracts';
import { num, usd, when } from '@seoagentmcp/ui/format';
import { createFileRoute, Link } from '@tanstack/react-router';
import { createColumnHelper } from '@tanstack/react-table';
import { useState } from 'react';
import { DataTable } from '~/components/data-table';
import { SiteCell } from '~/components/page';
import { Empty } from '~/components/states';
import { Av, Badge, Switch } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';

export const Route = createFileRoute('/_app/settings/agents')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const [agents, calls] = await Promise.all([ds.listAgents(), ds.listToolCalls()]);
    return { agents, calls };
  },
  head: () => ({ meta: [{ title: 'Agents · Settings · seoagentmcp' }] }),
  component: Agents,
});

const RIGHTS = [
  ['read', 'Read data'],
  ['tasks', 'Work tasks'],
  ['build', 'Build'],
] as const;

// ChatGPT shares the Codex avatar, as in the prototype.
const avatar = (a: AgentClient) => (a.kind === 'chatgpt' ? 'codex' : a.kind);

function Agents() {
  const { agents, calls } = Route.useLoaderData();
  // note: toggles are local edits on top of the loaded rights until the API persists them.
  const [edits, setEdits] = useState<Record<string, Partial<AgentClient['rights']>>>({});
  // Fresh loader data (e.g. another ?ds= scenario) replaces the edits instead of being masked by them.
  const [seen, setSeen] = useState(agents);
  if (seen !== agents) {
    setSeen(agents);
    setEdits({});
  }
  const names = Object.fromEntries(agents.map((a) => [a.id, a]));
  const rows = calls.map((c) => ({ ...c, agent: names[c.client_id] }));
  return (
    <>
      <div className="sblock">
        <h2>Connected agents</h2>
        <div className="muted">
          Each agent signs in with OAuth and acts as you, within the rights below.
        </div>
        {agents.length ? (
          <>
            <div className="card perm">
              <div className="h">Agent</div>
              {RIGHTS.map(([, label]) => (
                <div className="h mid" key={label}>
                  {label}
                </div>
              ))}
              {agents.map((a) => {
                const n = calls.filter((c) => c.client_id === a.id).length;
                const last = a.last_call_at ? `last ${when(a.last_call_at)}` : 'no calls yet';
                return (
                  <AgentRow key={a.id} a={a} n={n} last={last}>
                    {RIGHTS.map(([k, label]) => (
                      <div className="c" key={k}>
                        <Switch
                          aria-label={`${a.name}: ${label}`}
                          disabled={a.status === 'revoked'}
                          checked={edits[a.id]?.[k] ?? a.rights[k] ?? false}
                          onChange={(e) =>
                            setEdits({
                              ...edits,
                              [a.id]: { ...edits[a.id], [k]: e.target.checked },
                            })
                          }
                        />
                      </div>
                    ))}
                  </AgentRow>
                );
              })}
            </div>
            <div className="muted small">
              <b>Work tasks</b>: claim, comment, ship. <b>Build</b>: dashboards, views, custom
              objects. Spending is set in Budget.
            </div>
          </>
        ) : (
          <Empty
            action={
              <Link to="/onboarding/agent" className="btn sm">
                Connect an agent
              </Link>
            }
          >
            No agents connected yet. Connected agents and their rights will appear here.
          </Empty>
        )}
      </div>
      <div className="sblock">
        <h2>Activity</h2>
        <div className="muted">Every call an agent made, newest first.</div>
        <DataTable
          data={rows}
          columns={columns}
          sort={[{ id: 'at', desc: true }]}
          empty="No calls yet. Once an agent uses the MCP server, each call is listed here."
        />
      </div>
    </>
  );
}

function AgentRow({
  a,
  n,
  last,
  children,
}: {
  a: AgentClient;
  n: number;
  last: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <div className="hstack wrap">
        <Av who={avatar(a)} />
        <div>
          <b>{a.name}</b>
          {a.status === 'revoked' && (
            <>
              {' '}
              <Badge tone="bad">revoked</Badge>
            </>
          )}
          <div className="muted small">
            {n} recent calls · {last} · {a.sites.length ? a.sites.join(', ') : 'all sites'}
          </div>
        </div>
      </div>
      {children}
    </>
  );
}

type Row = ToolCall & { agent: AgentClient | undefined };
const col = createColumnHelper<Row>();
const columns = [
  col.accessor((r) => r.agent?.name ?? r.client_id, {
    id: 'agent',
    header: 'Agent',
    cell: (c) => (
      <span className="inline-flex items-center gap-2">
        <Av who={c.row.original.agent ? avatar(c.row.original.agent) : c.row.original.client_id} />
        {c.getValue()}
      </span>
    ),
  }),
  col.accessor('tool', {
    header: 'Tool',
    cell: (c) => (
      <>
        <span className="mono">{c.getValue()}</span>
        {c.row.original.code && (
          <details>
            <summary className="muted small">code</summary>
            <pre className="mono small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
              {c.row.original.code}
            </pre>
          </details>
        )}
      </>
    ),
  }),
  col.accessor('site', {
    header: 'Site',
    meta: { hideSm: true },
    cell: (c) =>
      c.getValue() ? (
        <SiteCell domain={c.getValue() as string} />
      ) : (
        <span className="muted">—</span>
      ),
  }),
  col.accessor('summary', { header: 'Summary', meta: { hideSm: true } }),
  col.accessor('tokens', {
    header: 'Tokens',
    meta: { num: true, hideSm: true },
    cell: (c) => num(c.getValue()),
  }),
  col.accessor('cost_usd', {
    header: 'Cost',
    meta: { num: true },
    cell: (c) => (c.getValue() ? usd(c.getValue()) : <span className="muted">—</span>),
  }),
  col.accessor('error', {
    header: 'Result',
    cell: (c) => {
      const e = c.getValue();
      if (!e) return <Badge>ok</Badge>;
      return e === 'held_for_approval' ? (
        <Badge tone="warn">needs approval</Badge>
      ) : (
        <Badge tone="bad">{e.replace(/_/g, ' ')}</Badge>
      );
    },
  }),
  col.accessor('at', {
    header: 'When',
    meta: { num: true },
    cell: (c) => <span className="muted">{when(c.getValue())}</span>,
  }),
];
