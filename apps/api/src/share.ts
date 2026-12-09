import {
  Metric,
  MetricSeries,
  PageRow,
  QueryRow,
  SharedChange,
  SharedSite,
  SharedTask,
  SharedVerdict,
  Summary,
} from '@seoagentmcp/contracts';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import { type Context, Hono } from 'hono';
import type { z } from 'zod';

type App = { Bindings: Env };

// Each list is parsed through a whitelist schema, which drops every field the widgets do not render.
const SCOPED_LISTS = {
  pages: PageRow,
  queries: QueryRow,
  changes: SharedChange,
  verdicts: SharedVerdict,
  tasks: SharedTask,
};

const openTasks = SharedTask.array().transform((tasks) => tasks.filter((t) => t.status !== 'done'));

/**
 * The only unauthenticated reads: a share token resolves to one dashboard, and every path below is
 * pinned to that dashboard's site, so a link cannot reach another site, a setting or a write.
 * `inner` is the session-gated api; it is called in process, past the session check.
 */
export const share = (inner: Hono<App>) => {
  const routes = new Hono<App>();
  const notFound = (c: Context<App>) => c.json({ error: 'not_found' }, 404);

  routes.use('/api/share/*', async (c, next) => {
    await next();
    c.header('x-robots-tag', 'noindex, nofollow');
    c.header('cache-control', 'private, no-store');
  });

  routes.get('/api/share/:token', async (c) => {
    const dash = await q.resolveShare(q.tenant(createDb(c.env.DB)), c.req.param('token'));
    return dash ? c.json(dash) : notFound(c);
  });

  routes.get('/api/share/:token/', notFound);

  routes.get('/api/share/:token/:rest{.+}', async (c) => {
    const dash = await q.resolveShare(q.tenant(createDb(c.env.DB)), c.req.param('token'));
    if (!dash) return notFound(c);
    const site = encodeURIComponent(dash.site);
    const call = (path: string) => inner.request(`/api${path}`, {}, c.env);
    const pass = async (path: string, schema: z.ZodType, wrap = false) => {
      const res = await call(path);
      if (!res.ok) return wrap ? c.json([]) : notFound(c);
      const body = await res.json();
      return c.json(schema.parse(wrap ? [body] : body));
    };
    const rest = c.req.param('rest');
    const list = Object.hasOwn(SCOPED_LISTS, rest)
      ? SCOPED_LISTS[rest as keyof typeof SCOPED_LISTS]
      : undefined;
    if (list) return pass(`/${rest}?site=${site}`, rest === 'tasks' ? openTasks : list.array());
    if (rest === 'sites') return pass(`/sites/${site}`, SharedSite.array(), true);
    if (rest === 'summaries') return pass(`/sites/${site}/summary`, Summary.array(), true);
    const metric = rest.match(/^sites\/([^/]+)\/series\/([a-z]+)$/);
    if (metric?.[1] === dash.site && Metric.safeParse(metric[2]).success)
      return pass(`/${rest}`, MetricSeries);
    return notFound(c);
  });

  return routes;
};
