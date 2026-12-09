import { useRouter } from '@tanstack/react-router';
import { Mail, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Switch } from '~/components/ui/primitives';
import {
  checkTelegram,
  linkTelegram,
  type NotificationSettings,
  sendTestDigest,
  setEmail,
  unlinkTelegram,
} from '~/lib/notifications';

export function Channels({
  n,
  when = 'Mondays 07:00',
}: {
  n: NotificationSettings | null;
  when?: string | undefined;
}) {
  const router = useRouter();
  const [link, setLink] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [browserTz, setBrowserTz] = useState<string | null>(null);
  useEffect(() => setBrowserTz(Intl.DateTimeFormat().resolvedOptions().timeZone), []);

  const run = async (action: () => Promise<unknown>) => {
    setNote(null);
    try {
      const message = await action();
      if (typeof message === 'string') setNote(message);
      await router.invalidate();
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };
  const connect = () =>
    run(async () => {
      const { link } = await linkTelegram();
      setLink(link);
      window.open(link, '_blank', 'noopener');
    });
  const check = () =>
    run(async () => {
      const { connected } = await checkTelegram();
      if (connected) setLink(null);
      return connected ? undefined : 'Not yet: press Start in the bot chat, then check again.';
    });
  const test = () =>
    run(async () => {
      const d = await sendTestDigest();
      return `Sent “${d.subject}” to ${d.to}${n?.resend ? '' : ' (logged by the api worker: no RESEND_API_KEY)'}.`;
    });

  const tg = n?.telegram;
  const email = n?.email;
  return (
    <>
      <div className="card">
        <div className="row">
          <Send />
          <div className="grow">
            <b>Telegram</b>
            <div className="sub">
              {tg?.connected
                ? 'Alerts go to your chat with the bot'
                : tg?.bot
                  ? link
                    ? 'Press Start in the bot chat, then check'
                    : 'Not connected'
                  : 'Add a Telegram bot token in Settings → Connections to connect'}
            </div>
          </div>
          {tg?.connected ? (
            <>
              <Badge tone="ok">On</Badge>
              <Button size="sm" variant="ghost" onClick={() => run(() => unlinkTelegram())}>
                Disconnect
              </Button>
            </>
          ) : link ? (
            <Button size="sm" onClick={check}>
              Check
            </Button>
          ) : (
            <Button size="sm" disabled={!tg?.bot} onClick={connect}>
              Connect
            </Button>
          )}
        </div>
        <div className="row">
          <Mail />
          <div className="grow">
            <b>Email</b>
            <div className="sub">
              {email?.to ? `${email.to} · ${when} ${email.tz}` : `Weekly digest, ${when}`}
              {email && browserTz && email.tz !== browserTz && (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => run(() => setEmail({ data: { tz: browserTz } }))}
                  >
                    use {browserTz}
                  </button>
                </>
              )}
            </div>
          </div>
          <Button size="sm" variant="ghost" disabled={!email?.on || !email.to} onClick={test}>
            Send test
          </Button>
          <Switch
            aria-label="Weekly digest"
            checked={email?.on ?? false}
            disabled={!email}
            onChange={(e) => run(() => setEmail({ data: { on: e.target.checked } }))}
          />
          {email && !email.to && (
            <form
              className="grid w-full gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const to = String(new FormData(e.currentTarget).get('to')).trim();
                void run(() =>
                  setEmail({ data: { to, on: true, ...(browserTz && { tz: browserTz }) } }),
                );
              }}
            >
              <label htmlFor="digest-to" className="muted small">
                Where to send it
              </label>
              <div className="hstack">
                <input
                  id="digest-to"
                  name="to"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  className="field grow"
                />
                <Button size="sm" type="submit">
                  Save
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
      {note && (
        <div className="muted" role="status">
          {note}
        </div>
      )}
    </>
  );
}
