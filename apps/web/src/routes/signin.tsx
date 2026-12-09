import { createFileRoute, redirect } from '@tanstack/react-router';
import { Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AuthShell } from '~/components/auth-shell';
import { Credentials, FormError, serverError } from '~/components/credentials';
import { Button } from '~/components/ui/primitives';
import { authPost, signInWithGoogle } from '~/lib/auth-client';
import { type Setup, safeNext, session } from '~/lib/session';
import { useCopy } from '~/lib/use-copy';
import { Steps } from './onboarding/-shell';

export const Route = createFileRoute('/signin')({
  validateSearch: (s: Record<string, unknown>): { next?: string; error?: string } => {
    const next = safeNext(s.next);
    return {
      ...(next ? { next } : {}),
      ...(typeof s.error === 'string' ? { error: s.error } : {}),
    };
  },
  loaderDeps: ({ search }) => ({ next: search.next }),
  loader: async ({ deps }) => {
    const s = await session();
    if (s.db && s.signedIn) throw redirect({ href: deps.next ?? '/' });
    return s;
  },
  head: () => ({ meta: [{ title: 'Sign in · seoagentmcp' }] }),
  component: Signin,
});

function Signin() {
  const data = Route.useLoaderData();
  const setup = 'setup' in data ? data.setup : undefined;
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => setToken(window.location.hash.slice(1) || null), []);
  if (token) return <UseLink token={token} onBack={() => setToken(null)} />;
  if (setup?.open) return setup.ready ? <Claim /> : <ClaimClosed />;
  return <SigninForm setup={setup} />;
}

const openLink = (token: string) => authPost('owner/link', { token });

function useSubmit(run: () => Promise<unknown>, next: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await run();
      window.location.href = next;
    } catch (err) {
      setError(serverError(err as Error));
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

/** A button, not a load effect: opening the link in a preview must not use it up. */
function UseLink({ token, onBack }: { token: string; onBack: () => void }) {
  const next = Route.useSearch().next ?? '/';
  const { busy, error, submit } = useSubmit(() => openLink(token), next);
  const back = () => {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    onBack();
  };
  return (
    <AuthShell>
      <div className="auth">
        <div>
          <h1>Sign in on this browser</h1>
          <div className="lead">The link works once. You stay signed in here for a year.</div>
        </div>
        {error && <FormError>{error}</FormError>}
        {error ? (
          <Button variant="primary" onClick={back}>
            Get a new link
          </Button>
        ) : (
          <Button variant="primary" disabled={busy} onClick={submit}>
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        )}
      </div>
    </AuthShell>
  );
}

function Claim() {
  const { next: asked } = Route.useSearch();
  const next = asked?.startsWith('/oauth/') ? asked : '/onboarding/agent';
  return (
    <AuthShell top={<Steps step={1} />}>
      <div className="auth">
        <div>
          <h1>Make this install yours</h1>
          <div className="lead">
            Pick the email and password you will sign in with. This browser stays signed in for a
            year.
          </div>
        </div>
        <Credentials
          action="Make it mine"
          pending="One second…"
          passwordLabel="Choose a password"
          fresh
          onSubmit={async (email, password) => {
            await authPost('owner/claim', { email, password });
            window.location.href = next;
          }}
        />
      </div>
      <div className="auth-foot">Next you connect your agent with one command.</div>
    </AuthShell>
  );
}

function ClaimClosed() {
  return (
    <AuthShell top={<Steps step={1} />}>
      <div className="auth">
        <div>
          <h1>Redeploy to claim this install</h1>
          <div className="lead">
            A new install can be claimed for one hour after its deploy, so a stranger cannot take it
            later. That hour is over and nobody owns it yet.
          </div>
        </div>
        <ol className="auth-steps">
          <li>In Cloudflare open Workers &amp; Pages → seoagentmcp → Deployments.</li>
          <li>Open the latest build and press Retry build.</li>
          <li>Come back and reload this page.</li>
        </ol>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    </AuthShell>
  );
}

function CopyBox({ text }: { text: string }) {
  const [copied, copy] = useCopy(text);
  return (
    <div className="codebox">
      <div className="code wrap">{text}</div>
      <Button size="sm" onClick={copy}>
        <Copy />
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

/** The token never leaves this browser: the command stores only its hash in the owner's D1. */
function WranglerLogin({ next }: { next: string }) {
  const [link, setLink] = useState<{ token: string; command: string } | null>(null);
  useEffect(() => {
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    void crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)).then((d) => {
      const sql = `insert into verifications (id, identifier, value, expires_at, created_at, updated_at) select lower(hex(randomblob(16))), 'login:${hex(new Uint8Array(d))}', id, (unixepoch() + 600) * 1000, unixepoch() * 1000, unixepoch() * 1000 from users limit 1`;
      setLink({
        token,
        command: `npx wrangler d1 execute seoagentmcp --remote --command "${sql}"`,
      });
    });
  }, []);
  const { busy, error, submit } = useSubmit(() => openLink(link?.token ?? ''), next);
  if (!link) return null;
  return (
    <>
      <div className="lead">
        Run this in a terminal signed in to the Cloudflare account of this install, then continue
        within 10 minutes.
      </div>
      <CopyBox text={link.command} />
      {error && <FormError>The command has not run yet, or ran over 10 minutes ago.</FormError>}
      <Button disabled={busy} onClick={submit}>
        I ran it, sign me in
      </Button>
    </>
  );
}

const ASK = 'Give me a seoagentmcp login link';

function SigninForm({ setup }: { setup: Setup | undefined }) {
  const search = Route.useSearch();
  const next = search.next ?? '/';
  const [error, setError] = useState(search.error);
  const [busy, setBusy] = useState(false);
  const [recover, setRecover] = useState(!setup?.password);
  const google = async () => {
    setBusy(true);
    setError(undefined);
    await signInWithGoogle(next).catch((err: Error) => setError(serverError(err)));
    setBusy(false);
  };
  return (
    <AuthShell>
      <div className="auth">
        <h1>Sign in to seoagentmcp</h1>
        {error && <FormError>{error}</FormError>}
        {setup?.password && (
          <Credentials
            action="Sign in"
            pending="Signing in…"
            passwordLabel="Password"
            onSubmit={async (email, password) => {
              await authPost('sign-in/email', { email, password });
              window.location.href = next;
            }}
          />
        )}
        {setup?.google && (
          <>
            {setup.password && <div className="auth-or">or</div>}
            <button type="button" className="btn gbtn" disabled={busy} onClick={google}>
              <span className="g" />
              {busy ? 'Opening Google…' : 'Sign in with Google'}
            </button>
          </>
        )}
        {recover ? (
          <Recover next={next} />
        ) : (
          <Button variant="ghost" onClick={() => setRecover(true)}>
            Forgot the password?
          </Button>
        )}
      </div>
    </AuthShell>
  );
}

/** No password to check: the agent or the Cloudflare account vouches for the owner. */
function Recover({ next }: { next: string }) {
  const [terminal, setTerminal] = useState(false);
  return (
    <>
      <div className="auth-or">sign in with a one-time link</div>
      <div className="lead">
        Send this to your agent and open the link it gives you. Then set a new password in Settings
        → Account.
      </div>
      <CopyBox text={ASK} />
      {terminal ? (
        <WranglerLogin next={next} />
      ) : (
        <Button variant="ghost" onClick={() => setTerminal(true)}>
          No agent at hand? Use a terminal
        </Button>
      )}
    </>
  );
}
