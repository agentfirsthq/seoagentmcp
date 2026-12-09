import { GSC_SCOPE } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { ownerAccess } from './owner-access.ts';

// One owner per installation: better-auth never creates users except OWNER_EMAIL; otherwise the owner
// claims the install (owner-access.ts). Google is linked to that owner explicitly, under any email, and
// grants the Search Console read scope that the collector uses when no service account is set.
const DAY = 86_400;

export async function createAuth(env: Env, baseURL?: string) {
  const db = createDb(env.DB);
  const secret = env.BETTER_AUTH_SECRET ?? (await q.installSecret(q.tenant(db), 'auth_secret'));
  const owner = env.OWNER_EMAIL?.trim().toLowerCase();
  const google =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID,
            clientSecret: env.GOOGLE_CLIENT_SECRET,
            scope: [GSC_SCOPE],
            accessType: 'offline' as const,
            prompt: 'consent' as const,
          },
        }
      : undefined;
  return betterAuth({
    ...(baseURL ? { baseURL } : {}),
    basePath: '/api/auth',
    secret,
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema: q.authTables,
    }),
    emailAndPassword: { enabled: true, disableSignUp: true },
    ...(google ? { socialProviders: google } : {}),
    session: { expiresIn: 365 * DAY, updateAge: DAY },
    account: { encryptOAuthTokens: true, accountLinking: { allowDifferentEmails: true } },
    plugins: [ownerAccess(env, q.tenant(db))],
    onAPIError: { errorURL: '/signin' },
    databaseHooks: {
      user: {
        create: { before: async (user) => (owner && user.email.toLowerCase() === owner) || false },
      },
      session: {
        create: {
          after: async () => {
            await q.reopenRevokedGoogle(q.tenant(db));
          },
        },
      },
    },
  });
}

export type Auth = Awaited<ReturnType<typeof createAuth>>;
