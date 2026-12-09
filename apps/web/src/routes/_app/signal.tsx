import type { Alert, Task } from '@seoagentmcp/contracts';
import { VerdictChart } from '@seoagentmcp/ui/charts';
import { when } from '@seoagentmcp/ui/format';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Check, CircleCheck, Copy, TrendingDown, TriangleAlert } from 'lucide-react';
import { BrandIcon } from '~/components/brand';
import { Head } from '~/components/page';
import { Empty } from '~/components/states';
import { Av, Badge, Button, Card, Fav, type Tone } from '~/components/ui/primitives';
import { listSearch, source } from '~/lib/data';
import { useCopy } from '~/lib/use-copy';

// note: a frame only. The messages are rendered from real alerts and tasks, but nothing is sent;
// Telegram and email delivery, snooze and approve buttons arrive with E10.
export const Route = createFileRoute('/_app/signal')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source(deps);
    const [alerts, tasks] = await Promise.all([ds.listAlerts(deps.site), ds.listTasks(deps.site)]);
    const alert = alerts.find((a) => a.kind === 'drop') ?? alerts[0];
    if (!alert) return { alerts, tasks, alert: undefined, task: undefined, spark: undefined };
    const mine = tasks.filter((t) => t.site === alert.site);
    const task =
      mine.find((t) => t.kind === 'drop') ?? mine.find((t) => t.status === 'new') ?? mine[0];
    // Last 3 weeks of clicks: 14 days of baseline, 7 days under review.
    const series = await ds.getSeries(alert.site, 'clicks');
    const pts = series?.points.slice(-21) ?? [];
    const spark =
      pts.length === 21
        ? {
            pre: pts.slice(0, 14).map((p) => p.value),
            post: pts.slice(14).map((p) => p.value),
            date: pts[14]?.date ?? '',
          }
        : undefined;
    return { alerts, tasks, alert, task, spark };
  },
  head: () => ({ meta: [{ title: 'Signal · seoagentmcp' }] }),
  component: Signal,
});

const KIND: Record<Alert['kind'], string> = {
  drop: 'Drop',
  spike: 'Spike',
  source_broken: 'Source broken',
  index: 'Indexing',
  other: 'Update',
};

function Signal() {
  const { alerts, tasks, alert, task, spark } = Route.useLoaderData();
  return (
    <>
      <Head
        title="When something needs you"
        count="You open the web 1–2 times a month. Everything else comes to you."
      />
      {!alert ? (
        <div className="page">
          <Empty>
            No alerts yet. Real drops (z ≥ 2), approvals and broken sources will be sent to Telegram
            and your weekly digest.
          </Empty>
        </div>
      ) : (
        <div className="sig">
          <div>
            <h2>Telegram alert</h2>
            <div className="cap">Only real drops (z ≥ 2), approvals, broken sources.</div>
            <Telegram
              alerts={[...alerts.filter((a) => a !== alert).slice(0, 1), alert]}
              alert={alert}
              task={task}
            />
          </div>
          <div>
            <h2>Weekly digest</h2>
            <div className="cap">Monday 09:00 · email or Telegram · three items at most.</div>
            <Digest alerts={alerts} tasks={tasks} alert={alert} task={task} />
          </div>
          <div>
            <h2>Task at phone width</h2>
            <div className="cap">The link from Telegram opens the same task panel.</div>
            <TaskPhone alert={alert} task={task} spark={spark} />
          </div>
        </div>
      )}
    </>
  );
}

function Phone({ children }: { children: React.ReactNode }) {
  return (
    <div className="phone">
      <div className="scr">
        <div className="sb">
          <span>9:41</span>
          <span>●●● 5G</span>
        </div>
        {children}
      </div>
    </div>
  );
}

