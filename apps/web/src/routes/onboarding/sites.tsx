import { num, plural } from '@seoagentmcp/ui/format';
import {
  createFileRoute,
  type ErrorComponentProps,
  useNavigate,
  useRouter,
} from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { GROUPS, type Group, SettingsGroup } from '~/components/connections';
import { Empty } from '~/components/states';
import { Badge, Button, Fav } from '~/components/ui/primitives';
import { linkGoogle } from '~/lib/auth-client';
import { type Connections, getConnections } from '~/lib/connections';
import { listSearch, source } from '~/lib/data';
import { isDead, mergedNames, preselect } from '~/lib/onboarding';
import { connectSites, requireOwner } from '~/lib/session';
import { OnbBox } from './-shell';

export const Route = createFileRoute('/onboarding/sites')({
  validateSearch: listSearch,
  beforeLoad: requireOwner,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => source(deps).listGscProperties(),
  head: () => ({ meta: [{ title: 'Pick your sites · seoagentmcp' }] }),
  component: PickSites,
  errorComponent: NoSearchConsole,
});

function NoSearchConsole({ error }: ErrorComponentProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [c, setC] = useState<Connections | null>(null);
  const load = async () => setC(await getConnections());
  useEffect(() => {
    getConnections().then(setC);
  }, []);
  const set = (name: string) => c?.settings.some((s) => s.name === name && s.set);
  const google = set('GOOGLE_CLIENT_ID') && set('GOOGLE_CLIENT_SECRET');
  return (
    <OnbBox step={3}>
      <div>
        <h1>Connect Search Console</h1>
        <div className="lead">Pick one of two ways.</div>
        {(google || set('GSC_SERVICE_ACCOUNT')) && (
          <div className="small mt-1 text-[var(--danger)]">
            {error instanceof Error ? error.message : String(error)}
          </div>
        )}
      </div>
      {c && (
        <SettingsGroup
          group={GROUPS[1] as Group}
          connections={c}
          onSaved={() => router.invalidate()}
        />
      )}
      {c && <div className="or">or</div>}
      {c && !google ? (
        <SettingsGroup group={GROUPS[0] as Group} connections={c} onSaved={load} />
      ) : (
        <button
          type="button"
          className="btn gbtn"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void linkGoogle('/onboarding/sites').finally(() => setBusy(false));
          }}
        >
          <span className="g" />
          Connect Google
        </button>
      )}
    </OnbBox>
  );
}

function PickSites() {
  const props = Route.useLoaderData();
  const navigate = useNavigate();
  const [picked, setPicked] = useState(() => preselect(props));
  // Fresh loader data (e.g. another ?ds= scenario) resets the selection to its preselection.
  const [seen, setSeen] = useState(props);
  if (seen !== props) {
    setSeen(props);
    setPicked(preselect(props));
  }
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const [showDead, setShowDead] = useState(false);
  const deadCount = props.filter(isDead).length;
  const shown = showDead ? props : props.filter((p) => !isDead(p));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const fresh = props.filter((p) => picked.has(p.property) && !p.added).map((p) => p.property);
      if (fresh.length) await connectSites({ data: fresh });
      await navigate({ to: '/onboarding/alerts' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <OnbBox step={3}>
      <div>
        <h1>Pick your sites</h1>
        <div className="lead">
          {props.length
            ? `Found ${props.length} in Search Console.`
            : 'Nothing came back from Search Console.'}
        </div>
      </div>
      {props.length ? (
        <div className="card scope">
          {shown.map((p) => {
            const dead = isDead(p);
            return (
              <div key={`${p.property}|${p.domain}`}>
                <input
                  id={p.property}
                  type="checkbox"
                  checked={picked.has(p.property)}
                  disabled={p.added}
                  onChange={() => toggle(p.property)}
                />
                <Fav domain={p.domain} className={dead ? 'opacity-40 grayscale' : ''} />
                <label htmlFor={p.property} className={p.added ? 'grow' : 'grow cursor-pointer'}>
                  <b className="font-medium">{p.domain}</b>
                  <div className="sub">
                    {dead
                      ? 'No impressions in 28 days'
                      : p.clicks_28d > 0
                        ? `${num(p.clicks_28d)} clicks · 28d`
                        : `${num(p.impressions_28d)} impressions, no clicks · 28d`}
                    {p.merged.length > 0 && ` · merged with ${mergedNames(p.merged)}`}
                  </div>
                </label>
                {p.added && <Badge tone="ok">Added</Badge>}
              </div>
            );
          })}
          {deadCount > 0 && (
            <div>
              <Button size="sm" variant="ghost" onClick={() => setShowDead((v) => !v)}>
                {showDead ? 'Hide' : 'Show'} {plural(deadCount, 'site')} without impressions
              </Button>
            </div>
          )}
        </div>
      ) : (
        <Empty
          action={
            <Button size="sm" onClick={() => void linkGoogle('/onboarding/sites')}>
              Use another account
            </Button>
          }
        >
          <b className="strong">No Search Console properties found</b>
          <div>Sign in with the Google account that owns your sites in Search Console.</div>
        </Empty>
      )}
      <div className="foot">
        <span className="muted">{picked.size} selected</span>
        <span className="flex-1" />
        <Button variant="primary" disabled={!picked.size || saving} onClick={save}>
          Continue
          <ArrowRight />
        </Button>
      </div>
    </OnbBox>
  );
}
