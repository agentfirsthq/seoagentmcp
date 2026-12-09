import type { Dashboard, Share } from '@seoagentmcp/contracts';
import { when } from '@seoagentmcp/ui/format';
import { Link2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '~/components/ui/primitives';
import { createShare, listShares, revokeShare } from '~/lib/share';
import { useCopy } from '~/lib/use-copy';

const EXPIRY = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: null, label: 'Never' },
] as const;

type Days = (typeof EXPIRY)[number]['days'];

export function ShareButton({ dash }: { dash: Dashboard }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(0);
  return (
    <>
      <Button
        size="sm"
        onClick={() => {
          setOpen((n) => n + 1);
          dialog.current?.showModal();
        }}
      >
        <Link2 />
        Share
      </Button>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes the native dialog; the click is the backdrop */}
      <dialog
        ref={dialog}
        className="cmdk keydlg"
        aria-label="Share dashboard"
        onClick={(e) => e.target === dialog.current && dialog.current.close()}
      >
        {open > 0 && <ShareBody key={open} dash={dash} close={() => dialog.current?.close()} />}
      </dialog>
    </>
  );
}

function ShareBody({ dash, close }: { dash: Dashboard; close: () => void }) {
  const [days, setDays] = useState<Days>(30);
  const [shares, setShares] = useState<Share[]>([]);
  const [issued, setIssued] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, copy] = useCopy(issued ?? '');

  const refresh = () =>
    listShares({ data: dash.id }).then(setShares, (err) => setError(String(err.message ?? err)));
  // biome-ignore lint/correctness/useExhaustiveDependencies: loads once when the dialog opens
  useEffect(() => void refresh(), []);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const made = await createShare({ data: { dashboard: dash.id, days } });
      setIssued(`${window.location.origin}/s/${made.token}`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (s: Share) => {
    if (!window.confirm('Revoke this link? Anyone who has it loses access right away.')) return;
    await revokeShare({ data: { dashboard: dash.id, id: s.id } });
    await refresh();
  };

  return (
    <div className="keydlg-body">
      <div className="hstack">
        <b className="grow">Share “{dash.title}”</b>
        <Button size="sm" variant="ghost" aria-label="Close" onClick={close}>
          <X />
        </Button>
      </div>
      {dash.site ? (
        <>
          <div className="muted">
            Anyone with the link sees this dashboard with the data of {dash.site}, read only, and
            nothing else. No sign-in needed.
          </div>
          <label className="keydlg-f">
            <span>Link expires after</span>
            <select
              className="field"
              value={String(days)}
              onChange={(e) =>
                setDays(e.target.value === 'null' ? null : (Number(e.target.value) as Days))
              }
            >
              {EXPIRY.map((o) => (
                <option key={String(o.days)} value={String(o.days)}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          {issued && (
            <div className="keydlg-f">
              <span>New link. Copy it now: it is not shown again.</span>
              <div className="codebox">
                <div className="code wrap">{issued}</div>
                <Button size="sm" onClick={copy}>
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </div>
          )}
          {error && (
            <div className="muted" role="alert">
              {error}
            </div>
          )}
          <div className="keydlg-foot">
            <Button variant="primary" onClick={create} disabled={busy}>
              {busy ? 'Creating…' : 'Create link'}
            </Button>
          </div>
          <div className="keydlg-f">
            <span>Active links</span>
            {shares.length ? (
              <div className="sharelist">
                {shares.map((s) => (
                  <div className="row" key={s.id}>
                    <span className="grow">
                      Created {when(s.created_at)} ·{' '}
                      {s.expires_at ? `expires ${when(s.expires_at)}` : 'never expires'}
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => revoke(s)}>
                      Revoke
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <span className="muted">No active links.</span>
            )}
          </div>
        </>
      ) : (
        <div className="muted">
          This dashboard covers all sites. A link must show one site only, so pick a site for the
          dashboard first.
        </div>
      )}
    </div>
  );
}
