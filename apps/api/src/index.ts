import {
  Dashboard,
  IMPORT_FORMAT,
  IMPORT_MAX_BYTES,
  Metric,
  Range,
  SiteImport,
  siteImportJsonSchema,
} from '@seoagentmcp/contracts';
import { SourceError } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import { sql } from 'drizzle-orm';
import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { agent } from './agent.ts';
import { createAuth } from './auth.ts';
import { Backfill, type CollectMsg, queue, scheduled } from './collect.ts';
import { connectGithubRepo, githubWebhook } from './github.ts';
import { loop } from './loop.ts';
import { notifications, unsubscribe } from './notify.ts';
import { oauth } from './oauth.ts';
import { settings, withSettings } from './settings.ts';
import { setup } from './setup.ts';
import { share } from './share.ts';
import {
  backfill,
  connectBing,
  connectCloudflare,
  connectCrux,
  connectGa4,
  connectGsc,
  connectUmami,
  gscProperties,
} from './sources.ts';
import { scheduleVerdict, Verdict } from './verdict.ts';

export { Backfill, Verdict };

type App = { Bindings: Env };

const read = <T>(c: Context<App>, run: (t: q.Tenant) => Promise<T>) =>
  run(q.tenant(createDb(c.env.DB)));

const rangeOf = (c: Context<App>): Range | undefined => {
  const { days, from, to } = c.req.query();
  if (days) return Range.parse({ days: Number(days) });
  return from || to ? Range.parse({ from, to }) : undefined;
};

const found = async (c: Context<App>, value: Promise<object | null>) => {
  const v = await value;
  return v === null ? c.json({ error: 'not_found' }, 404) : c.json(v);
};

export const app = new Hono<App>().basePath('/api');

const requestIds = new WeakMap<Request, string>();
const requestId = (req: Request) => {
  let id = requestIds.get(req);
  if (!id) {
    id = req.headers.get('cf-ray') ?? crypto.randomUUID();
    requestIds.set(req, id);
  }
  return id;
};

const onError = (err: Error, c: Context<App>) => {
  if (err instanceof z.ZodError || err instanceof SyntaxError)
    return c.json({ error: 'bad_request' }, 400);
  if (err instanceof SourceError && !err.retryable)
    return c.json({ error: 'gsc_unavailable', message: err.message }, 409);
  const request_id = requestId(c.req.raw);
  console.error({
    request_id,
    method: c.req.method,
    path: c.req.path,
    error: err.message,
    stack: err.stack,
  });
  return c.json({ error: 'internal', request_id }, 500);
};

app.onError(onError);

app.get('/health', async (c) => {
  const db = await createDb(c.env.DB)
    .run(sql`select 1`)
    .then(() => 'ok' as const)
    .catch((err) => {
      console.error('health: db check failed', err);
      return 'down' as const;
    });
  return c.json({ ok: db === 'ok', version: c.env.VERSION, db }, db === 'ok' ? 200 : 503);
});

app.get('/sites', async (c) => c.json(await read(c, (t) => q.listSites(t))));
app.get('/sites/:domain', (c) =>
  found(
    c,
    read(c, (t) => q.getSite(t, c.req.param('domain'))),
  ),
);
app.post('/sites/:domain/status', async (c) => {
  const { paused } = z.object({ paused: z.boolean() }).parse(await c.req.json());
  return found(
    c,
    read(c, (t) => q.setSiteStatus(t, c.req.param('domain'), paused ? 'paused' : 'active')),
  );
});
app.get('/summaries', async (c) =>
  c.json(await read(c, (t) => q.listSummaries(t, undefined, rangeOf(c)))),
);
app.get('/sites/:domain/summary', (c) =>
  found(
    c,
    read(c, (t) => q.getSummaryDetail(t, c.req.param('domain'))),
  ),
);
app.get('/sites/:domain/series/:metric', (c) => {
  const metric = Metric.parse(c.req.param('metric'));
  return found(
    c,
    read(c, (t) => q.getSeries(t, c.req.param('domain'), metric, rangeOf(c))),
  );
});
app.get('/tasks/:id', (c) =>
  found(
    c,
    read(c, (t) => q.getTask(t, c.req.param('id'))),
  ),
);

