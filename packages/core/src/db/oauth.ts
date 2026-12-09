import { schema } from '@seoagentmcp/db';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { b64url, newSigningKey } from '../jwt.ts';
import { hashKey } from './keys.ts';
import type { Tenant } from './tenant.ts';

export type OauthClient = {
  id: string;
  name: string;
  redirectUris: string[];
  scopes: string[];
  sites: string[] | null;
};

const CODE_TTL_MS = 60_000;
const secret = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const pick = {
  id: schema.oauthClients.id,
  name: schema.oauthClients.name,
  redirectUris: schema.oauthClients.redirectUris,
  scopes: schema.oauthClients.scopes,
  sites: schema.oauthClients.sites,
};

export async function registerOauthClient(
  t: Tenant,
  c: { name: string; redirectUris: string[] },
): Promise<OauthClient> {
  const [row] = await t.db.insert(schema.oauthClients).values(c).returning(pick);
  if (!row) throw new Error('oauth client insert returned nothing');
  return row;
}

export async function getOauthClient(t: Tenant, id: string): Promise<OauthClient | null> {
  const c = schema.oauthClients;
  const [row] = await t.db
    .select(pick)
    .from(c)
    .where(and(eq(c.id, id), isNull(c.revokedAt)));
  return row ?? null;
}

/** Stores the owner's choice on the client and returns a one-time code bound to the PKCE challenge. */
export async function approveOauthClient(
  t: Tenant,
  a: {
    clientId: string;
    redirectUri: string;
    challenge: string;
    scopes: string[];
    sites: string[] | null;
  },
): Promise<string> {
  const code = secret();
  const c = schema.oauthClients;
  await t.db.batch([
    t.db
      .update(c)
      .set({ scopes: a.scopes, sites: a.sites, approvedAt: new Date().toISOString() })
      .where(eq(c.id, a.clientId)),
    t.db.insert(schema.oauthCodes).values({
      codeHash: await hashKey(code),
      clientId: a.clientId,
      redirectUri: a.redirectUri,
      challenge: a.challenge,
      expiresAt: new Date(Date.now() + CODE_TTL_MS).toISOString(),
    }),
  ]);
  return code;
}

async function rotateRefresh(t: Tenant, clientId: string) {
  const refresh = secret();
  const c = schema.oauthClients;
  await t.db
    .update(c)
    .set({ refreshHash: await hashKey(refresh) })
    .where(eq(c.id, clientId));
  return refresh;
}

/** Redeems a code once: PKCE S256 must match. Returns the client and a fresh refresh token. */
export async function redeemOauthCode(
  t: Tenant,
  r: { code: string; clientId: string; redirectUri: string; verifier: string },
) {
  const k = schema.oauthCodes;
  const [row] = await t.db
    .delete(k)
    .where(
      and(
        eq(k.codeHash, await hashKey(r.code)),
        eq(k.clientId, r.clientId),
        gt(k.expiresAt, new Date().toISOString()),
      ),
    )
    .returning();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(r.verifier));
  if (!row || row.redirectUri !== r.redirectUri || row.challenge !== b64url(new Uint8Array(digest)))
    return null;
  const client = await getOauthClient(t, r.clientId);
  return client ? { client, refresh: await rotateRefresh(t, client.id) } : null;
}

export async function refreshOauth(t: Tenant, r: { refresh: string; clientId: string }) {
  const c = schema.oauthClients;
  const [row] = await t.db
    .select(pick)
    .from(c)
    .where(
      and(eq(c.id, r.clientId), eq(c.refreshHash, await hashKey(r.refresh)), isNull(c.revokedAt)),
    );
  return row ? { client: row, refresh: await rotateRefresh(t, row.id) } : null;
}

export async function revokeOauthClient(t: Tenant, id: string): Promise<boolean> {
  const c = schema.oauthClients;
  const rows = await t.db
    .update(c)
    .set({ revokedAt: new Date().toISOString(), refreshHash: null })
    .where(and(eq(c.id, id), isNull(c.revokedAt)))
    .returning({ id: c.id });
  return rows.length > 0;
}

let cached:
  | { kid: string; privateJwk: Record<string, unknown>; publicJwk: Record<string, unknown> }
  | undefined;

/** The token signing key: read once per isolate, created on the first ever call. */
export async function oauthSigningKey(t: Tenant) {
  if (cached) return cached;
  const [row] = await t.db.select().from(schema.oauthKeys).limit(1);
  if (row) cached = row;
  else {
    const fresh = await newSigningKey();
    await t.db.insert(schema.oauthKeys).values(fresh).onConflictDoNothing();
    const [won] = await t.db.select().from(schema.oauthKeys).limit(1);
    cached = won ?? fresh;
  }
  return cached;
}
