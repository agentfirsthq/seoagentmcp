import api, { http } from '@seoagentmcp/api';
import handler, { createServerEntry } from '@tanstack/react-start/server-entry';

export { Backfill, Verdict } from '@seoagentmcp/api';

// Everything the api owns goes to its Hono app in the same Worker; the rest is the app.
const API = /^\/(api\/|mcp(\/|$)|v1\/|\.well-known\/(oauth-|jwks)|oauth\/(token|register)$)/;

const web = createServerEntry({ fetch: (request) => handler.fetch(request) });

// A read-only link must never be indexed, cached by a shared cache or leak its token as a referrer.
const SHARED = /^\/s\//;
async function page(request: Request) {
  const res = await web.fetch(request);
  if (!SHARED.test(new URL(request.url).pathname)) return res;
  const out = new Response(res.body, res);
  out.headers.set('x-robots-tag', 'noindex, nofollow');
  out.headers.set('cache-control', 'private, no-store');
  out.headers.set('referrer-policy', 'no-referrer');
  return out;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return API.test(new URL(request.url).pathname) ? http.fetch(request, env, ctx) : page(request);
  },
  queue: api.queue,
  scheduled: api.scheduled,
};