app.get('/agents', async (c) => c.json(await read(c, (t) => q.listAgents(t))));
app.get('/tool-calls', async (c) =>
  c.json(await read(c, (t) => q.listToolCalls(t, { client: c.req.query('client') }))),
);
app.get('/budget', async (c) =>
  c.json(await read(c, (t) => q.getBudget(t, new Date().toISOString().slice(0, 10)))),
);
app.get('/dashboards', async (c) => c.json(await read(c, (t) => q.listDashboards(t))));
app.get('/dashboards/:id', (c) =>
  found(
    c,
    read(c, (t) => q.getDashboard(t, c.req.param('id'))),
  ),
);
app.put('/dashboards/:id', async (c) => {
  const d = Dashboard.parse({ ...(await c.req.json()), id: c.req.param('id') });
  return (await read(c, (t) => q.saveDashboard(t, d)))
    ? c.json(d)
    : c.json({ error: 'unknown_site' }, 400);
});
app.delete('/dashboards/:id', async (c) =>
  (await read(c, (t) => q.deleteDashboard(t, c.req.param('id'))))
    ? c.body(null, 204)
    : c.json({ error: 'not_found' }, 404),
);
const NewShare = z.object({
  days: z.union([z.literal(7), z.literal(30), z.literal(90), z.null()]).default(30),
});
app.get('/dashboards/:id/shares', async (c) =>
  c.json(await read(c, (t) => q.listShares(t, c.req.param('id')))),
);
app.post('/dashboards/:id/shares', async (c) => {
  const { days } = NewShare.parse(await c.req.json().catch(() => ({})));
  const made = await read(c, (t) => q.createShare(t, c.req.param('id'), days));
  if (made === 'not_found') return c.json({ error: 'not_found' }, 404);
  if (made === 'all_sites') return c.json({ error: 'all_sites' }, 400);
  return c.json(made, 201);
});
app.delete('/dashboards/:id/shares/:shareId', async (c) =>
  (await read(c, (t) => q.revokeShare(t, c.req.param('id'), c.req.param('shareId'))))
    ? c.body(null, 204)
    : c.json({ error: 'not_found' }, 404),
);
const NewKey = z.object({
  name: z.string().trim().min(1).max(60),
  sites: z.array(z.string().min(3)).min(1).nullable().default(null),
  write: z.boolean().default(false),
});
app.post('/keys', async (c) => {
  const { write, ...body } = NewKey.parse(await c.req.json());
  const scopes = write ? ['read', 'write'] : ['read'];
  return c.json(await read(c, (t) => q.createApiKey(t, { ...body, scopes })), 201);
});
app.delete('/keys/:id', async (c) =>
  (await read(
    c,
    async (t) =>
      (await q.revokeApiKey(t, c.req.param('id'))) ||
      (await q.revokeOauthClient(t, c.req.param('id'))),
  ))
    ? c.body(null, 204)
    : c.json({ error: 'not_found' }, 404),
);

app.post('/sources/:id/backfill', async (c) => {
  const id = c.req.param('id');
  const [source] = await read(c, (t) => q.listSources(t, undefined, [id]));
  if (!source) return c.json({ error: 'not_found' }, 404);
  return c.json({ workflow: await backfill(c.env, id) }, 202);
});

app.post('/umami/connect', async (c) => c.json(await read(c, (t) => connectUmami(c.env, t)), 201));
app.post('/cloudflare/connect', async (c) =>
  c.json(await read(c, (t) => connectCloudflare(c.env, t)), 201),
);
app.post('/ga4/connect', async (c) => c.json(await read(c, (t) => connectGa4(c.env, t)), 201));
app.post('/bing/connect', async (c) => c.json(await read(c, (t) => connectBing(c.env, t)), 201));
app.post('/crux/connect', async (c) => c.json(await read(c, (t) => connectCrux(c.env, t)), 201));
app.post('/github/connect', async (c) => {
  const saved = await connectGithubRepo(c.env, await c.req.json());
  return saved ? c.json(saved, 201) : c.json({ error: 'not_found' }, 404);
});
app.get('/gsc/properties', async (c) => c.json(await read(c, (t) => gscProperties(c.env, t))));

const Connect = z.object({ properties: z.array(z.string().min(1)).min(1).max(50) });
app.post('/gsc/connect', async (c) => {
  const { properties } = Connect.parse(await c.req.json());
  const sources = await read(c, (t) => connectGsc(c.env, t, properties));
  return sources ? c.json({ sources }, 201) : c.json({ error: 'unknown_property' }, 400);
});

app.get('/import/schema.json', (c) => c.json(siteImportJsonSchema()));

