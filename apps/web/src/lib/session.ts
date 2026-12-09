import { redirect } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { setResponseHeader } from '@tanstack/react-start/server';

export type Setup = { open: boolean; ready: boolean; password: boolean; google: boolean };

// The fixtures mode has no users, so every screen is open there; the db mode needs the owner.
async function readSession() {
  const { env } = await import('cloudflare:workers');
  if (env.DATA_SOURCE !== 'db') return { db: false, signedIn: true };
  const { forward } = await import('./api.server.ts');
  const res = await forward('/auth/get-session');
  const body = res.ok ? ((await res.json()) as { user: { email: string } } | null) : null;
  if (body) {
    const cookies = res.headers.getSetCookie();
    if (cookies.length) setResponseHeader('set-cookie', cookies);
    return { db: true, signedIn: true, email: body.user.email };
  }
  const setup = (await (await forward('/setup')).json()) as Setup;
  return { db: true, signedIn: false, setup };
}

export const session = createServerFn({ method: 'GET' }).handler(readSession);

const setupState = createServerFn({ method: 'GET' }).handler(async () => {
  const s = await readSession();
  if (!s.db || !s.signedIn) return { ...s, sites: 0, calls: 0 };
  const ds = await (await import('./data.server.ts')).serverSource('ok');
  const sites = (await ds.listSites()).length;
  return { ...s, sites, calls: sites ? 0 : (await ds.listToolCalls()).length };
});

/** Only same-site paths, so `?next=` cannot send the owner to another host after sign-in. */
export const safeNext = (next: unknown) =>
  typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : undefined;

export const requireOwner = async ({ location }: { location: { href: string } }) => {
  const s = await session();
  if (!s.signedIn) throw redirect({ to: '/signin', search: { next: location.href } });
  return { db: s.db };
};

export const connectSites = createServerFn({ method: 'POST' })
  .validator((properties: string[]) => properties)
  .handler(async ({ data }) => {
    const { env } = await import('cloudflare:workers');
    if (env.DATA_SOURCE !== 'db') return;
    const { api } = await import('./api.server.ts');
    await api('/gsc/connect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ properties: data }),
    });
  });

let readyUntil = 0;

/** Signed in but no site yet: the app has nothing to show, so send the owner back to setup. */
export const requireSetup = async ({ location }: { location: { href: string } }) => {
  if (typeof window !== 'undefined' && Date.now() < readyUntil) return { db: true };
  const s = await setupState();
  if (!s.signedIn) throw redirect({ to: '/signin', search: { next: location.href } });
  if (!s.db) return { db: false };
  if (s.sites) {
    if (typeof window !== 'undefined') readyUntil = Date.now() + 60_000;
    return { db: true };
  }
  throw redirect(
    s.calls
      ? { to: '/onboarding/agent', search: { connected: true } }
      : { to: '/onboarding/agent' },
  );
};
