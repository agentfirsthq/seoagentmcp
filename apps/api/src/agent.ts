import { createMcpHandler } from '@modelcontextprotocol/server';
import { GA4_SCOPE, tregClient } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import {
  buildServer,
  invoke,
  type SetupCtx,
  type ToolCtx,
  toolJsonSchema,
  tools,
  wire,
} from '@seoagentmcp/mcp';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import { mergeCheck, prClosed } from './loop.ts';
import { agentFromToken, resourceMetadataUrl } from './oauth.ts';
import { sandboxFor } from './sandbox.ts';
import {
  connectBing,
  connectCloudflare,
  connectCrux,
  connectGa4,
  connectGsc,
  connectUmami,
  gscProperties,
} from './sources.ts';
import { scheduleVerdict } from './verdict.ts';

// note: access tokens are checked by signature alone, so a revoked agent keeps working until its
// token expires (1 h); a denylist in KV would cut that to zero.
type Agent = { Bindings: Env; Variables: { ctx: ToolCtx } };

const auth = createMiddleware<Agent>(async (c, next) => {
  const bearer = c.req.header('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const raw = bearer ?? c.req.header('x-api-key');
  const t = q.tenant(createDb(c.env.DB));
  const base = new URL(c.req.url).origin;
  const key = !raw
    ? null
    : raw.startsWith('sk_')
      ? await q.findApiKey(t, raw)
      : await agentFromToken(c.env, base, raw);
  if (!key) {
    c.header('WWW-Authenticate', `Bearer resource_metadata="${resourceMetadataUrl(base)}"`);
    return c.json(
      { error: 'unauthorized', message: 'Sign in over OAuth or pass an API key: Bearer sk_…' },
      401,
    );
  }
  c.set('ctx', {
    t,
    key,
    version: c.env.VERSION,
    verdict: (id) => scheduleVerdict(c.env, id),
    loginLink: async () => {
      const { token, expiresAt } = await q.createTicket(t, 'login');
      return { url: `${base}/signin#${token}`, expires_at: expiresAt.toISOString() };
    },
    setup: setupFor(c.env, t, base),
    track: (call) => {
      try {
        c.env.TOOL_CALLS?.writeDataPoint({
          indexes: [call.tool],
          blobs: [call.tool, call.site ?? '', call.error ?? '', call.clientId],
          doubles: [call.ms, call.tokens, call.costUsd ?? 0],
        });
      } catch (err) {
        console.error({ tool_calls_write: call.tool, error: String(err) });
      }
    },
    ...(c.env.LOADER ? { sandbox: sandboxFor(c.env.LOADER) } : {}),
    ...(c.env.TREG_TOKEN ? { market: tregClient(c.env.TREG_TOKEN) } : {}),
  });
  await next();
});

const setupFor = (env: Env, t: q.Tenant, origin: string): SetupCtx => ({
  origin,
  connected: async (id) => {
    switch (id) {
      case 'search_console':
        return Boolean(env.GSC_SERVICE_ACCOUNT) || (await q.googleAccount(t)) !== null;
      case 'ga4':
        return (
          Boolean(env.GSC_SERVICE_ACCOUNT) ||
          Boolean((await q.googleAccount(t, GA4_SCOPE))?.scope?.includes(GA4_SCOPE))
        );
      case 'umami_cloud':
        return Boolean(env.UMAMI_URL && env.UMAMI_API_KEY);
      case 'umami':
        return Boolean(env.UMAMI_URL && env.UMAMI_USERNAME && env.UMAMI_PASSWORD);
      case 'cloudflare':
        return Boolean(env.CF_ANALYTICS_TOKEN);
      case 'bing':
        return Boolean(env.BING_WEBMASTER_API_KEY);
      case 'crux':
        return Boolean(env.CRUX_API_KEY);
      case 'market':
        return Boolean(env.TREG_TOKEN);
      case 'telegram':
        return Boolean(env.TELEGRAM_BOT_TOKEN);
    }
  },
  properties: () => gscProperties(env, t),
  addSites: (properties) => connectGsc(env, t, properties),
  link: (id) =>
    ({
      ga4: connectGa4,
      umami: connectUmami,
      cloudflare: connectCloudflare,
      bing: connectBing,
      crux: connectCrux,
    })[id](env, t),
  keyUpload: () => q.createTicket(t, 'google-key'),
});

export const agent = new Hono<Agent>();

// Clients send `initialize` on their own right after OAuth, so logging it turns the onboarding
// screen green without asking the owner to make a first call.
async function logConnect(ctx: ToolCtx, body: unknown): Promise<void> {
  type Message = { method?: string; params?: { clientInfo?: { name?: string; version?: string } } };
  const init = [body as Message | Message[] | null].flat().find((m) => m?.method === 'initialize');
  if (!init) return;
  const client = init.params?.clientInfo;
  await q.logToolCall(ctx.t, {
    clientId: ctx.key.id,
    tool: 'initialize',
    site: null,
    summary: `Connected: ${[client?.name, client?.version].filter(Boolean).join(' ') || 'unknown client'}`,
    tokens: 0,
    ms: 0,
    error: null,
    costUsd: 0,
  });
}

agent.all('/mcp', auth, async (c) => {
  if (c.req.method === 'POST')
    await logConnect(
      c.var.ctx,
      await c.req.raw
        .clone()
        .json()
        .catch(() => null),
    );
  return createMcpHandler(() => buildServer(c.var.ctx)).fetch(c.req.raw);
});

agent.get('/v1/tools', auth, (c) =>
  c.json(
    tools.map((t) => ({
      name: t.name,
      description: t.description,
      input: toolJsonSchema(t.input),
    })),
  ),
);

agent.post('/v1/tools/:name', auth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const res = await invoke(c.req.param('name'), body, c.var.ctx);
    return res ? c.json(wire(res), res.error ? 400 : 200) : c.json({ error: 'not_found' }, 404);
  } catch (err) {
    if (err instanceof z.ZodError)
      return c.json({ error: 'bad_request', issues: z.flattenError(err).fieldErrors }, 400);
    throw err;
  }
});

agent.post('/v1/merge-check', auth, async (c) => {
  const res = await mergeCheck(c.var.ctx, await c.req.json());
  return c.json(res.json, res.status);
});

agent.post('/v1/pr-closed', auth, async (c) => {
  const res = await prClosed(c.var.ctx, await c.req.json());
  return c.json(res.json, res.status);
});
