import type { Change, Task, Verdict } from '@seoagentmcp/contracts';
import { day, pct, when } from '@seoagentmcp/ui/format';
import { createFileRoute } from '@tanstack/react-router';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { useEffect } from 'react';
import { Empty } from '~/components/states';
import { Av, actorName, Badge, Button, Fav, type Tone } from '~/components/ui/primitives';
import { VerdictBadge } from '~/components/ui/verdict-badge';
import { isMeasured, metricLabel, VerdictPlot } from '~/components/verdict-plot';
import { source } from '~/lib/data';
import { useCopy } from '~/lib/use-copy';

export const Route = createFileRoute('/_app/tasks/$id')({
  loaderDeps: ({ search }) => ({ site: search.site, ds: search.ds }),
  loader: async ({ params, deps }) => {
    const ds = source(deps);
    const [task, changes, verdicts] = await Promise.all([
      ds.getTask(params.id),
      ds.listChanges(),
      ds.listVerdicts(),
    ]);
    return { task, changes, verdicts };
  },
  head: ({ params }) => ({ meta: [{ title: `${params.id} · Tasks · seoagentmcp` }] }),
  component: TaskPanel,
});

const STATUS: Record<Task['status'], { text: string; tone: Tone }> = {
  new: { text: 'Needs you', tone: 'warn' },
  agent: { text: 'With agent', tone: undefined },
  measuring: { text: 'Measuring', tone: 'info' },
  done: { text: 'Done', tone: undefined },
  blocked: { text: 'Waits for you', tone: 'warn' },
  snoozed: { text: 'Snoozed', tone: undefined },
  dismissed: { text: 'Dismissed', tone: undefined },
};

/** The prompt an agent gets: the task itself plus the MCP calls that move it across the board. */
function buildPrompt(t: Task): string {
  const facts = t.facts.filter((f) => f.value).map((f) => `- ${f.label}: ${f.value}`);
  const head = [
    `Task ${t.id} on ${t.site}: ${t.title}`,
    `Why: ${t.why}`,
    ...(t.hypothesis ? [`Hypothesis: ${t.hypothesis}`] : []),
    ...facts,
  ].join('\n');
  const steps =
    t.status === 'new' || t.status === 'blocked'
      ? [
          `1. update_task("${t.id}", status: "agent")`,
          `2. get_task("${t.id}") for the evidence, then fix what we control.`,
          `3. ship_task("${t.id}", { commit, pages }) when it is deployed.`,
        ]
      : t.status === 'agent'
        ? [
            `1. get_task("${t.id}") and finish the work already started.`,
            `2. ship_task("${t.id}", { commit, pages }) when it is deployed.`,
          ]
        : t.outcome === 'hurt'
          ? [
              `1. get_task("${t.id}") and find the change that hurt.`,
              `2. Revert it, then ship_task("${t.id}", { commit, note: "revert" }) so the revert is measured.`,
            ]
          : [`1. get_task("${t.id}") and report what the measurement says.`];
  return `${head}\n\n${steps.join('\n')}`;
}

function TaskPanel() {
  const { task, changes, verdicts } = Route.useLoaderData();
  const navigate = Route.useNavigate();
  const close = () => navigate({ to: '/tasks', search: true });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  const change = task?.change_id ? changes.find((c) => c.id === task.change_id) : undefined;
  const verdict = task?.change_id
    ? verdicts.find((v) => v.change_id === task.change_id)
    : undefined;
  return (
    <aside className="panel on" aria-label={task ? `Task ${task.id}` : 'Task not found'}>
      <header>
        {task && (
          <>
            <Fav domain={task.site} />
            <span className="muted">
              {task.site} · {task.id}
            </span>
            <Badge tone={STATUS[task.status].tone}>{STATUS[task.status].text}</Badge>
          </>
        )}
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onClick={close} aria-label="Close">
          <X />
        </Button>
      </header>
      {task ? (
        <Body task={task} change={change} verdict={verdict} />
      ) : (
        <div className="body">
          <Empty>Task not found. It may have been removed, or the link is wrong.</Empty>
        </div>
      )}
    </aside>
  );
}

