import { signJwt, verifyJwt } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import { type Context, Hono } from 'hono';
import { z } from 'zod';

// OAuth 2.1 authorization server for MCP clients: discovery, dynamic client registration, PKCE code
// and refresh grants. The consent page itself is the web route /oauth/authorize.
type Oauth = { Bindings: Env };

const SCOPES = ['read', 'write'] as const;
const TOKEN_TTL_SEC = 3600;

const origin = (c: Context) => new URL(c.req.url).origin;
const tenantOf = (env: Env) => q.tenant(createDb(env.DB));
export const resourceMetadataUrl = (base: string) => `${base}/.well-known/oauth-protected-resource`;

/** The agent behind a valid access token, in the same shape as an API key. */
export async function agentFromToken(env: Env, base: string, token: string) {
  const key = await q.oauthSigningKey(tenantOf(env));
  const claims = await verifyJwt(key.publicJwk, token, {
    aud: `${base}/mcp`,
    iss: base,
    nowSec: Math.floor(Date.now() / 1000),
  });
  if (!claims) return null;
  return {
    id: String(claims.sub),
    name: String(claims.client_name ?? 'agent'),
    sites: (claims.sites as string[] | null | undefined) ?? null,
    scopes: String(claims.scope ?? '')
      .split(' ')
      .filter(Boolean),
  } satisfies q.ApiKey;
}

export const oauth = new Hono<Oauth>();

const protectedResource = (c: Context) =>
  c.json({
    resource: `${origin(c)}/mcp`,
    authorization_servers: [origin(c)],
    scopes_supported: SCOPES,
    bearer_methods_supported: ['header'],
  });
oauth.get('/.well-known/oauth-protected-resource', protectedResource);
oauth.get('/.well-known/oauth-protected-resource/mcp', protectedResource);

oauth.get('/.well-known/oauth-authorization-server', (c) => {
  const base = origin(c);
  return c.json({
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    jwks_uri: `${base}/.well-known/jwks.json`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: SCOPES,
  });
});

oauth.get('/.well-known/jwks.json', async (c) => {
  const key = await q.oauthSigningKey(tenantOf(c.env));
  return c.json({ keys: [key.publicJwk] });
});

const RedirectUri = z.url().refine((u) => {
  const { protocol, hostname } = new URL(u);
  return (
    protocol === 'https:' ||
    ['localhost', '127.0.0.1', '[::1]'].includes(hostname) ||
    !protocol.startsWith('http')
  );
}, 'redirect_uri must be https, a loopback address or an app scheme');

const Registration = z.object({
  client_name: z.string().trim().min(1).max(80).default('MCP client'),
  redirect_uris: z.array(RedirectUri).min(1).max(10),
});

oauth.post('/oauth/register', async (c) => {
  const body = Registration.safeParse(await c.req.json().catch(() => null));
  if (!body.success)
    return c.json(
      { error: 'invalid_client_metadata', error_description: body.error.issues[0]?.message },
      400,
    );
  const client = await q.registerOauthClient(tenantOf(c.env), {
    name: body.data.client_name,
    redirectUris: body.data.redirect_uris,
  });
  return c.json(
    {
      client_id: client.id,
      client_name: client.name,
      redirect_uris: client.redirectUris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
    201,
  );
});

oauth.post('/oauth/token', async (c) => {
  const form = Object.fromEntries(new URLSearchParams(await c.req.text()));
  const t = tenantOf(c.env);
  const clientId = form.client_id ?? '';
  const grant =
    form.grant_type === 'authorization_code'
      ? await q.redeemOauthCode(t, {
          code: form.code ?? '',
          clientId,
          redirectUri: form.redirect_uri ?? '',
          verifier: form.code_verifier ?? '',
        })
      : form.grant_type === 'refresh_token'
        ? await q.refreshOauth(t, { refresh: form.refresh_token ?? '', clientId })
        : undefined;
  if (grant === undefined) return c.json({ error: 'unsupported_grant_type' }, 400);
  if (!grant) return c.json({ error: 'invalid_grant' }, 400);
  const base = origin(c);
  const key = await q.oauthSigningKey(t);
  const now = Math.floor(Date.now() / 1000);
  const scope = grant.client.scopes.join(' ');
  const access = await signJwt(key.privateJwk, key.kid, {
    iss: base,
    aud: `${base}/mcp`,
    sub: grant.client.id,
    client_name: grant.client.name,
    scope,
    sites: grant.client.sites,
    iat: now,
    exp: now + TOKEN_TTL_SEC,
  });
  c.header('Cache-Control', 'no-store');
  return c.json({
    access_token: access,
    token_type: 'Bearer',
    expires_in: TOKEN_TTL_SEC,
    refresh_token: grant.refresh,
    scope,
  });
});

oauth.get('/api/oauth/clients/:id', async (c) => {
  const client = await q.getOauthClient(tenantOf(c.env), c.req.param('id'));
  return client
    ? c.json({ id: client.id, name: client.name, redirect_uris: client.redirectUris })
    : c.json({ error: 'not_found' }, 404);
});

const Approval = z.object({
  client_id: z.string(),
  redirect_uri: z.string(),
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.literal('S256'),
  access: z.enum(['read', 'write']),
  sites: z.array(z.string()).min(1).nullable(),
  state: z.string().optional(),
});

/** The owner allowed the agent: returns where to send the browser, with a one-time code. */
oauth.post('/api/oauth/approve', async (c) => {
  const a = Approval.parse(await c.req.json());
  const t = tenantOf(c.env);
  const client = await q.getOauthClient(t, a.client_id);
  if (!client?.redirectUris.includes(a.redirect_uri))
    return c.json({ error: 'invalid_client' }, 400);
  const known = new Set((await q.listSites(t)).map((s) => s.domain));
  if (a.sites && !a.sites.every((s) => known.has(s)))
    return c.json({ error: 'site_not_found' }, 400);
  const code = await q.approveOauthClient(t, {
    clientId: client.id,
    redirectUri: a.redirect_uri,
    challenge: a.code_challenge,
    scopes: a.access === 'write' ? ['read', 'write'] : ['read'],
    sites: a.sites,
  });
  const to = new URL(a.redirect_uri);
  to.searchParams.set('code', code);
  if (a.state) to.searchParams.set('state', a.state);
  to.searchParams.set('iss', origin(c));
  return c.json({ redirect: to.toString() });
});
