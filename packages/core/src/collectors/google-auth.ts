// Service account sign-in without googleapis: an RS256 JWT signed with WebCrypto, exchanged for an
// access token at Google's token endpoint. Tokens are cached per account until a minute before expiry.
import { b64url } from '../jwt.ts';
import { SourceError } from './gsc.ts';

export type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

export const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
export const GA4_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const TOKEN_URI = 'https://oauth2.googleapis.com/token';

const cache = new Map<string, { token: string; until: number }>();

async function signingKey(pem: string) {
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) =>
    c.charCodeAt(0),
  );
  return crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

export async function serviceAccountJwt(sa: ServiceAccount, scope: string, nowSec: number) {
  const aud = sa.token_uri ?? TOKEN_URI;
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({ iss: sa.client_email, scope, aud, iat: nowSec, exp: nowSec + 3600 }),
  );
  const input = `${head}.${claims}`;
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    await signingKey(sa.private_key),
    new TextEncoder().encode(input),
  );
  return `${input}.${b64url(new Uint8Array(sig))}`;
}

export async function googleAccessToken(
  sa: ServiceAccount,
  scope = GSC_SCOPE,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const id = `${sa.client_email} ${scope}`;
  const hit = cache.get(id);
  if (hit && hit.until > Date.now()) return hit.token;
  const assertion = await serviceAccountJwt(sa, scope, Math.floor(Date.now() / 1000));
  const res = await fetcher(sa.token_uri ?? TOKEN_URI, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!res.ok || !body.access_token)
    throw new SourceError(
      `Google token ${res.status}: ${body.error_description ?? ''}`.trim(),
      res.status,
      res.status === 429 || res.status >= 500,
    );
  cache.set(id, {
    token: body.access_token,
    until: Date.now() + ((body.expires_in ?? 3600) - 60) * 1000,
  });
  return body.access_token;
}
