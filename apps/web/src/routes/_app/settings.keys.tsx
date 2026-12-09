import type { AgentClient } from '@seoagentmcp/contracts';
import { when } from '@seoagentmcp/ui/format';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { Copy, Globe, Plus, X } from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';
import { Empty } from '~/components/states';
import { Badge, Button, Fav } from '~/components/ui/primitives';
import { listSearch, pickedSites, source } from '~/lib/data';
import { createKey, revokeKey } from '~/lib/keys';
import { useCopy } from '~/lib/use-copy';

export const Route = createFileRoute('/_app/settings/keys')({
  validateSearch: listSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const ds = source({ ds: deps.ds });
    const [keys, sites] = await Promise.all([ds.listAgents(), ds.listSites()]);
    return { keys, domains: sites.map((s) => s.domain) };
  },
  head: () => ({ meta: [{ title: 'API keys · Settings · seoagentmcp' }] }),
  component: Keys,
});

function Keys() {
  const { keys, domains } = Route.useLoaderData();
  const { site } = Route.useSearch();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(0);
  const revoke = async (k: AgentClient) => {
    if (!window.confirm(`Revoke “${k.name}”? Agents using it stop working right away.`)) return;
    await revokeKey({ data: k.id });
    await router.invalidate();
  };

  return (
    <div className="sblock">
      <div className="hstack">
        <h2 className="grow">API keys</h2>
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            setOpen((n) => n + 1);
            dialog.current?.showModal();
          }}
        >
          <Plus />
          New key
        </Button>
      </div>
      <div className="muted">
        For scripts and agents that can’t sign in with OAuth. Each key reads only the sites you
        pick; with write access it also logs changes and ships tasks.
      </div>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes the native dialog; the click is the backdrop */}
      <dialog
        ref={dialog}
        className="cmdk keydlg"
        aria-label="New API key"
        onClick={(e) => e.target === dialog.current && dialog.current.close()}
      >
        {open > 0 && (
          <NewKey
            key={open}
            domains={domains}
            initial={pickedSites(site)}
            close={() => dialog.current?.close()}
            created={() => router.invalidate()}
          />
        )}
      </dialog>
      {keys.length ? (
        <div className="card">
          {keys.map((k) => (
            <div className="row" key={k.id}>
              <div className="grow">
                <b>{k.name}</b> {k.status === 'revoked' && <Badge tone="bad">revoked</Badge>}
                <div className="sub">
                  {k.sites.length ? k.sites.join(', ') : 'all sites'}
                  {k.rights.tasks ? ' · write' : ' · read only'}
                </div>
              </div>
              <span className="muted small">
                Created {when(k.connected_at)} ·{' '}
                {k.last_call_at ? `last call ${when(k.last_call_at)}` : 'never called'}
              </span>
              {k.status === 'active' && (
                <Button size="sm" variant="ghost" onClick={() => revoke(k)}>
                  Revoke
                </Button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <Empty>No keys yet.</Empty>
      )}
    </div>
  );
}

function NewKey({
  domains,
  initial,
  close,
  created,
}: {
  domains: string[];
  initial: string[];
  close: () => void;
  created: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [all, setAll] = useState(false);
  const [sites, setSites] = useState(initial.filter((d) => domains.includes(d)));
  const [find, setFind] = useState('');
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<string | null>(null);
  const [copied, copy] = useCopy(issued ?? '');
  const ready = name.trim() !== '' && (all || sites.length > 0) && !busy;
  const shown = domains.filter((d) => d.includes(find.trim().toLowerCase()));
  const scope = all ? 'All sites' : sites.length === 1 ? sites[0] : `${sites.length} sites`;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const k = await createKey({ data: { name: name.trim(), sites: all ? null : sites, write } });
      setIssued(k.key);
      await created();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const head = (title: string) => (
    <div className="hstack">
      <b className="grow">{title}</b>
      <Button size="sm" variant="ghost" aria-label="Close" onClick={close}>
        <X />
      </Button>
    </div>
  );

  if (issued)
    return (
      <div className="keydlg-body">
        {head('Key created')}
        <div className="muted">
          {name.trim()} · {scope} · {write ? 'read and write' : 'read only'}. Copy it now: it is not
          shown again.
        </div>
        <div className="codebox">
          <div className="code wrap">{issued}</div>
          <Button size="sm" onClick={copy}>
            <Copy />
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <div className="keydlg-foot">
          <Button variant="primary" onClick={close}>
            Done
          </Button>
        </div>
      </div>
    );

  return (
    <form className="keydlg-body" onSubmit={submit}>
      {head('New API key')}
      <label className="keydlg-f">
        <span>Name</span>
        <input
          className="field"
          placeholder="Claude Code on laptop"
          value={name}
          maxLength={60}
          // biome-ignore lint/a11y/noAutofocus: the dialog opens to type a name
          autoFocus
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <fieldset className="keydlg-f">
        <legend>Sites</legend>
        <div className="keydlg-opts">
          <Choice
            checked={!all}
            onChange={() => setAll(false)}
            name="scope"
            title="Only selected sites"
          >
            The key sees nothing else.
          </Choice>
          <Choice checked={all} onChange={() => setAll(true)} name="scope" title="All sites">
            Including sites you add later.
          </Choice>
        </div>
        {!all && (
          <div className="keydlg-sites">
            {domains.length > 7 && (
              <input
                type="search"
                className="field"
                placeholder="Find a site"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                aria-label="Find a site"
              />
            )}
            {shown.map((d) => (
              <label key={d} className="pop-check">
                <input
                  type="checkbox"
                  checked={sites.includes(d)}
                  onChange={() =>
                    setSites(sites.includes(d) ? sites.filter((x) => x !== d) : [...sites, d])
                  }
                />
                <Fav domain={d} />
                {d}
              </label>
            ))}
            {domains.length === 0 && <span className="muted">No sites yet.</span>}
          </div>
        )}
      </fieldset>
      <fieldset className="keydlg-f">
        <legend>Access</legend>
        <div className="keydlg-opts">
          <Choice checked={!write} onChange={() => setWrite(false)} name="access" title="Read only">
            Data, reports and dashboards.
          </Choice>
          <Choice
            checked={write}
            onChange={() => setWrite(true)}
            name="access"
            title="Read and write"
          >
            Also logs changes and ships tasks.
          </Choice>
        </div>
      </fieldset>
      {error && (
        <div className="muted" role="alert">
          Could not create a key: {error}
        </div>
      )}
      <div className="keydlg-foot">
        <span className="muted grow">
          {all ? <Globe /> : null}
          {all || sites.length ? scope : 'Pick at least one site'}
        </span>
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" type="submit" disabled={!ready}>
          {busy ? 'Creating…' : 'Create key'}
        </Button>
      </div>
    </form>
  );
}

function Choice({
  checked,
  onChange,
  name,
  title,
  children,
}: {
  checked: boolean;
  onChange: () => void;
  name: string;
  title: string;
  children: string;
}) {
  return (
    <label className={checked ? 'keydlg-opt on' : 'keydlg-opt'}>
      <input type="radio" name={name} checked={checked} onChange={onChange} />
      <span>
        <b>{title}</b>
        <span className="muted">{children}</span>
      </span>
    </label>
  );
}
