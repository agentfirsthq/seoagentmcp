import { schema } from '@seoagentmcp/db';
import { and, eq, sql } from 'drizzle-orm';
import { b64url } from '../jwt.ts';
import { hashKey } from './keys.ts';
import type { Tenant } from './tenant.ts';

/** Reads a named secret, creating it on the first call; concurrent first calls agree on one value. */
export async function installSecret(t: Tenant, name: string) {
  const s = schema.installSecrets;
  const value = b64url(crypto.getRandomValues(new Uint8Array(32)));
  await t.db.insert(s).values({ name, value }).onConflictDoNothing();
  const [row] = await t.db.select({ value: s.value }).from(s).where(eq(s.name, name));
  if (!row) throw new Error(`install secret ${name} was not saved`);
  return row.value;
}

/** Reserved TLD: no Google account can match it, so nobody is linked to the owner by email. */
export const OWNER_PLACEHOLDER = 'owner@seoagentmcp.invalid';

/** Creates the owner unless one exists; a single insert, so of two concurrent claims one wins. */
export async function claimOwner(t: Tenant, email: string, hash: string): Promise<string | null> {
  const row = await t.db.get<{ id: string }>(sql`
    insert into users (id, name, email, email_verified, created_at, updated_at)
    select ${crypto.randomUUID()}, 'Owner', ${email.toLowerCase()}, 0, ${Date.now()}, ${Date.now()}
    where not exists (select 1 from users) returning id`);
  if (!row) return null;
  await setOwnerLogin(t, row.id, email, hash);
  return row.id;
}

/** Sets the owner's sign-in email and replaces the password. */
export async function setOwnerLogin(t: Tenant, userId: string, email: string, hash: string) {
  const a = schema.accounts;
  await t.db
    .update(schema.users)
    .set({ email: email.toLowerCase(), updatedAt: new Date() })
    .where(eq(schema.users.id, userId));
  await t.db.delete(a).where(and(eq(a.userId, userId), eq(a.providerId, 'credential')));
  await t.db.insert(a).values({
    id: crypto.randomUUID(),
    userId,
    accountId: userId,
    providerId: 'credential',
    password: hash,
  });
}

/** How the owner can sign in besides a login link; null before the install is claimed. */
export async function signInWays(t: Tenant) {
  const [user] = await t.db.select({ id: schema.users.id }).from(schema.users).limit(1);
  if (!user) return null;
  const a = schema.accounts;
  const rows = await t.db.select({ provider: a.providerId }).from(a).where(eq(a.userId, user.id));
  const has = (provider: string) => rows.some((r) => r.provider === provider);
  return { password: has('credential'), google: has('google') };
}

const TICKET_TTL_MS = 10 * 60_000;
/** A login ticket signs the owner in; a google-key ticket only stores a service account key. */
export type Ticket = 'login' | 'google-key';

/** The database keeps only the hash, so reading it does not give a working ticket. */
export const ticketIdentifier = async (kind: Ticket, token: string) =>
  `${kind}:${await hashKey(token)}`;

export async function createTicket(t: Tenant, kind: Ticket) {
  const [user] = await t.db.select({ id: schema.users.id }).from(schema.users).limit(1);
  if (!user) throw new Error('this install has no owner');
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = new Date(Date.now() + TICKET_TTL_MS);
  await t.db.insert(schema.verifications).values({
    id: crypto.randomUUID(),
    identifier: await ticketIdentifier(kind, token),
    value: user.id,
    expiresAt,
  });
  return { token, expiresAt };
}