app.post('/sites/:domain/import', async (c) => {
  const text = await c.req.text();
  if (new TextEncoder().encode(text).length > IMPORT_MAX_BYTES)
    return c.json({ error: 'too_large', max_bytes: IMPORT_MAX_BYTES }, 413);
  const body: unknown = JSON.parse(text);
  const format = (body as { format?: unknown } | null)?.format;
  if (format !== IMPORT_FORMAT)
    return c.json({ error: 'unsupported_format', expected: IMPORT_FORMAT }, 400);
  const parsed = SiteImport.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return c.json({ error: 'bad_request', issues }, 400);
  }
  if (parsed.data.site !== c.req.param('domain'))
    return c.json(
      { error: 'bad_request', issues: [{ path: 'site', message: 'not the URL site' }] },
      400,
    );
  const dryRun = c.req.query('dry_run') !== 'false';
  const agent = c.req.query('agent') ?? 'api';
  const report = await read(c, (t) => q.importSiteData(t, parsed.data, { dryRun, agent }));
  if (!report) return c.json({ error: 'site_not_found' }, 404);
  for (const id of report.verdict_change_ids) await scheduleVerdict(c.env, id);
  return c.json(report);
});

app.get('/sites/:domain/page', (c) =>
  found(
    c,
    read(c, async (t) => {
      const [domain, path] = [c.req.param('domain'), c.req.query('path') ?? ''];
      const [page, ai, extra, aio, answers] = await Promise.all([
        q.getPage(t, domain, path),
        q.getPageAi(t, domain, path),
        q.getPageSources(t, domain, path),
        q.getPageAio(t, domain, path),
        q.getPageAiAnswers(t, domain, path, new Date().toISOString().slice(0, 10)),
      ]);
      return page && { ...page, ...ai, ...extra, ai_overview: aio, ai_answers: answers };
    }),
  ),
);

app.get('/sites/:domain/ai-answers', (c) =>
  found(
    c,
    read(c, async (t) => {
      const domain = c.req.param('domain');
      const [visibility, cited_pages, ai_visits] = await Promise.all([
        q.getAiVisibility(t, domain, new Date().toISOString().slice(0, 10)),
        q.getAiCitedPages(t, domain),
        q.getAiVisits(t, domain),
      ]);
      return (
        visibility && { site: domain, ...visibility, cited_pages: cited_pages ?? [], ai_visits }
      );
    }),
  ),
);

app.get('/sites/:domain/ai-answers/:prompt', (c) =>
  found(
    c,
    read(c, (t) => q.getAiPromptRuns(t, c.req.param('domain'), c.req.param('prompt'))),
  ),
);

const lists: Record<string, (t: q.Tenant, domain?: string, range?: Range) => Promise<object[]>> = {
  pages: q.getPages,
  queries: q.getQueries,
  changes: q.listChanges,
  'rival-pages': (t, domain) => q.listRivalPages(t, domain),
  'rival-reads': (t, domain) => q.listRivalReads(t, domain),
  verdicts: q.listVerdicts,
  tasks: (t, domain) => q.listTasks(t, domain),
  alerts: q.listAlerts,
  opportunities: q.listOpportunities,
};
for (const [name, list] of Object.entries(lists)) {
  app.get(`/${name}`, async (c) =>
    c.json(await read(c, (t) => list(t, c.req.query('site'), rangeOf(c)))),
  );
}

const origin = (c: Context<App>) => new URL(c.req.url).origin;

export const http = new Hono<App>()
  .use('*', async (c, next) => {
    await next();
    const id = requestId(c.req.raw);
    try {
      c.res.headers.set('x-request-id', id);
    } catch {
      // Response.redirect() and fetched responses carry immutable headers.
      c.res = new Response(c.res.body, c.res);
      c.res.headers.set('x-request-id', id);
    }
  })
  .use('*', async (c, next) => {
    if (c.req.path !== '/api/health') c.env = await withSettings(c.env).catch(() => c.env);
    await next();
  })
  .on(['GET', 'POST'], '/api/auth/*', async (c) =>
    (await createAuth(c.env, origin(c))).handler(c.req.raw),
  )
  .route('/', unsubscribe)
  .route('/', githubWebhook)
  .route('/', setup)
  .route('/', share(app))
  .use('/api/*', async (c, next) => {
    if (c.req.path === '/api/health') return next();
    const auth = await createAuth(c.env, origin(c));
    const session = await auth.api.getSession({
      headers: c.req.raw.headers,
    });
    return session ? next() : c.json({ error: 'unauthorized' }, 401);
  })
  .route('/', oauth)
  .route('/', agent)
  .route('/', notifications)
  .route('/', loop)
  .route('/', settings)
  .route('/', app);

http.onError(onError);

export default { fetch: http.fetch, queue, scheduled } satisfies ExportedHandler<Env, CollectMsg>;
