import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { Badge, Button, Switch } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';
import { buildTemplate, getLoop, type LoopTemplate, removeRunner, saveRunner } from '~/lib/loop';
import { useCopy } from '~/lib/use-copy';

export const Route = createFileRoute('/_app/settings/loop')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => ({
    runners: await getLoop(),
    sites: (await source(deps).listSites()).map((s) => s.domain),
  }),
  head: () => ({ meta: [{ title: 'Agent loop · Settings · seoagentmcp' }] }),
  component: Loop,
});

function Loop() {
  const { runners, sites } = Route.useLoaderData();
  return (
    <>
      <div className="sblock">
        <h2>Launch template</h2>
        <div className="muted">
          A GitHub Actions workflow that runs your agent on a schedule and, when seoagentmcp wakes
          it, on an alert. The agent runs in your repository with your own keys.
        </div>
        <Template sites={sites} enabled={runners !== null} />
      </div>
      <div className="sblock">
        <h2>Alarm</h2>
        <div className="muted">
          A drop alert or a hurt verdict wakes the agent through a repository dispatch or a webhook,
          at most once an hour per site.
        </div>
        {runners === null ? (
          <div className="muted">Needs DATA_SOURCE=db.</div>
        ) : (
          <div className="card">
            {sites.map((domain) => (
              <RunnerRow
                key={domain}
                domain={domain}
                runner={runners.find((r) => r.domain === domain)}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function RunnerRow({
  domain,
  runner,
}: {
  domain: string;
  runner: NonNullable<ReturnType<typeof Route.useLoaderData>['runners']>[number] | undefined;
}) {
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    setNote(null);
    try {
      await action();
      await router.invalidate();
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <div className="row">
      <div className="grow">
        <b>{domain}</b>
        <div className="sub">
          {runner
            ? `${runner.url}${runner.lastDispatchAt ? ` · last wake-up ${runner.lastDispatchAt.slice(0, 16).replace('T', ' ')}` : ''}`
            : 'Not connected'}
        </div>
        {runner?.lastError && <div className="sub">Last attempt failed: {runner.lastError}</div>}
        {note && <div className="sub">{note}</div>}
        {!runner && (
          <form
            className="hstack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const token = String(f.get('token')).trim();
              void run(() =>
                saveRunner({
                  data: { domain, url: String(f.get('url')).trim(), token: token || null },
                }),
              );
            }}
          >
            <input
              name="url"
              required
              aria-label={`Repository or webhook URL for ${domain}`}
              placeholder="owner/repo or https://…"
              className="field grow"
            />
            <input
              name="token"
              type="password"
              autoComplete="off"
              aria-label="GitHub token with repository dispatch access"
              placeholder="Token"
              className="field"
            />
            <Button size="sm" type="submit">
              Save
            </Button>
          </form>
        )}
      </div>
      {runner && (
        <>
          <Badge tone={runner.lastError ? 'warn' : 'ok'}>
            {runner.lastError ? 'Failing' : 'On'}
          </Badge>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => run(() => removeRunner({ data: { domain } }))}
          >
            Remove
          </Button>
        </>
      )}
    </div>
  );
}

function Template({ sites, enabled }: { sites: string[]; enabled: boolean }) {
  const [out, setOut] = useState<LoopTemplate | null>(null);
  const [automerge, setAutomerge] = useState(false);
  const [agent, setAgent] = useState<'claude' | 'codex'>('claude');
  const [note, setNote] = useState<string | null>(null);
  const [copied, copy] = useCopy(out?.workflow ?? '');
  const [copiedRoutine, copyRoutine] = useCopy(out?.routine ?? '');
  return (
    <div className="card">
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setNote(null);
          try {
            setOut(
              await buildTemplate({
                data: {
                  site: String(f.get('site')),
                  agent,
                  automerge,
                  ci: String(f.get('ci')).trim() || 'CI',
                  author: String(f.get('author')).trim() || 'app/github-actions',
                },
              }),
            );
          } catch (err) {
            setNote(err instanceof Error ? err.message : String(err));
          }
        }}
      >
        <div className="grid w-full gap-1">
          <div className="hstack">
            <select name="site" aria-label="Site" className="field grow" disabled={!sites.length}>
              {sites.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
            <select
              aria-label="Agent"
              className="field"
              value={agent}
              onChange={(e) => setAgent(e.target.value as 'claude' | 'codex')}
            >
              <option value="claude">Claude Code</option>
              <option value="codex">Codex</option>
            </select>
          </div>
          <div className="hstack">
            <input
              name="ci"
              aria-label="CI workflow name"
              placeholder="CI workflow name (CI)"
              className="field grow"
            />
            <input
              name="author"
              aria-label="Agent pull request author"
              placeholder="PR author (app/github-actions)"
              className="field grow"
            />
          </div>
          <div className="hstack">
            <Switch
              aria-label="Merge safe pull requests"
              checked={automerge}
              onChange={(e) => setAutomerge(e.target.checked)}
            />
            <span className="grow">
              Merge safe pull requests: own branch, not risky, CI green on the same commit.
              Everything else waits for you.
            </span>
            <Button size="sm" type="submit" disabled={!enabled || !sites.length}>
              Generate
            </Button>
          </div>
        </div>
      </form>
      {note && <div className="row muted">{note}</div>}
      {out && (
        <div className="row">
          <div className="grid w-full gap-1">
            <div className="muted">
              Before you enable it, turn on branch protection for the default branch: require a pull
              request and a passing check. The agent may only push seoagentmcp/ branches, but only
              branch protection stops a push to main.
            </div>
            <div className="hstack">
              <b className="grow">.github/workflows/seoagentmcp-loop.yml</b>
              <Button size="sm" variant="ghost" onClick={copy}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <pre className="mono small overflow-x-auto">{out.workflow}</pre>
            <div className="hstack">
              <b className="grow">Routine prompt (Claude Code on the web)</b>
              <Button size="sm" variant="ghost" onClick={copyRoutine}>
                {copiedRoutine ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <pre className="mono small overflow-x-auto">{out.routine}</pre>
          </div>
        </div>
      )}
    </div>
  );
}
