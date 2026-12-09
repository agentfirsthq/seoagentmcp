import { TUNING_DEFAULTS, Tuning } from '@seoagentmcp/contracts';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import { Hono } from 'hono';
import { z } from 'zod';

// note: values sit in D1 as plain text; encrypting them with a key kept in the same D1 would add
// nothing, and a Worker secret of the same name still wins for anyone who wants it out of the DB.
export async function withSettings(env: Env): Promise<Env> {
  const stored = await q.readSettings(q.tenant(createDb(env.DB)));
  const own = env as unknown as Record<string, unknown>;
  const fill = Object.entries(stored).filter(([name]) => !own[name]);
  return fill.length ? { ...env, ...Object.fromEntries(fill) } : env;
}

const Body = z.record(z.string(), z.string().max(20_000).nullable());
const Appearance = z.partialRecord(
  z.enum(['theme', 'accent', 'palette', 'radius', 'font', 'size']),
  z.string().regex(/^[a-z]{1,16}$/),
);

export const badServiceAccount = (raw: string) => {
  try {
    const sa = JSON.parse(raw) as { client_email?: unknown; private_key?: unknown };
    return typeof sa.client_email !== 'string' || typeof sa.private_key !== 'string';
  } catch {
    return true;
  }
};

export const settings = new Hono<{ Bindings: Env }>()
  .get('/api/settings', async (c) => {
    const stored = await q.readSettings(q.tenant(createDb(c.env.DB)));
    const env = c.env as unknown as Record<string, string | undefined>;
    return c.json({
      redirect_uri: `${new URL(c.req.url).origin}/api/auth/callback/google`,
      settings: Object.entries(q.SETTINGS).map(([name, secret]) => {
        const value = env[name];
        const from =
          stored[name] !== undefined && value === stored[name] ? 'app' : value ? 'worker' : null;
        return { name, secret, set: Boolean(value), from, ...(secret || !value ? {} : { value }) };
      }),
    });
  })
  .put('/api/settings', async (c) => {
    const body = Body.parse(await c.req.json());
    const unknown = Object.keys(body).filter((name) => !q.isSetting(name));
    if (unknown.length) return c.json({ error: 'bad_request', unknown }, 400);
    const sa = body.GSC_SERVICE_ACCOUNT?.trim();
    if (sa && badServiceAccount(sa))
      return c.json(
        { error: 'bad_request', message: 'Paste the whole service-account JSON key file.' },
        400,
      );
    await q.saveSettings(q.tenant(createDb(c.env.DB)), body);
    return c.body(null, 204);
  })
  .get('/api/appearance', async (c) => c.json(await q.readAppearance(q.tenant(createDb(c.env.DB)))))
  .put('/api/appearance', async (c) => {
    const body = Appearance.parse(await c.req.json());
    const saved = await q.saveAppearance(q.tenant(createDb(c.env.DB)), body);
    return saved ? c.body(null, 204) : c.json({ error: 'no_owner' }, 409);
  })
  .get('/api/tuning', async (c) => {
    const t = q.tenant(createDb(c.env.DB));
    const [tuning, sites] = await Promise.all([q.readTuning(t), q.listSites(t)]);
    return c.json({ tuning, defaults: TUNING_DEFAULTS, sites: sites.map((s) => s.domain) });
  })
  .put('/api/tuning', async (c) => {
    const parsed = Tuning.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: 'bad_request', issues: parsed.error.issues }, 400);
    await q.saveTuning(q.tenant(createDb(c.env.DB)), parsed.data);
    return c.body(null, 204);
  });
