import { Check, ChevronRight, Copy } from 'lucide-react';
import { useState } from 'react';
import { ConnectHelp } from '~/components/connect-help';
import { Badge, Button } from '~/components/ui/primitives';
import { type Connections, type Setting, saveConnections } from '~/lib/connections';
import { useCopy } from '~/lib/use-copy';

type Field = { name: string; label: string; placeholder?: string; long?: boolean };
export type Group = {
  id: string;
  title: string;
  sub: string;
  get?: string;
  link?: { label: string; path: string };
  fields: Field[];
};

export const GROUPS: Group[] = [
  {
    id: 'google',
    title: 'Google sign-in',
    sub: 'Search Console through the Google account that owns your sites.',
    get: 'An OAuth client from Google Cloud with this redirect URI.',
    link: { label: 'Redirect URI', path: '/api/auth/callback/google' },
    fields: [
      { name: 'GOOGLE_CLIENT_ID', label: 'Client ID', placeholder: '….apps.googleusercontent.com' },
      { name: 'GOOGLE_CLIENT_SECRET', label: 'Client secret' },
    ],
  },
  {
    id: 'service-account',
    title: 'Service account key',
    sub: 'Search Console without a Google login.',
    get: 'A .json service account key, added as a Restricted user to each site in Search Console.',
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
    sub: 'Visits and conversions.',
    get: 'Umami Cloud takes an API key, a self-hosted Umami a username and password.',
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
    sub: 'Visits and AI crawler fetches.',
    get: 'A Cloudflare API token with Analytics: Read on your zones.',
    fields: [{ name: 'CF_ANALYTICS_TOKEN', label: 'API token' }],
  },
  {
    id: 'bing',
    title: 'Bing Webmaster',
    sub: 'Bing clicks, impressions and crawl errors.',
    get: 'Bing Webmaster Tools → Settings → API access.',
    fields: [{ name: 'BING_WEBMASTER_API_KEY', label: 'API key' }],
  },
  {
    id: 'crux',
    title: 'Chrome UX Report',
    sub: 'Core Web Vitals from real Chrome visits.',
    get: 'A free API key from Google Cloud with the Chrome UX Report API enabled.',
    fields: [{ name: 'CRUX_API_KEY', label: 'API key' }],
  },
  {
    id: 'market',
    title: 'Market data (treg.to)',
    sub: 'Keyword volumes and live search results.',
    get: 'A treg.to token. Each call is paid from your treg.to balance.',
    fields: [{ name: 'TREG_TOKEN', label: 'treg.to token' }],
  },
  {
    id: 'github',
    title: 'GitHub App',
    sub: 'A preview-vs-production comment on each pull request and a logged change after each merge.',
    get: 'Register a GitHub App with permissions Pull requests, Contents and Metadata: Read, Issues: Write, and events pull_request and push.',
    link: { label: 'Webhook URL', path: '/api/github/webhook' },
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
    sub: 'Alerts in a Telegram chat.',
    get: 'A bot token from @BotFather.',
    fields: [{ name: 'TELEGRAM_BOT_TOKEN', label: 'Bot token' }],
  },
  {
    id: 'email',
    title: 'Email',
    sub: 'The weekly digest by email.',
    get: 'A Resend API key and a sender on a domain verified in Resend.',
    fields: [
      { name: 'RESEND_API_KEY', label: 'Resend API key' },
      { name: 'EMAIL_FROM', label: 'From', placeholder: 'seoagentmcp <alerts@example.com>' },
      { name: 'APP_URL', label: 'App URL for links', placeholder: 'https://seo.example.com' },
    ],
  },
];

export const SECTIONS = [
  { title: 'Search Console', ids: ['google', 'service-account'] },
  { title: 'Traffic and speed', ids: ['umami', 'cloudflare', 'bing', 'crux'] },
  { title: 'Keyword data', ids: ['market'] },
  { title: 'Alerts and digest', ids: ['telegram', 'email'] },
  { title: 'Pull requests', ids: ['github'] },
];

const hint = (s: Setting | undefined) =>
  s?.from === 'worker' ? 'Set on the Worker' : s?.set && s.secret ? 'Saved · type to replace' : '';

function Status({ group, byName }: { group: Group; byName: Map<string, Setting> }) {
  const set = group.fields.map((f) => byName.get(f.name)).filter((s) => s?.set);
  if (!set.length) return <span className="muted small">Not set</span>;
  return (
    <Badge tone="ok">
      {set.every((s) => s?.from === 'worker') ? 'Worker variable' : 'Connected'}
    </Badge>
  );
}

/** Every provider as one row with its status; a row opens to its form. */
export function ConnectionList({
  connections,
  onSaved,
}: {
  connections: Connections;
  onSaved: () => Promise<void>;
}) {
  const byName = new Map(connections.settings.map((s) => [s.name, s]));
  const groups = new Map(GROUPS.map((g) => [g.id, g]));
  return SECTIONS.map((sec) => (
    <section key={sec.title} className="grid gap-2">
      <h3 className="conn-h">{sec.title}</h3>
      <div className="card">
        {sec.ids.map((id) => {
          const g = groups.get(id) as Group;
          return (
            <details key={id} className="conn" name="conn">
              <summary className="row">
                <div className="grow">
                  <b>{g.title}</b>
                  <div className="sub">{g.sub}</div>
                </div>
                <Status group={g} byName={byName} />
                <ChevronRight className="chev" />
              </summary>
              <GroupForm group={g} connections={connections} onSaved={onSaved} />
            </details>
          );
        })}
      </div>
    </section>
  ));
}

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
  return (
    <div className="card pad">
      <div className="hstack">
        <div className="grow">
          <b>{group.title}</b>
          <div className="muted small">{group.sub}</div>
        </div>
        <Status group={group} byName={byName} />
      </div>
      <GroupForm group={group} connections={connections} onSaved={onSaved} />
    </div>
  );
}

function GroupForm({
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
  const link = group.link && {
    label: group.link.label,
    value: new URL(group.link.path, connections.redirect_uri).href,
  };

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
      className="conn-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save(Object.fromEntries(changed.map(([k, v]) => [k, v.trim()])));
      }}
    >
      <div className="hstack">
        <div className="grow muted small">{group.get}</div>
        <ConnectHelp group={group.id} redirect={connections.redirect_uri} />
      </div>
      {link && <CopyLine {...link} />}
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

function CopyLine({ label, value }: { label: string; value: string }) {
  const [copied, copy] = useCopy(value);
  return (
    <div className="grid gap-1">
      <span className="muted small">{label}</span>
      <div className="hstack">
        <code className="grow break-all">{value}</code>
        <Button size="sm" variant="ghost" aria-label={`Copy ${label}`} onClick={copy}>
          {copied ? <Check /> : <Copy />}
        </Button>
      </div>
    </div>
  );
}
