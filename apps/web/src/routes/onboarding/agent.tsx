import type { Change, Opportunity, Task, ToolCall } from '@seoagentmcp/contracts';
import { num, plural, when } from '@seoagentmcp/ui/format';
import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router';
import {
  ArrowRight,
  ArrowUpRight,
  CircleCheck,
  Copy,
  FileX,
  GitCommitHorizontal,
  Globe,
  KeyRound,
  Loader,
  Plug,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Empty } from '~/components/states';
import { Badge, Button, Fav, Tabs } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';
import { createKey, firstCall } from '~/lib/keys';
import { requireOwner } from '~/lib/session';
import { useCopy } from '~/lib/use-copy';
import { OnbBox } from './-shell';

export const Route = createFileRoute('/onboarding/agent')({
  beforeLoad: requireOwner,
  validateSearch: (s: Record<string, unknown>) => ({
    ...listSearch(s),
    ...(s.connected === 1 || s.connected === '1' || s.connected === true
      ? { connected: true as const }
      : {}),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const [sites, tasks, opps, changes, calls] = await Promise.all([
      ds.listSites(),
      ds.listTasks(),
      ds.listOpportunities(),
      ds.listChanges(),
      ds.listToolCalls(),
    ]);
    return {
      sites,
      lastCall: calls[0] ?? null,
      tasks: tasks.filter((t) => t.status === 'new'),
      opps,
      imported: changes.filter((c) => c.source === 'import'),
    };
  },
  head: () => ({ meta: [{ title: 'Connect your agent · seoagentmcp' }] }),
  component: Agent,
});

const CLIENTS = [
  { value: 'claude', label: 'Claude Code' },
  { value: 'cursor', label: 'Cursor' },
  { value: 'codex', label: 'Codex' },
  { value: 'chatgpt', label: 'ChatGPT' },
] as const;
type ClientId = (typeof CLIENTS)[number]['value'];

type Auth = 'oauth' | 'key';

const command = (client: ClientId, auth: Auth, url: string) => {
  const key = auth === 'key';
  switch (client) {
    case 'claude':
      return `claude mcp add --transport http seoagentmcp ${url}${key ? ' --header "Authorization: Bearer $SEOAGENTMCP_KEY"' : ''}`;
    case 'cursor':
      // biome-ignore lint/suspicious/noTemplateCurlyInString: Cursor's own ${env:NAME} syntax in mcp.json.
      return `{ "mcpServers": { "seoagentmcp": { "url": "${url}"${key ? ', "headers": { "Authorization": "Bearer ${env:SEOAGENTMCP_KEY}" }' : ''} } } }`;
    case 'codex':
      return key
        ? `codex mcp add seoagentmcp --url ${url} --bearer-token-env-var SEOAGENTMCP_KEY`
        : `codex mcp add seoagentmcp --url ${url}\ncodex mcp login seoagentmcp`;
    case 'chatgpt':
      return `Settings → Connectors → Add → ${url}`;
  }
};

const SIGN_IN_HINT: Record<ClientId, string> = {
  claude: 'Then run /mcp in Claude Code, pick seoagentmcp and approve access in the browser.',
  cursor: 'Cursor asks you to sign in when it first connects. Approve access in the browser.',
  codex: 'The second command opens the browser to approve access.',
  chatgpt: 'ChatGPT opens the sign-in page. Approve access there.',
};

const cursorLink = (url: string) =>
  `cursor://anysphere.cursor-deeplink/mcp/install?name=seoagentmcp&config=${encodeURIComponent(btoa(JSON.stringify({ url })))}`;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const POLL_MS = 2500;

function Agent() {
  const { sites, tasks, opps, imported, lastCall } = Route.useLoaderData();
  const { connected } = Route.useSearch();
  const navigate = useNavigate();
  const [client, setClient] = useState<ClientId>('claude');
  const [auth, setAuth] = useState<Auth>('oauth');
  const [url, setUrl] = useState('/mcp');
  const [key, setKey] = useState<{ id: string; key: string; client: ClientId } | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [secs, setSecs] = useState(0);
  const [localPhase, setPhase] = useState<'wait' | 'ok' | 'first'>('wait');
  const [call, setCall] = useState<ToolCall | null>(null);
  // `?connected=1` always wins, so following the link again (or leaving it) re-syncs the screen.
  const phase = connected ? 'first' : localPhase;
  const [firstAt, setFirstAt] = useState(0);

  useEffect(() => setUrl(`${window.location.origin}/mcp`), []);

  const mode: Auth = client === 'chatgpt' ? 'oauth' : auth;
  const issued = key?.client === client ? key : null;
  const needsKey = mode === 'key' && !issued;
  // note: an OAuth grant has no id before the first call, so any call after the tab opened counts.
  const watch = mode === 'oauth' ? null : issued?.id;
  useEffect(() => {
    if (phase !== 'wait' || watch === undefined) return;
    const since = new Date().toISOString();
    setSecs(0);
    const tick = setInterval(() => setSecs((s) => s + 1), 1000);
    const poll = setInterval(async () => {
      const found = await firstCall({ data: { client: watch, since } }).catch(() => null);
      if (found) {
        setCall(found);
        setPhase('ok');
      }
    }, POLL_MS);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [phase, watch]);

  useEffect(() => {
    if (phase !== 'ok') return;
    setFirstAt(secs);
    const next = setTimeout(() => setPhase('first'), 1500);
    return () => clearTimeout(next);
  }, [phase, secs]);

  const current = CLIENTS.find((c) => c.value === client) ?? CLIENTS[0];
  const cmd = command(client, mode, url);
  const [copied, copy] = useCopy(cmd);
  const issue = async () => {
    setKeyError(null);
    try {
      const k = await createKey({ data: { name: current.label, sites: null } });
      setKey({ ...k, client });
      setSecs(0);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : String(err));
    }
  };

  if (phase === 'first') {
    return (
      <First
        agent={current}
        call={call ?? lastCall}
        sites={sites}
        tasks={tasks}
        opps={opps}
        imported={imported}
        onNext={() => navigate({ to: '/onboarding/alerts' })}
      />
    );
  }

  return (
    <OnbBox step={2}>
      <div>
        <h1>Connect your agent</h1>
        <div className="lead">
          {mode === 'oauth'
            ? `${current.label} signs in as you with OAuth: add the server, then approve access in the browser. No key to copy.`
            : 'For agents that can’t sign in. The key reads data on every site; revoke it any time in Settings.'}
        </div>
      </div>
      <Tabs value={client} items={CLIENTS} onChange={setClient} />
      {client === 'cursor' && mode === 'oauth' && (
        <a className="btn primary justify-self-start" href={cursorLink(url)}>
          <Plug />
          Add to Cursor
        </a>
      )}
      {client === 'cursor' && mode === 'oauth' && (
        <div className="muted small">Or add it to ~/.cursor/mcp.json by hand:</div>
      )}
      {issued && mode === 'key' && (
        <div className="card pad">
          <b>Your key, shown once. Set it as SEOAGENTMCP_KEY in your shell.</b>
          <div className="code wrap select-all">{issued.key}</div>
        </div>
      )}
      <div className={needsKey ? 'codebox dim' : 'codebox'}>
        <div className="code wrap">{cmd}</div>
        {needsKey ? (
          <Button variant="primary" size="sm" onClick={issue}>
            <KeyRound />
            Create key
          </Button>
        ) : (
          <Button size="sm" onClick={copy}>
            <Copy />
            {copied ? 'Copied' : 'Copy'}
          </Button>
        )}
      </div>
      {mode === 'oauth' && <div className="muted small">{SIGN_IN_HINT[client]}</div>}
      {keyError && (
        <div className="muted" role="alert">
          Could not create a key: {keyError}
        </div>
      )}
      {!needsKey && <FirstPrompt />}
      {phase === 'wait' ? (
        <div className="card status" role="status">
          <span className="pulse" />
          <b>{needsKey ? 'Create a key to connect' : 'Waiting for your agent to connect…'}</b>
          {!needsKey && <span className="muted mono ml-auto">{clock(secs)}</span>}
        </div>
      ) : (
        <div className="card status" role="status">
          <CircleCheck className="text-success" />
          <b>{current.label} connected</b>
          <span className="muted">· in {clock(firstAt)}</span>
          <Button variant="primary" size="sm" className="ml-auto" onClick={() => setPhase('first')}>
            Next: sites
          </Button>
        </div>
      )}
      {phase === 'wait' && (
        <div className="hstack wrap">
          {client !== 'chatgpt' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAuth(mode === 'oauth' ? 'key' : 'oauth')}
            >
              {mode === 'oauth' ? 'Can’t sign in? Use an API key' : 'Use OAuth instead'}
            </Button>
          )}
          <span className="flex-1" />
          <Link to="/onboarding/sites" className="muted">
            No agent yet? Add sites yourself
          </Link>
        </div>
      )}
    </OnbBox>
  );
}

