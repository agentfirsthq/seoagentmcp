import { createFileRoute, notFound } from '@tanstack/react-router';
import { Check, CircleAlert } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Button } from '~/components/ui/primitives';
import { linkGoogle } from '~/lib/auth-client';
import { getConnections, saveConnections } from '~/lib/connections';
import { requireOwner } from '~/lib/session';
import { OnbBox } from '../onboarding/-shell';

type Field = {
  name: string;
  label: string;
  placeholder?: string;
  kind?: 'url' | 'json' | 'secret';
};
type Page = {
  title: string;
  lead: string;
  fields: Field[];
  /** Saved along with the fields; null removes a value that would win over them. */
  fixed?: Record<string, string | null>;
  after?: string;
  /** Google scopes granted with a button instead of fields. */
  grant?: string[];
};

const PAGES: Record<string, Page> = {
  search_console: {
    title: 'Connect Search Console',
    lead: 'In Google Cloud, enable the Search Console API, create a service account and download its JSON key. Then add the account’s email as a Full user on each property.',
    fields: [
      {
        name: 'GSC_SERVICE_ACCOUNT',
        label: 'JSON key',
        placeholder: '{ "type": "service_account", … }',
        kind: 'json',
      },
    ],
  },
  ga4: {
    title: 'Connect Google Analytics',
    lead: 'Grant read access to Google Analytics with the Google account that can see your GA4 properties. With a service account key instead, add its email as a Viewer under Admin → Property access management.',
    fields: [],
    grant: ['https://www.googleapis.com/auth/analytics.readonly'],
  },
  umami_cloud: {
    title: 'Connect Umami Cloud',
    lead: 'Create a key in Umami Cloud under Settings → API keys.',
    fields: [{ name: 'UMAMI_API_KEY', label: 'API key', kind: 'secret' }],
    fixed: {
      UMAMI_URL: 'https://api.umami.is/v1',
      UMAMI_USERNAME: null,
      UMAMI_PASSWORD: null,
    },
  },
  umami: {
    title: 'Connect Umami',
    lead: 'Your own Umami server. A user with view access is enough.',
    fields: [
      {
        name: 'UMAMI_URL',
        label: 'URL',
        placeholder: 'https://analytics.example.com',
        kind: 'url',
      },
      { name: 'UMAMI_USERNAME', label: 'Username' },
      { name: 'UMAMI_PASSWORD', label: 'Password', kind: 'secret' },
    ],
    fixed: { UMAMI_API_KEY: null },
  },
  cloudflare: {
    title: 'Connect Cloudflare analytics',
    lead: 'Create a custom API token in Cloudflare with Zone → Analytics → Read on your zones.',
    fields: [{ name: 'CF_ANALYTICS_TOKEN', label: 'API token', kind: 'secret' }],
  },
  bing: {
    title: 'Connect Bing Webmaster',
    lead: 'In Bing Webmaster Tools open Settings → API access and generate an API key. Sites verified there are matched to yours by domain.',
    fields: [{ name: 'BING_WEBMASTER_API_KEY', label: 'API key', kind: 'secret' }],
  },
  crux: {
    title: 'Connect Chrome UX Report',
    lead: 'In Google Cloud enable the Chrome UX Report API and create an API key restricted to it. It is free, about 150 requests a minute.',
    fields: [{ name: 'CRUX_API_KEY', label: 'API key', kind: 'secret' }],
  },
  market: {
    title: 'Connect market data',
    lead: 'Keyword volumes and live search results from treg.to, paid per call from your balance there.',
    fields: [{ name: 'TREG_TOKEN', label: 'treg.to token', kind: 'secret' }],
  },
  telegram: {
    title: 'Connect Telegram',
    lead: 'Send /newbot to @BotFather and copy the token it gives you.',
    fields: [{ name: 'TELEGRAM_BOT_TOKEN', label: 'Bot token', kind: 'secret' }],
    after: 'Then connect your chat in Settings → Notifications.',
  },
};

