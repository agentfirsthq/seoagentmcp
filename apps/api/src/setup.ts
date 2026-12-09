import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import { Hono } from 'hono';
import { claimOpen } from './owner-access.ts';

export const setup = new Hono<{ Bindings: Env }>().get('/api/setup', async (c) => {
  const ways = await q.signInWays(q.tenant(createDb(c.env.DB)));
  const open = ways === null;
  return c.json({
    open,
    ready: open && claimOpen(c.env, c.req.url),
    password: ways?.password ?? false,
    google: Boolean(ways?.google && c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET),
  });
});
