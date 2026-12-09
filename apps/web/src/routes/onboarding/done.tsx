import { plural } from '@seoagentmcp/ui/format';
import { createFileRoute, Link } from '@tanstack/react-router';
import {
  ArrowRight,
  Bell,
  Circle,
  CircleCheck,
  Globe,
  History,
  Plug,
  Sparkles,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { source } from '~/lib/data';
import { getNotifications } from '~/lib/notifications';
import { requireOwner } from '~/lib/session';
import { OnbBox } from './-shell';

export const Route = createFileRoute('/onboarding/done')({
  beforeLoad: requireOwner,
  loader: async () => {
    const ds = source();
    const [sites, calls, changes, n] = await Promise.all([
      ds.listSites(),
      ds.listToolCalls(),
      ds.listChanges(),
      getNotifications(),
    ]);
    return {
      sites,
      agent: calls.length > 0,
      imported: changes.some((c) => c.source === 'import'),
      n,
    };
  },
  head: () => ({ meta: [{ title: 'Setup · seoagentmcp' }] }),
  component: Done,
});

const EXTRA = {
  bing: 'Bing Webmaster',
  umami: 'Umami',
  cloudflare: 'Cloudflare',
  ga4: 'Analytics 4',
};

function Item({
  done,
  icon,
  title,
  sub,
  action,
}: {
  done: boolean;
  icon: ReactNode;
  title: string;
  sub: string;
  action?: ReactNode;
}) {
  return (
    <div>
      {done ? <CircleCheck className="text-success" /> : <Circle className="text-faint" />}
      <span className="muted">{icon}</span>
      <div className="grow">
        <b className="font-medium">{title}</b>
        <div className="sub">{sub}</div>
      </div>
      {!done && action}
    </div>
  );
}

function Done() {
  const { sites, agent, imported, n } = Route.useLoaderData();
  const kinds = new Set<string>(sites.flatMap((s) => s.sources.map((x) => x.kind)));
  const extra = Object.entries(EXTRA).filter(([k]) => kinds.has(k));
  const alerts = [
    n?.telegram.connected && 'Telegram',
    n?.email?.on && n.email.to && 'email digest',
  ].filter(Boolean);
  const ready = sites.length > 0;
  return (
    <OnbBox step={ready ? 5 : 3}>
      <div>
        <h1>{ready ? 'You’re set up' : 'Almost there'}</h1>
        <div className="lead">
          {ready
            ? 'Search Console history is loading, 16 months in about 10 minutes. The first tasks appear on your board as it lands.'
            : 'Add at least one site to start tracking.'}
        </div>
      </div>
      <div className="card scope">
        <Item
          done={agent}
          icon={<Sparkles />}
          title="Agent connected"
          sub={
            agent
              ? 'It reads your data and works the tasks'
              : 'Your agent does most of the work here'
          }
          action={
            <Link to="/onboarding/agent" className="btn sm">
              Connect
            </Link>
          }
        />
        <Item
          done={ready}
          icon={<Globe />}
          title={ready ? `${plural(sites.length, 'site')} with Search Console` : 'Sites'}
          sub={
            ready
              ? sites
                  .map((s) => s.domain)
                  .slice(0, 3)
                  .join(', ')
              : 'Pick them from Search Console'
          }
          action={
            <Link to="/onboarding/sites" className="btn sm primary">
              Add sites
            </Link>
          }
        />
        <Item
          done={alerts.length > 0}
          icon={<Bell />}
          title="Alerts"
          sub={
            alerts.length
              ? `On: ${alerts.join(' and ')}`
              : 'Drops and index problems, as they happen'
          }
          action={
            <Link to="/onboarding/alerts" className="btn sm">
              Set up
            </Link>
          }
        />
        <Item
          done={extra.length > 0}
          icon={<Plug />}
          title="More sources · optional"
          sub={
            extra.length
              ? extra.map(([, label]) => label).join(' · ')
              : 'Bing, Umami or Cloudflare add traffic beyond Google. Ask your agent or add a key'
          }
          action={
            <Link to="/settings/connections" className="btn sm ghost">
              Add
            </Link>
          }
        />
        <Item
          done={imported}
          icon={<History />}
          title="Site history · optional"
          sub={
            imported
              ? 'Past changes imported'
              : 'Your agent imports past changes from git, and old ones get a verdict right away'
          }
          action={
            ready && (
              <Link to="/onboarding/agent" search={{ connected: true }} className="btn sm ghost">
                Show prompt
              </Link>
            )
          }
        />
      </div>
      <div className="hstack wrap">
        <span className="muted small">Come back here any time from an empty board.</span>
        <span className="flex-1" />
        {ready && (
          <Link to="/tasks" className="btn primary">
            Open tasks
            <ArrowRight />
          </Link>
        )}
      </div>
    </OnbBox>
  );
}
