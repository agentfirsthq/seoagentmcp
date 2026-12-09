import { useState } from 'react';
import { ConnectHelp } from '~/components/connect-help';
import { Badge, Button } from '~/components/ui/primitives';
import { type Connections, type Setting, saveConnections } from '~/lib/connections';

type Field = { name: string; label: string; placeholder?: string; long?: boolean };
export type Group = { id: string; title: string; sub: string; fields: Field[] };

export const GROUPS: Group[] = [
  {
    id: 'google',
    title: 'Google sign-in',
    sub: 'Sign in with the Google account that owns your sites.',
    fields: [
      { name: 'GOOGLE_CLIENT_ID', label: 'Client ID', placeholder: '….apps.googleusercontent.com' },
      { name: 'GOOGLE_CLIENT_SECRET', label: 'Client secret' },
    ],
  },
  {
    id: 'service-account',
    title: 'Service account key',
    sub: 'A .json key from Google Cloud, added as a user to your sites.',
    fields: [
      {
        name: 'GSC_SERVICE_ACCOUNT',
        label: 'JSON key',
        placeholder: '{ "type": "service_account", … }',
        long: true,
      },
    ],
  },
  {
    id: 'umami',
    title: 'Umami',
    sub: 'Visits and conversions. Umami Cloud takes an API key, a self-hosted one a login.',
    fields: [
      { name: 'UMAMI_URL', label: 'URL', placeholder: 'https://analytics.example.com' },
      { name: 'UMAMI_API_KEY', label: 'API key' },
      { name: 'UMAMI_USERNAME', label: 'Username' },
      { name: 'UMAMI_PASSWORD', label: 'Password' },
    ],
  },
  {
    id: 'cloudflare',
    title: 'Cloudflare analytics',
    sub: 'Visits and AI crawler fetches. A token with Analytics: Read on your zones.',
    fields: [{ name: 'CF_ANALYTICS_TOKEN', label: 'API token' }],
  },
  {
    id: 'bing',
    title: 'Bing Webmaster',
    sub: 'Bing clicks, impressions and crawl errors next to Google. An API key from Bing Webmaster Tools → Settings → API access.',
    fields: [{ name: 'BING_WEBMASTER_API_KEY', label: 'API key' }],
  },
  {
    id: 'crux',
    title: 'Chrome UX Report',
    sub: 'Core Web Vitals from real Chrome visits, weekly, for each site and its top pages. A free Google Cloud API key.',
    fields: [{ name: 'CRUX_API_KEY', label: 'API key' }],
  },
  {
    id: 'market',
    title: 'Market data (treg.to)',
    sub: 'Keyword volumes and live SERPs, paid per call from your treg.to balance.',
    fields: [{ name: 'TREG_TOKEN', label: 'treg.to token' }],
  },
  {
    id: 'github',
    title: 'GitHub App',
    sub: 'A comment on each pull request that compares its preview with production, and a logged change after each merge. Register the app first: see the E19 spec for permissions and events.',
    fields: [
      { name: 'GITHUB_APP_ID', label: 'App ID' },
      {
        name: 'GITHUB_APP_PRIVATE_KEY',
        label: 'Private key (.pem)',
        placeholder: '-----BEGIN RSA PRIVATE KEY-----',
        long: true,
      },
      { name: 'GITHUB_WEBHOOK_SECRET', label: 'Webhook secret' },
    ],
  },
  {
    id: 'telegram',
    title: 'Telegram',
    sub: 'Alerts. A bot token from @BotFather.',
    fields: [{ name: 'TELEGRAM_BOT_TOKEN', label: 'Bot token' }],
  },
  {
    id: 'email',
    title: 'Email',
    sub: 'The weekly digest, sent through Resend from a verified domain.',
    fields: [
      { name: 'RESEND_API_KEY', label: 'Resend API key' },
      { name: 'EMAIL_FROM', label: 'From', placeholder: 'seoagentmcp <alerts@example.com>' },
      { name: 'APP_URL', label: 'App URL for links', placeholder: 'https://seo.example.com' },
    ],
  },
];

const hint = (s: Setting | undefined) =>
  s?.from === 'worker' ? 'Set on the Worker' : s?.set && s.secret ? 'Saved · type to replace' : '';

/** One provider's fields with a single Save; fields set as Worker variables stay read-only. */
export function SettingsGroup({
  group,
  connections,
  onSaved,
}: {
  group: Group;
  connections: Connections;
  onSaved: () => Promise<void>;
}) {
  const byName = new Map(connections.settings.map((s) => [s.name, s]));
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = Object.entries(draft).filter(([, v]) => v.trim());
  const fromApp = group.fields.filter((f) => byName.get(f.name)?.from === 'app');
  const connected = group.fields.some((f) => byName.get(f.name)?.set);

  const save = async (values: Record<string, string | null>) => {
    setBusy(true);
    setError(null);
    try {
      await saveConnections({ data: values });
      setDraft({});
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="card pad"
      onSubmit={(e) => {
        e.preventDefault();
        void save(Object.fromEntries(changed.map(([k, v]) => [k, v.trim()])));
      }}
    >
      <div className="hstack">
        <div className="grow">
          <b>{group.title}</b>
          <div className="muted small">{group.sub}</div>
        </div>
        {connected && <Badge tone="ok">Set</Badge>}
        <ConnectHelp group={group.id} redirect={connections.redirect_uri} />
      </div>
      {group.fields.map((f) => {
        const s = byName.get(f.name);
        const props = {
          id: `set-${f.name}`,
          className: 'field',
          disabled: s?.from === 'worker',
          value: draft[f.name] ?? (s?.secret ? '' : (s?.value ?? '')),
          placeholder: hint(s) || f.placeholder || f.label,
          onChange: (e: { target: { value: string } }) =>
            setDraft((d) => ({ ...d, [f.name]: e.target.value })),
        };
        return (
          <div key={f.name} className="grid gap-1">
            <label htmlFor={`set-${f.name}`} className="muted small">
              {f.label}
            </label>
            {f.long ? (
              <textarea {...props} rows={4} className="field h-auto py-2 font-mono text-xs" />
            ) : (
              <input {...props} type={s?.secret ? 'password' : 'text'} autoComplete="off" />
            )}
          </div>
        );
      })}
      {error && (
        <div className="small text-[var(--danger)]" role="alert">
          {error}
        </div>
      )}
      <div className="hstack">
        <Button size="sm" type="submit" disabled={busy || !changed.length}>
          Save
        </Button>
        {group.fields
          .filter((f) => f.long)
          .map((f) => (
            <label key={f.name} className="btn ghost sm cursor-pointer">
              Choose file
              <input
                type="file"
                accept=".json,.pem,application/json"
                className="hidden"
                onChange={async (e) => {
                  const text = await e.target.files?.[0]?.text();
                  if (text) setDraft((d) => ({ ...d, [f.name]: text }));
                }}
              />
            </label>
          ))}
        {fromApp.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void save(Object.fromEntries(fromApp.map((f) => [f.name, null])))}
          >
            Remove
          </Button>
        )}
      </div>
    </form>
  );
}