export const Route = createFileRoute('/connect/$source')({
  validateSearch: (s: Record<string, unknown>): { granted?: true } =>
    s.granted ? { granted: true } : {},
  beforeLoad: requireOwner,
  loader: async ({ params }) => {
    if (!Object.hasOwn(PAGES, params.source)) throw notFound();
    return getConnections();
  },
  head: ({ params }) => ({
    meta: [{ title: `${PAGES[params.source]?.title ?? 'Connect'} · seoagentmcp` }],
  }),
  component: Connect,
});

const fieldError = (f: Field, value: string) => {
  if (!value.trim()) return 'Fill this in';
  if (f.kind === 'url' && !/^https?:\/\/[^\s/]+/.test(value.trim()))
    return 'Enter a full URL, like https://analytics.example.com';
  return undefined;
};

function Connect() {
  const page = PAGES[Route.useParams().source] as Page;
  const onWorker = new Set(
    Route.useLoaderData()?.settings.flatMap((s) => (s.from === 'worker' ? [s.name] : [])),
  );
  const fields = page.fields.filter((f) => !onWorker.has(f.name));
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const granted = Route.useSearch().granted === true;
  const [done, setDone] = useState(granted || (fields.length === 0 && !page.grant));

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const values = fields.map((f) => [f.name, String(form.get(f.name)).trim()] as const);
    const found = Object.fromEntries(
      fields.map((f, i) => [f.name, fieldError(f, values[i]?.[1] ?? '')]),
    );
    setErrors(found);
    const bad = fields.find((f) => found[f.name]);
    if (bad) return document.getElementById(bad.name)?.focus();
    setBusy(true);
    try {
      const fixed = Object.entries(page.fixed ?? {}).filter(([name]) => !onWorker.has(name));
      await saveConnections({ data: Object.fromEntries([...fixed, ...values]) });
      setDone(true);
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : String(err) });
      setBusy(false);
    }
  };

  if (done)
    return (
      <OnbBox narrow>
        <div className="card auth">
          <div>
            <h1 className="hstack">
              <Check className="text-success" />
              Saved
            </h1>
            <div className="lead">
              Go back to your agent and tell it you are done: it checks the connection and goes on.
              {page.after && ` ${page.after}`}
            </div>
          </div>
        </div>
      </OnbBox>
    );

  return (
    <OnbBox narrow>
      <form className="card auth" onSubmit={submit} noValidate>
        <div>
          <h1>{page.title}</h1>
          <div className="lead">{page.lead}</div>
        </div>
        {errors.form && (
          <div role="alert" className="auth-alert">
            <CircleAlert />
            <span>{errors.form}</span>
          </div>
        )}
        {page.grant && (
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void linkGoogle(`${window.location.pathname}?granted=1`, page.grant).catch(
                (err: unknown) => {
                  setErrors({ form: err instanceof Error ? err.message : String(err) });
                  setBusy(false);
                },
              );
            }}
          >
            {busy ? 'Opening Google…' : 'Grant access with Google'}
          </Button>
        )}
        {fields.map((f) => {
          const error = errors[f.name];
          const props = {
            id: f.name,
            name: f.name,
            placeholder: f.placeholder,
            autoComplete: 'off',
            'aria-invalid': Boolean(error),
            'aria-describedby': error ? `${f.name}-note` : undefined,
            onChange: () => setErrors({}),
          };
          return (
            <div key={f.name} className="auth-field">
              <label htmlFor={f.name}>{f.label}</label>
              {f.kind === 'json' ? (
                <textarea
                  {...props}
                  rows={7}
                  spellCheck={false}
                  className="field h-auto py-2 font-mono text-xs"
                />
              ) : (
                <input
                  {...props}
                  className="field"
                  type={f.kind === 'secret' ? 'password' : 'text'}
                />
              )}
              {error && (
                <div id={`${f.name}-note`} className="err">
                  <CircleAlert />
                  <span>{error}</span>
                </div>
              )}
            </div>
          );
        })}
        {fields.length > 0 && (
          <Button variant="primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        )}
      </form>
    </OnbBox>
  );
}