const FIRST_PROMPT =
  'Set up seoagentmcp for me: call setup_status, then walk me through the next steps and ask before you change anything.';

function FirstPrompt() {
  const [copied, copy] = useCopy(FIRST_PROMPT);
  return (
    <div className="vstack">
      <div className="muted">
        Send your agent this prompt. It connects your sources and asks before each step.
      </div>
      <div className="codebox">
        <div className="code wrap">{FIRST_PROMPT}</div>
        <Button size="sm" onClick={copy}>
          <Copy />
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
}

const KIND_ICON = {
  drop: TrendingDown,
  index: FileX,
  opportunity: ArrowUpRight,
  source: Plug,
  spend: Wallet,
  change: GitCommitHorizontal,
} as const;

const ORDER = ['drop', 'index', 'source', 'spend', 'change', 'opportunity'];

type Finding = {
  key: string;
  icon: ReactNode;
  title: string;
  domain: string;
  why: string;
  id?: string;
};

function findings(tasks: Task[], opps: Opportunity[]): Finding[] {
  if (tasks.length) {
    return [...tasks]
      .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
      .slice(0, 3)
      .map((t) => {
        const Icon = KIND_ICON[t.kind];
        return { key: t.id, icon: <Icon />, title: t.title, domain: t.site, why: t.why, id: t.id };
      });
  }
  return [...opps]
    .sort((a, b) => b.potential_clicks - a.potential_clicks)
    .slice(0, 3)
    .map((o) => ({
      key: `${o.site}:${o.query}`,
      icon: <ArrowUpRight />,
      title: `“${o.query}” at position ${Math.round(o.position)}`,
      domain: o.site,
      why: `${num(o.impressions)} impressions. About +${num(o.potential_clicks)} clicks a month at position 3.`,
    }));
}

function First({
  agent,
  call,
  sites,
  tasks,
  opps,
  imported,
  onNext,
}: {
  agent: { value: ClientId; label: string };
  call: ToolCall | null;
  sites: { domain: string; is_default: boolean; sources: { kind: string }[] }[];
  tasks: Task[];
  opps: Opportunity[];
  imported: Change[];
  onNext: () => void;
}) {
  const router = useRouter();
  const empty = sites.length === 0;
  // The agent adds sites over MCP, so the screen refetches until the first one lands.
  useEffect(() => {
    if (!empty) return;
    const poll = setInterval(() => router.invalidate(), POLL_MS);
    return () => clearInterval(poll);
  }, [empty, router]);
  const list = findings(tasks, opps);
  const names = sites.slice(0, 3).map((s) => s.domain);
  const kinds = [...new Set(sites.flatMap((s) => s.sources.map((x) => x.kind)))];
  const label: Record<string, string> = {
    gsc: 'Search Console',
    ga4: 'Analytics 4',
    bing: 'Bing Webmaster',
    umami: 'Umami',
    cloudflare: 'Cloudflare',
    crux: 'CrUX',
  };
  return (
    <OnbBox step={3}>
      <div>
        <h1 className="hstack">
          <span className={`av ${agent.value === 'chatgpt' ? 'codex' : agent.value}`}>
            {agent.label[0]}
          </span>
          {agent.label} is connected
        </h1>
        <div className="lead">
          {empty
            ? 'Next, your sites. Send it the setup prompt, or add them yourself.'
            : `Your sites are in.${tasks.length > 0 ? ` It already put ${tasks.length} cards on your board.` : ''}`}
        </div>
      </div>
      {call && !empty && (
        <div className="card pad">
          <div className="hstack wrap">
            <span className="mono">{call.tool}</span>
            {call.site && <span className="muted">{call.site}</span>}
            <span className="flex-1" />
            <span className="muted small">{when(call.at)}</span>
          </div>
          <div className={call.error ? 'text-danger' : undefined}>
            {call.error ? `Error: ${call.error}` : call.summary}
          </div>
        </div>
      )}
      {empty ? (
        <>
          <FirstPrompt />
          <div className="card status" role="status">
            <span className="pulse" />
            <b>Waiting for {agent.label} to add your sites…</b>
          </div>
          <div className="muted">
            It connects Search Console, lists your properties and asks which to add. This screen
            moves on by itself.
          </div>
        </>
      ) : (
        <>
          <div className="card scope">
            <div>
              <Globe className="muted" />
              <div className="grow">
                <b>{plural(sites.length, 'site')}</b>
                <div className="sub">
                  {names.join(', ')}
                  {sites.length > 3 && ` and ${sites.length - 3} more`}
                </div>
              </div>
              <Badge tone="ok">ready</Badge>
            </div>
            <div>
              <Plug className="muted" />
              <div className="grow">
                <b>{plural(kinds.length, 'source')}</b>
                <div className="sub">{kinds.map((k) => label[k] ?? k).join(' · ')}</div>
              </div>
              <Link to="/settings" className="btn sm ghost">
                Add more
              </Link>
            </div>
          </div>
          <div className="card">
            {/* note: static indicator copied from the prototype; real backfill progress arrives with sync status. */}
            <div className="load">
              <Loader />
              Loading history: 16 months of Search Console
              <div className="meter">
                <i className="w-[34%]" />
              </div>
              <span className="mono">~10 min</span>
            </div>
            {list.length ? (
              list.map((f) => (
                <div className="find" key={f.key}>
                  <span className="mt-0.5">{f.icon}</span>
                  <div className="min-w-0 flex-1">
                    <b className="font-medium">{f.title}</b>
                    <div className="muted small mt-0.5 flex items-center gap-1.5">
                      <Fav domain={f.domain} size={16} />
                      {f.domain} · {f.why}
                    </div>
                  </div>
                  {f.id && <Badge>{f.id}</Badge>}
                </div>
              ))
            ) : (
              <div className="p-3">
                <Empty>Nothing found yet. Findings appear as history loads.</Empty>
              </div>
            )}
          </div>
          <ImportHistory
            domain={(sites.find((s) => s.is_default) ?? sites[0])?.domain ?? 'your site'}
            imported={imported}
          />
        </>
      )}
      <div className="hstack wrap">
        {empty ? (
          <Link to="/onboarding/sites" className="btn">
            Add sites myself
          </Link>
        ) : (
          <span className="muted">More tasks appear as history loads.</span>
        )}
        <span className="flex-1" />
        {!empty && (
          <Button variant="primary" onClick={onNext}>
            Next: alerts
            <ArrowRight />
          </Button>
        )}
      </div>
    </OnbBox>
  );
}

const SCHEMA_URL = 'https://seoagentmcp.com/import/schema.json';

function ImportHistory({ domain, imported }: { domain: string; imported: Change[] }) {
  const prompt = `Collect what you know about ${domain} for seoagentmcp: site context, past SEO changes from git history, open SEO tasks and target keywords. Build the bundle by the schema at ${SCHEMA_URL}, call import_site_data with dry_run first, show me the plan, then import.`;
  const [copied, copy] = useCopy(prompt);
  const judged = imported.filter((c) => c.verdict !== null).length;
  return (
    <div className="card pad">
      <div>
        <b>Have site history? Your agent loads it in a minute</b>
        <div className="muted mt-0.5">
          Past changes from git, open SEO tasks, target keywords and what the site sells. Changes
          older than 14 days get a verdict from Search Console history right away.
        </div>
      </div>
      <div className="codebox">
        <div className="code wrap">{prompt}</div>
        <Button size="sm" onClick={copy}>
          <Copy />
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <div className="muted hstack wrap">
        <GitCommitHorizontal />
        {imported.length
          ? `Last import: ${plural(imported.length, 'change')}, ${judged} with a verdict`
          : 'Nothing imported yet. Optional, skip it any time.'}
        <span className="flex-1" />
        <a href={SCHEMA_URL} target="_blank" rel="noreferrer" className="muted">
          Bundle format
        </a>
      </div>
    </div>
  );
}
