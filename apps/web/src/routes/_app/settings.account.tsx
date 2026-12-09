import { createFileRoute } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { serverError } from '~/components/credentials';
import { Badge, Button } from '~/components/ui/primitives';
import { authPost } from '~/lib/auth-client';
import { listSearch } from '~/lib/data';
import { session } from '~/lib/session';

const MIN_PASSWORD = 8;

export const Route = createFileRoute('/_app/settings/account')({
  validateSearch: listSearch,
  loader: async () => {
    const s = await session();
    const email = 'email' in s ? s.email : undefined;
    // An owner without a sign-in email has the reserved `.invalid` placeholder, never a real address.
    return { email: email?.endsWith('.invalid') ? undefined : email };
  },
  head: () => ({ meta: [{ title: 'Account · Settings · seoagentmcp' }] }),
  component: Account,
});

function Account() {
  const loaded = Route.useLoaderData().email;
  const [saved, setSaved] = useState(loaded);
  const [email, setEmail] = useState(loaded ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string>();
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setDone(false);
    if (password.length < MIN_PASSWORD) {
      return setError(`Use at least ${MIN_PASSWORD} characters for the password.`);
    }
    setBusy(true);
    setError(undefined);
    try {
      await authPost('owner/login', { email: email.trim(), password });
      setSaved(email.trim().toLowerCase());
      setPassword('');
      setDone(true);
    } catch (err) {
      setError(serverError(err as Error));
    }
    setBusy(false);
  };
  return (
    <div className="sblock">
      <h2>Account</h2>
      <div className="muted">
        How you sign in to this install. Browsers already signed in stay signed in.
      </div>
      <form className="card pad max-w-xl grid gap-3" onSubmit={save}>
        <div className="hstack">
          <div className="grid">
            <b>Email and password</b>
            <span className="muted small">
              {saved ? `Signed in as ${saved}` : 'Not set yet: you signed in with a one-time link.'}
            </span>
          </div>
          {done && <Badge tone="ok">Saved</Badge>}
        </div>
        <div className="grid gap-1">
          <label htmlFor="acc-email" className="muted small">
            Email
          </label>
          <input
            id="acc-email"
            className="field"
            type="email"
            autoComplete="username"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="grid gap-1">
          <label htmlFor="acc-password" className="muted small">
            New password · at least {MIN_PASSWORD} characters
          </label>
          <input
            id="acc-password"
            className="field"
            type="password"
            autoComplete="new-password"
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {error && (
          <div role="alert" className="small text-[var(--danger)]">
            {error}
          </div>
        )}
        <div>
          <Button size="sm" type="submit" disabled={busy || !email.trim() || !password}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
    </div>
  );
}
