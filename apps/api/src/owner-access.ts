import * as q from '@seoagentmcp/core/queries';
import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';
import { badServiceAccount } from './settings.ts';

const CLAIM_WINDOW_MS = 3_600_000;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
const login = z.object({
  email: z.email().max(200),
  password: z.string().min(8).max(128),
});

// A public deploy has no secret to ask for, so it can be claimed only within an hour of the deploy;
// without a deploy time it stays closed, except on this machine.
export function claimOpen(env: Env, url: string, now = Date.now()) {
  if (LOCAL.test(new URL(url).hostname)) return true;
  const deployed = Date.parse(env.VERSION_META?.timestamp ?? '');
  return now - deployed < CLAIM_WINDOW_MS;
}

/** The first browser claims the install with an email and password; a login link is the way back in without them. */
export const ownerAccess = (env: Env, t: q.Tenant) => ({
  id: 'owner-access',
  endpoints: {
    claimInstall: createAuthEndpoint('/owner/claim', { method: 'POST', body: login }, async (c) => {
      if (!claimOpen(env, c.context.baseURL))
        throw new APIError('FORBIDDEN', { message: 'The hour to claim this install is over.' });
      const hash = await c.context.password.hash(c.body.password);
      const id = await q.claimOwner(t, c.body.email, hash);
      if (!id) throw new APIError('CONFLICT', { message: 'This install already has an owner.' });
      return signIn(c, id);
    }),
    setLogin: createAuthEndpoint(
      '/owner/login',
      { method: 'POST', body: login, use: [sessionMiddleware] },
      async (c) => {
        const hash = await c.context.password.hash(c.body.password);
        await q.setOwnerLogin(t, c.context.session.user.id, c.body.email, hash);
        return c.json({ ok: true });
      },
    ),
    useLoginLink: createAuthEndpoint(
      '/owner/link',
      { method: 'POST', body: z.object({ token: z.string().min(20).max(100) }) },
      async (c) => {
        const identifier = await q.ticketIdentifier('login', c.body.token);
        const row = await c.context.internalAdapter.consumeVerificationValue(identifier);
        if (!row)
          throw new APIError('UNAUTHORIZED', {
            message: 'This link was already used or is older than 10 minutes.',
          });
        return signIn(c, row.value);
      },
    ),
    uploadGoogleKey: createAuthEndpoint(
      '/owner/google-key',
      { method: 'POST', body: z.record(z.string(), z.unknown()) },
      async (c) => {
        const key = JSON.stringify(c.body);
        if (key.length > 20_000 || badServiceAccount(key))
          throw new APIError('BAD_REQUEST', { message: 'Not a service-account JSON key.' });
        const token = c.headers?.get('authorization')?.replace(/^Bearer /i, '') ?? '';
        const identifier = await q.ticketIdentifier('google-key', token);
        if (!(await c.context.internalAdapter.consumeVerificationValue(identifier)))
          throw new APIError('UNAUTHORIZED', {
            message: 'This upload was already used or is older than 10 minutes.',
          });
        await q.saveSettings(t, { GSC_SERVICE_ACCOUNT: key });
        return c.json({ ok: true });
      },
    ),
  },
});

async function signIn(c: Parameters<typeof setSessionCookie>[0], userId: string) {
  const user = await c.context.internalAdapter.findUserById(userId);
  if (!user) throw new APIError('UNAUTHORIZED', { message: 'This install has no such owner.' });
  const session = await c.context.internalAdapter.createSession(userId);
  await setSessionCookie(c, { session, user });
  return c.json({ ok: true });
}
