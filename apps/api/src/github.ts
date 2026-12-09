import {
  appBotLogin,
  installationToken,
  isPublicHttpsUrl,
  readText,
  repoClient,
  verifySignature,
} from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import { Hono } from 'hono';
import { z } from 'zod';
import { scheduleVerdict } from './verdict.ts';

const MAX_BODY = 2_000_000;

/** Fetcher-bound client for one installation, or null while the app id or key is not set. */
const repoFor = (env: Env) => async (installation: number, repo: string) => {
  if (!env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY) return null;
  const app = { appId: env.GITHUB_APP_ID, privateKey: env.GITHUB_APP_PRIVATE_KEY };
  const token = await installationToken(app, installation);
  return repoClient(fetch, token, repo, await appBotLogin(app));
};

/**
 * Public: GitHub cannot hold a session, so the request is trusted only through the HMAC of its
 * body. Without a configured secret every delivery is refused.
 */
export const githubWebhook = new Hono<{ Bindings: Env }>().post(
  '/api/github/webhook',
  async (c) => {
    if (!c.env.GITHUB_WEBHOOK_SECRET) return c.json({ error: 'not_configured' }, 503);
    const body = await readText(
      new Response(c.req.raw.body, { headers: c.req.raw.headers }),
      MAX_BODY,
    );
    if (body === null) return c.json({ error: 'too_large' }, 413);
    if (
      !(await verifySignature(
        c.env.GITHUB_WEBHOOK_SECRET,
        body,
        c.req.header('x-hub-signature-256'),
      ))
    )
      return c.json({ error: 'bad_signature' }, 401);
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return c.json({ error: 'bad_json' }, 400);
    }
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload))
      return c.json({ error: 'bad_json' }, 400);
    const t = q.tenant(createDb(c.env.DB));
    // note: GitHub gives a delivery 10 s; the preview diff runs after the 202, so a failed review is only logged.
    const result = await q.handleGithubEvent(
      t,
      c.req.header('x-github-event') ?? '',
      payload as never,
      { repoFor: repoFor(c.env), defer: (work) => c.executionCtx.waitUntil(work) },
    );
    const change = result.change;
    if (change?.created && change.rep === change.id) await scheduleVerdict(c.env, change.id);
    return c.json({ handled: result.handled }, result.queued ? 202 : 200);
  },
);

const Connect = z.object({
  domain: z.string().min(1),
  repo: z
    .string()
    .transform(q.normalizeRepo)
    .pipe(z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'Use owner/name')),
  preview_url: z
    .string()
    .max(300)
    .refine((v) => isPublicHttpsUrl(v.replace(/\{(?:pr|sha|branch)\}/g, 'x1')), {
      message: 'Use a public https address without a port or credentials',
    })
    .optional(),
  roots: z.array(z.string().min(1).max(100)).max(20).optional(),
});

export async function connectGithubRepo(env: Env, body: unknown) {
  const b = Connect.parse(body);
  const saved = await q.connectRepo(q.tenant(createDb(env.DB)), b.domain, {
    github: b.repo,
    ...(b.preview_url ? { previewUrl: b.preview_url } : {}),
    ...(b.roots ? { roots: b.roots } : {}),
  });
  return saved ? { repo: b.repo } : null;
}
