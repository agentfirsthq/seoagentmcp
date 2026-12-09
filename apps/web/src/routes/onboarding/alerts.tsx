import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { Channels } from '~/components/channels';
import { getNotifications } from '~/lib/notifications';
import { requireOwner } from '~/lib/session';
import { OnbBox } from './-shell';

export const Route = createFileRoute('/onboarding/alerts')({
  beforeLoad: requireOwner,
  loader: () => getNotifications(),
  head: () => ({ meta: [{ title: 'Alerts · seoagentmcp' }] }),
  component: Alerts,
});

function Alerts() {
  const n = Route.useLoaderData();
  const on = Boolean(n?.telegram.connected || (n?.email?.on && n.email.to));
  return (
    <OnbBox step={4}>
      <div>
        <h1>Where should we tell you?</h1>
        <div className="lead">
          You hear about real drops, pages that left the index and broken sources as they happen,
          and get a weekly digest. Nothing else.
        </div>
      </div>
      <Channels n={n} />
      <div className="muted small">
        Telegram needs a bot token. No bot yet? Skip it, the email digest is enough to start, and
        add Telegram later in Settings → Notifications.
      </div>
      <div className="hstack wrap">
        <Link to="/onboarding/done" className="muted">
          Skip for now
        </Link>
        <span className="flex-1" />
        <Link to="/onboarding/done" className={on ? 'btn primary' : 'btn'}>
          Continue
          <ArrowRight />
        </Link>
      </div>
    </OnbBox>
  );
}