function Body({
  task: t,
  change,
  verdict,
}: {
  task: Task;
  change: Change | undefined;
  verdict: Verdict | undefined;
}) {
  const prompt = buildPrompt(t);
  const [copied, copy] = useCopy(prompt);
  return (
    <>
      <div className="body">
        <div>
          <h1 className="text-[17px]">{t.title}</h1>
          <div className="lead">{t.why}</div>
        </div>
        {(t.lever || t.hypothesis || t.reason || t.until || t.facts.length > 0) && (
          <dl className="kv">
            {[
              { label: 'Lever', value: t.lever },
              { label: 'Hypothesis', value: t.hypothesis },
              { label: t.status === 'blocked' ? 'Waits for' : 'Reason', value: t.reason },
              { label: 'Snoozed until', value: t.until },
            ]
              .filter((f) => f.value)
              .map((f) => (
                <div key={f.label} className="contents">
                  <dt>{f.label}</dt>
                  <dd className="break-words">{f.value}</dd>
                </div>
              ))}
            {t.facts.map((f) => (
              <div key={f.label} className="contents">
                <dt>{f.label}</dt>
                <dd className="break-words">{f.value || <span className="muted">—</span>}</dd>
              </div>
            ))}
          </dl>
        )}
        {change && <Result change={change} verdict={verdict} />}
        {t.evidence.length > 0 && (
          <div>
            <h2 className="mb-2">Evidence</h2>
            <div className="files">
              {t.evidence.map((ev) => (
                <div key={ev.id}>
                  <span className="mono muted flex-none">{ev.kind}</span>
                  <span className="min-w-0 flex-1">{ev.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="pprev">
          <h2 className="mb-2">Prompt</h2>
          <div className="code">{prompt}</div>
        </div>
        <div>
          <h2 className="mb-3">Timeline</h2>
          <div className="tl">
            {t.timeline.map((e, i) => (
              // Two events can share a timestamp and text, so the index keeps the key unique.
              // biome-ignore lint/suspicious/noArrayIndexKey: the timeline is append-only and never reordered
              <div className="e" key={`${e.at}${e.text}${i}`}>
                <Av who={e.who} />
                <div>
                  <div className="when">
                    {actorName(e.who)} · {when(e.at)}
                  </div>
                  {e.text}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <footer>
        <Button onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy prompt'}
        </Button>
        <a
          className="btn"
          href={`https://cursor.com/link/prompt?text=${encodeURIComponent(prompt)}`}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink />
          Open in Cursor
        </a>
      </footer>
    </>
  );
}

function Result({ change, verdict }: { change: Change; verdict: Verdict | undefined }) {
  return (
    <div>
      <h2 className="mb-1.5">
        {verdict
          ? `${metricLabel(verdict.metric)} · ${verdict.outcome === 'measuring' ? 'so far' : `${verdict.window_days} days after`}`
          : 'Change'}
      </h2>
      <div className="muted small mb-2.5">
        {change.commit && <span className="mono">{change.commit.slice(0, 7)} </span>}
        {change.title} · shipped {day(change.date)}
      </div>
      {verdict && (
        <div className="hstack wrap mb-2.5">
          <span className="big">
            {verdict.outcome === 'inconclusive' ? '—' : pct(verdict.pct, verdict.metric)}
          </span>
          <VerdictBadge outcome={verdict.outcome} verdict={verdict} withPct={false} />
          {verdict.outcome !== 'measuring' && verdict.outcome !== 'inconclusive' && (
            <span className="muted mono">z {Math.abs(verdict.z).toFixed(1)}</span>
          )}
        </div>
      )}
      {isMeasured(verdict) && <VerdictPlot verdict={verdict} date={change.date} />}
    </div>
  );
}