function Telegram({
  alerts,
  alert,
  task,
}: {
  alerts: Alert[];
  alert: Alert;
  task: Task | undefined;
}) {
  return (
    <Phone>
      <div className="tg">
        <div className="top">
          <BrandIcon width={30} height={30} className="rounded-full" />
          <div>
            <b>seoagentmcp</b>
            <div className="muted text-2xs">bot</div>
          </div>
        </div>
        {alerts.map((a) => (
          <div key={a.id} className="contents">
            <div className="msg">
              <b>
                {KIND[a.kind]} · {a.site}
              </b>
              <br />
              <span className="line-clamp-4">{a.detail}</span>
              <div className="t">{when(a.sent_at)}</div>
            </div>
            {a === alert && task && (
              <div className="kb">
                <span className="wide">Open {task.id}</span>
                <span>Hand to Claude Code</span>
                <span>Snooze 7 days</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </Phone>
  );
}

function Digest({
  alerts,
  tasks,
  alert,
  task,
}: {
  alerts: Alert[];
  tasks: Task[];
  alert: Alert;
  task: Task | undefined;
}) {
  const drops = alerts.filter((a) => a.kind === 'drop' || a.kind === 'source_broken').length;
  const helped = tasks.find((t) => t.outcome === 'helped');
  const waiting = tasks.filter((t) => t.status === 'new');
  const first = task ?? waiting[0];
  const prompt = `Work my seoagentmcp week: call list_tasks({ status: "new" }), take ${first?.id ?? 'the first task'} first, ship each fix with ship_task.`;
  const [copied, copy] = useCopy(prompt);
  return (
    <Card className="mail">
      <div className="mh">
        From seoagentmcp · weekly digest
        <b>
          {drops} {drops === 1 ? 'drop' : 'drops'}, {helped ? 1 : 0} {helped ? 'win' : 'wins'},{' '}
          {waiting.length} wait for you
        </b>
      </div>
      <div className="mb">
        <Item
          icon={<TrendingDown className="down" />}
          title={`${alert.site} · ${KIND[alert.kind].toLowerCase()}`}
          sub={alert.detail}
          badge={alert.z != null ? `z ${Math.abs(alert.z).toFixed(1)}` : 'alert'}
          tone="bad"
        />
        {helped && (
          <Item
            icon={<CircleCheck className="up" />}
            title={helped.title}
            sub={`${helped.site} · ${helped.id}`}
            badge="helped"
            tone="ok"
          />
        )}
        {waiting[0] && (
          <Item
            icon={<TriangleAlert className="text-warning" />}
            title={waiting[0].title}
            sub={`${waiting[0].site} · ${waiting[0].id}`}
            badge="waits"
            tone="warn"
          />
        )}
        <div className="border-t border-border pt-3.5">
          <div className="muted small mb-1.5">Paste into your agent to work all of it:</div>
          <div className="code whitespace-pre-wrap">{prompt}</div>
        </div>
        <div className="hstack wrap">
          <Link to="/tasks" search={true} className="btn primary sm">
            Open board
          </Link>
          <Button size="sm" onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? 'Copied' : 'Copy prompt'}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function Item({
  icon,
  title,
  sub,
  badge,
  tone,
}: {
  icon: React.ReactNode;
  title: string;
  sub: string;
  badge: string;
  tone: Tone;
}) {
  return (
    <div className="it">
      {icon}
      <div className="min-w-0">
        <b>{title}</b>
        <div className="sub">{sub}</div>
      </div>
      <Badge tone={tone}>{badge}</Badge>
    </div>
  );
}

function TaskPhone({
  alert,
  task,
  spark,
}: {
  alert: Alert;
  task: Task | undefined;
  spark: { pre: number[]; post: number[]; date: string } | undefined;
}) {
  return (
    <Phone>
      <div className="mp">
        <header>
          <Fav domain={alert.site} />
          <span className="muted">
            {alert.site}
            {task && ` · ${task.id}`}
          </span>
          <Badge tone="bad" className="ml-auto">
            New
          </Badge>
        </header>
        <div className="body">
          <div>
            <b className="text-xl">{task?.title ?? `${KIND[alert.kind]} on ${alert.site}`}</b>
            <div className="muted small mt-0.5">{task?.why ?? alert.detail}</div>
          </div>
          {spark && (
            <>
              <div className="legend m-0">
                <span>
                  <i className="c1" />
                  Last 7 days
                </span>
                <span>
                  <i className="hatch" />
                  Expected
                </span>
              </div>
              <VerdictChart
                pre={spark.pre}
                post={spark.post}
                date={spark.date}
                label="Last 7 days"
                span={7}
                alert
              />
            </>
          )}
          {task && task.facts.length > 0 && (
            <dl className="kv small grid-cols-[80px_minmax(0,1fr)]">
              {task.facts.slice(0, 2).map((f) => (
                <div key={f.label} className="contents">
                  <dt>{f.label}</dt>
                  <dd className="truncate">{f.value || '—'}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <footer>
          <button type="button" className="btn primary">
            <Av who="ag_claude_code" />
            Hand to Claude Code
          </button>
          <button type="button" className="btn">
            Snooze 7 days
          </button>
        </footer>
      </div>
    </Phone>
  );
}
