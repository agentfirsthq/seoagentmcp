import { type Tuning, WEEKDAYS } from '@seoagentmcp/contracts';
import { createFileRoute } from '@tanstack/react-router';
import { Channels } from '~/components/channels';
import { useSave } from '~/components/tuning-fields';
import { getNotifications } from '~/lib/notifications';
import { getTuning } from '~/lib/tuning';

export const Route = createFileRoute('/_app/settings/notifications')({
  loader: async () => {
    const [n, tuning] = await Promise.all([getNotifications(), getTuning()]);
    return { n, tuning: tuning?.tuning ?? null };
  },
  head: () => ({ meta: [{ title: 'Notifications · Settings · seoagentmcp' }] }),
  component: Notifications,
});

const WHEN = [
  {
    title: 'Real drops',
    sub: 'Clicks fall beyond the normal weekly swing; sensitivity in Tuning',
    to: 'Telegram',
  },
  { title: 'Index problems', sub: 'A page that had clicks left the index', to: 'Telegram' },
  { title: 'Broken sources', sub: 'A key expired or access was revoked', to: 'Telegram' },
  {
    title: 'Changes that hurt',
    sub: 'A verdict says a shipped change lost clicks',
    to: 'Telegram',
  },
];

function Notifications() {
  const { n, tuning } = Route.useLoaderData();
  return (
    <>
      <div className="sblock">
        <h2>Where</h2>
        <div className="muted">
          {n
            ? 'Alerts arrive as they happen, the digest once a week.'
            : 'Needs DATA_SOURCE=db: the fixtures have no owner to notify.'}
        </div>
        <Channels
          n={n}
          when={
            tuning
              ? `${DAY_NAMES[tuning.digest.day]}s ${String(tuning.digest.hour).padStart(2, '0')}:00`
              : undefined
          }
        />
      </div>
      <div className="sblock">
        <h2>When</h2>
        <div className="muted">Only what needs you. Each event is sent once a week at most.</div>
        <div className="card">
          {WHEN.map((w) => (
            <div className="row" key={w.title}>
              <div className="grow">
                <b>{w.title}</b>
                <div className="sub">{w.sub}</div>
              </div>
              <span className="muted small">{w.to}</span>
            </div>
          ))}
          <div className="row">
            <div className="grow">
              <b>Weekly digest</b>
              <div className="sub">Totals, why they moved, what waits for you</div>
            </div>
            {tuning ? <DigestTime tuning={tuning} /> : <span className="muted small">Email</span>}
          </div>
        </div>
      </div>
    </>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);

const DAY_NAMES: Record<(typeof WEEKDAYS)[number], string> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
  Sun: 'Sunday',
};

function DigestTime({ tuning }: { tuning: Tuning }) {
  const { busy, error, save } = useSave();
  const set = (digest: Partial<Tuning['digest']>) =>
    void save({ ...tuning, digest: { ...tuning.digest, ...digest } });
  return (
    <div className="flex items-center gap-2">
      {error && (
        <span role="alert" className="small text-[var(--danger)]">
          {error}
        </span>
      )}
      <select
        className="field"
        aria-label="Digest day"
        disabled={busy}
        value={tuning.digest.day}
        onChange={(e) => set({ day: e.target.value as Tuning['digest']['day'] })}
      >
        {WEEKDAYS.map((d) => (
          <option key={d} value={d}>
            {DAY_NAMES[d]}
          </option>
        ))}
      </select>
      <select
        className="field"
        aria-label="Digest hour"
        disabled={busy}
        value={tuning.digest.hour}
        onChange={(e) => set({ hour: Number(e.target.value) })}
      >
        {HOURS.map((h) => (
          <option key={h} value={h}>
            {String(h).padStart(2, '0')}:00
          </option>
        ))}
      </select>
    </div>
  );
}
