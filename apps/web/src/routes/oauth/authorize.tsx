import { plural } from '@seoagentmcp/ui/format';
import { createFileRoute } from '@tanstack/react-router';
import { Eye, Globe, PencilLine } from 'lucide-react';
import { useState } from 'react';
import { Button, Fav } from '~/components/ui/primitives';
import { approve, getConsent } from '~/lib/oauth';
import { requireOwner } from '~/lib/session';
import { OnbBox } from '../onboarding/-shell';

const PARAMS = [
  'response_type',
  'client_id',
  'redirect_uri',
  'code_challenge',
  'code_challenge_method',
  'state',
] as const;
type Search = Record<(typeof PARAMS)[number], string | undefined>;

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

export const Route = createFileRoute('/oauth/authorize')({
  validateSearch: (s: Record<string, unknown>) =>
    Object.fromEntries(PARAMS.map((k) => [k, str(s[k])])) as Search,
  beforeLoad: requireOwner,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) =>
    getConsent({
      data: { client_id: deps.client_id ?? '', redirect_uri: deps.redirect_uri ?? '' },
    }),
  head: () => ({ meta: [{ title: 'Allow agent · seoagentmcp' }] }),
  component: Authorize,
});

const ACCESS = [
  {
    value: 'read',
    label: 'See only',
    sub: 'Reads data. Cannot log changes or create tasks.',
    Icon: Eye,
  },
  {
    value: 'write',
    label: 'See and work',
    sub: 'Also logs changes, creates tasks, gives you login links.',
    Icon: PencilLine,
  },
] as const;

function Authorize() {
  const search = Route.useSearch();
  const { client, sites } = Route.useLoaderData();
  const [access, setAccess] = useState<'read' | 'write'>('write');
  const [all, setAll] = useState(true);
  const [picked, setPicked] = useState(() => new Set(sites));
  const [busy, setBusy] = useState(false);
  const pkce = search.code_challenge && search.code_challenge_method === 'S256';
  if (!client || search.response_type !== 'code' || !pkce || !search.redirect_uri)
    return (
      <OnbBox narrow>
        <h1>This link cannot connect an agent</h1>
        <div className="muted">
          The client is not registered here, its redirect address does not match, or it did not send
          a PKCE S256 challenge. Start the connection again from the agent.
        </div>
      </OnbBox>
    );
  const back = (params: Record<string, string>) => {
    const to = new URL(search.redirect_uri ?? '');
    for (const [k, v] of Object.entries({
      ...params,
      ...(search.state ? { state: search.state } : {}),
    }))
      to.searchParams.set(k, v);
    window.location.assign(to.toString());
  };
  const allow = async () => {
    setBusy(true);
    const to = await approve({
      data: {
        client_id: client.id,
        redirect_uri: search.redirect_uri ?? '',
        code_challenge: search.code_challenge ?? '',
        code_challenge_method: 'S256',
        access,
        sites: all ? null : [...picked],
        state: search.state,
      },
    });
    window.location.assign(to);
  };
  const toggle = (d: string) =>
    setPicked((s) => {
      const next = new Set(s);
      next.has(d) ? next.delete(d) : next.add(d);
      return next;
    });
  return (
    <OnbBox narrow>
      <div>
        <h1>Allow {client.name}?</h1>
        <div className="lead">
          It will reach your search data over MCP. You can revoke it in Settings › Agents.
        </div>
      </div>
      <div className="card scope" role="radiogroup" aria-label="Access">
        {ACCESS.map(({ value, label, sub, Icon }) => (
          <label key={value}>
            <input
              type="radio"
              name="access"
              checked={access === value}
              onChange={() => setAccess(value)}
            />
            <Icon className="muted" />
            <div className="grow">
              {label}
              <div className="sub">{sub}</div>
            </div>
          </label>
        ))}
      </div>
      <fieldset className="card scope" aria-label="Sites">
        <label>
          <input
            type="checkbox"
            checked={all}
            onChange={() => setAll(!all)}
            disabled={!sites.length}
          />
          <Globe className="muted" />
          <div className="grow">
            All sites
            <div className="sub">Including the ones you add later</div>
          </div>
        </label>
        {!all &&
          sites.map((d) => (
            <label key={d}>
              <input type="checkbox" checked={picked.has(d)} onChange={() => toggle(d)} />
              <Fav domain={d} />
              <div className="grow">{d}</div>
            </label>
          ))}
      </fieldset>
      <div className="hstack wrap justify-end">
        <Button onClick={() => back({ error: 'access_denied' })}>Cancel</Button>
        <Button variant="primary" disabled={busy || (!all && !picked.size)} onClick={allow}>
          {all ? 'Allow' : `Allow ${plural(picked.size, 'site')}`}
        </Button>
      </div>
    </OnbBox>
  );
}
