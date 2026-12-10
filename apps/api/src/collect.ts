import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import {
  addDays,
  backfillPlan,
  bingClient,
  bingKey,
  cloudflareClient,
  cloudflareToken,
  cruxClient,
  cruxKey,
  dailyDays,
  fetchSearchUpdates,
  GA4_SCOPE,
  GSC_LAG_DAYS,
  GSC_SCOPE,
  ga4Day,
  googleAccessToken,
  parseWebsiteId,
  type ServiceAccount,
  SourceError,
  SPIKE_CAUSE,
  searchAnalytics,
  spikeText,
  tregClient,
  umamiClient,
  umamiConfig,
  umamiDay,
} from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { createDb } from '@seoagentmcp/db';
import { explain } from '@seoagentmcp/explain';
import { createAuth } from './auth.ts';
import { notify } from './notify.ts';
import { withSettings } from './settings.ts';
import { scheduleVerdict } from './verdict.ts';

/**
 * `fresh` days are read with `dataState: all` and stored as not final, plus the 48-hour slice;
 * `index` runs the daily URL Inspection and sitemaps check instead of days.
 */
export type CollectMsg = { sourceId: string; days: string[]; fresh?: boolean; index?: boolean };

const tenantOf = (env: Env) => q.tenant(createDb(env.DB));
const today = () => new Date().toISOString().slice(0, 10);

/**
 * A service account wins when set; otherwise the owner's Google sign-in, whose offline token
 * better-auth refreshes and stores.
 */
export async function gscToken(env: Env, t: q.Tenant) {
  if (env.GSC_SERVICE_ACCOUNT)
    return googleAccessToken(JSON.parse(env.GSC_SERVICE_ACCOUNT) as ServiceAccount);
  const account = await q.googleAccount(t, GSC_SCOPE);
  if (!account)
    throw new SourceError(
      'Search Console is not connected: sign in with Google, or add a service account in Settings → Connections',
      401,
      false,
    );
  return ownerToken(env, account);
}

export async function ga4Token(env: Env, t: q.Tenant) {
  if (env.GSC_SERVICE_ACCOUNT)
    return googleAccessToken(JSON.parse(env.GSC_SERVICE_ACCOUNT) as ServiceAccount, GA4_SCOPE);
  const account = await q.googleAccount(t, GA4_SCOPE);
  if (!account?.scope?.includes(GA4_SCOPE))
    throw new SourceError(
      'Google Analytics is not connected: grant access on the Connect Google Analytics page',
      401,
      false,
    );
  return ownerToken(env, account);
}

async function ownerToken(env: Env, account: { id: string; userId: string }) {
  // note: better-auth reports a network failure like a revoked grant, so both mark the source
  // revoked until the next sign-in; tell them apart once it exposes the refresh error.
  const res = await (await createAuth(env)).api
    .getAccessToken({ body: { accountId: account.id, userId: account.userId } })
    .catch(() => null);
  if (!res?.accessToken)
    throw new SourceError(
      'Google access expired or was revoked: sign in with Google again',
      401,
      false,
    );
  return res.accessToken;
}

/** Runs one collection of a source. A fatal source error marks the source before it is rethrown. */
async function withSource(
  env: Env,
  sourceId: string,
  run: (t: q.Tenant, source: q.Source) => Promise<number>,
) {
  const t = tenantOf(env);
  const [source] = await q.listSources(t, undefined, [sourceId]);
  if (!source) return 0;
  try {
    const rows = await run(t, source);
    await q.updateSource(t, source.id, {
      lastError: null,
      lastSuccessAt: new Date().toISOString(),
    });
    return rows;
  } catch (err) {
    if (err instanceof SourceError && !err.retryable)
      await q.updateSource(t, source.id, {
        status: err.status === 401 || err.status === 403 ? 'revoked' : 'broken',
        lastError: err.message,
      });
    throw err;
  }
}

const umamiFor = (env: Env, externalId: string) => {
  const { instance, websiteId } = parseWebsiteId(externalId);
  return {
    websiteId,
    client: umamiClient(umamiConfig(env as unknown as Record<string, unknown>, instance)),
  };
};

const gsc = (source: q.Source) => ({ ...source, property: source.externalId ?? '' });

/** GA4 keeps processing a day for up to 48 hours, so its final day is two days back. */
const LAG_DAYS: Record<string, number> = {
  gsc: GSC_LAG_DAYS,
  ga4: 2,
  umami: 1,
  cloudflare: 1,
  bing: 1,
  crux: 1,
};
/**
 * Cloudflare keeps 31 days of request analytics, so its backfill stops at the recent 28. Bing
 * returns its whole history on every call and CrUX has no history, so each is one step.
 */
const HISTORY_MONTHS: Record<string, number> = { cloudflare: 0, bing: 0, crux: 0 };

export const cloudflareFor = (env: Env) =>
  cloudflareClient(cloudflareToken(env as unknown as Record<string, unknown>));

const collectDays = (env: Env, sourceId: string, days: string[], fresh = false) =>
  withSource(env, sourceId, async (t, source) => {
    let rows = 0;
    if (source.kind === 'bing') {
      const client = bingClient(bingKey(env as unknown as Record<string, unknown>));
      const site = source.externalId ?? '';
      const [stats, crawl] = await Promise.all([client.stats(site), client.crawl(site)]);
      return (await q.collectBing(t, source, { stats, crawl }, days)).rows;
    }
    if (source.kind === 'crux') {
      const client = cruxClient(cruxKey(env as unknown as Record<string, unknown>));
      return (await q.collectCrux(t, source, client, today(), days)).rows;
    }
    if (source.kind === 'cloudflare') {
      const client = cloudflareFor(env);
      for (const day of days)
        rows += (
          await q.collectCrawlerDay(
            t,
            source,
            day,
            await client.crawlerDay(source.externalId ?? '', day),
          )
        ).rows;
      return rows;
    }
    if (source.kind === 'ga4') {
      const token = await ga4Token(env, t);
      for (const day of days)
        rows += (
          await q.collectAnalyticsDay(
            t,
            source,
            day,
            await ga4Day(token, source.externalId ?? '', day),
          )
        ).rows;
      return rows;
    }
    if (source.kind === 'umami') {
      const { websiteId, client } = umamiFor(env, source.externalId ?? '');
      for (const day of days)
        rows += (
          await q.collectAnalyticsDay(t, source, day, await umamiDay(client, websiteId, day))
        ).rows;
      return rows;
    }
    const token = await gscToken(env, t);
    const { property } = gsc(source);
    const dataState = fresh ? 'all' : 'final';
    const last = days.at(-1);
    if (!fresh && last)
      rows += (
        await q.fillGoogleAi(t, source, last, (from, to) =>
          searchAnalytics(token, property, from, { to }),
        )
      ).rows;
    for (const day of days)
      rows += (
        await q.collectGscDay(
          t,
          source,
          day,
          searchAnalytics(token, property, day, { dataState }),
          { fresh },
        )
      ).rows;
    if (fresh) {
      const hours = searchAnalytics(token, property, addDays(today(), -2), {
        to: today(),
        dataState: 'hourly_all',
      });
      rows += (await q.collectGscHours(t, source, hours)).rows;
    }
    return rows;
  });

const collectIndex = (env: Env, sourceId: string) =>
  withSource(env, sourceId, async (t, source) => {
    const r = await q.collectIndex(t, gsc(source), await gscToken(env, t));
    return r.inspected + r.sitemaps;
  });

export async function queue(batch: MessageBatch<CollectMsg>, workerEnv: Env) {
  const env = await withSettings(workerEnv);
  for (const msg of batch.messages) {
    try {
      const { sourceId, days, fresh, index } = msg.body;
      await (index ? collectIndex(env, sourceId) : collectDays(env, sourceId, days, fresh));
      msg.ack();
    } catch (err) {
      console.error('collect', msg.body.sourceId, err);
      if (err instanceof SourceError && !err.retryable) msg.ack();
      else msg.retry({ delaySeconds: (err instanceof SourceError && err.retryAfterSec) || 60 });
    }
  }
}

/**
 * Explains the drop alerts written this week and stores each one's most likely cause;
 * alerts without a clear cause get 'No single cause found' so they are not re-explained daily.
 */
async function explainAlertCauses(t: q.Tenant, scheduledTime: number): Promise<void> {
  const since = addDays(new Date(scheduledTime).toISOString().slice(0, 10), -2);
  for (const a of await q.dropAlertsWithoutCause(t, since)) {
    const r = await explain(t, {
      site: a.domain,
      path: a.path,
      after: { from: addDays(a.last, -6), to: a.last },
      before: { from: addDays(a.last, -13), to: addDays(a.last, -7) },
    });
    const first = r.causes[0];
    await q.saveAlertCause(
      t,
      a.id,
      first ? first.title : r.spike ? `${SPIKE_CAUSE} ${spikeText(r.spike)}` : q.NO_CAUSE,
    );
  }
}

/**
 * Hourly: AI answers from the paid provider (with a treg.to token), fresh GSC rows for yesterday and today; final days of every source and the GSC index
 * check once a day at 06 UTC,
 * and at 07 UTC the important pages are watched for edits, the task board is rebuilt from them,
 * shipped new pages get link tasks, weekly click drops become alerts, each one gets its likely
 * cause and the Google Search status feed is saved.
 */
export async function scheduled(controller: ScheduledController, workerEnv: Env) {
  const env = await withSettings(workerEnv);
  const t = tenantOf(env);
  const at = new Date(controller.scheduledTime);
  if (at.getUTCHours() === 7) await dailyPass(env, t, at);
  await logged('notify', notify(env, at));
  if (env.TREG_TOKEN)
    await logged('ai provider', q.runAiProvider(t, tregClient(env.TREG_TOKEN), at));
  await queueCollections(env, t, at);
}

const logged = (label: string, run: Promise<unknown>) =>
  run.catch((err) => console.error(label, err));

async function dailyPass(env: Env, t: q.Tenant, at: Date) {
  const verdictsFor = async (changes: { id: string; rep: string }[]) => {
    for (const c of changes) if (c.rep === c.id) await scheduleVerdict(env, c.id);
  };
  await logged(
    'page watch',
    q.watchPages(t).then((list) => verdictsFor(list.filter((c) => c.created))),
  );
  await logged('own sitemaps', q.watchOwnSitemaps(t).then(verdictsFor));
  if (at.getUTCDay() === 1) await logged('rival pages', q.collectRivals(t));
  await logged('launch radar', q.collectLaunchSignals(t));
  await logged('backlinks', q.checkBacklinks(t));
  await logged('drop alerts', q.writeDropAlerts(t));
  await logged('alert causes', explainAlertCauses(t, at.getTime()));
  await q.refreshTasks(t);
  await q.linkNewPages(t);
  await q.checkNewPageLinks(t);
  await logged(
    'search updates',
    fetchSearchUpdates().then((list) => q.saveSearchUpdates(t, list)),
  );
}

async function queueCollections(env: Env, t: q.Tenant, at: Date) {
  const finalRun = at.getUTCHours() === 6;
  const now = today();
  for (const s of await q.listSources(t, Object.keys(LAG_DAYS))) {
    if (s.status !== 'ok' || s.siteStatus === 'paused') continue;
    if (s.kind === 'crux') {
      if (finalRun && at.getUTCDay() === 1) await env.COLLECT.send({ sourceId: s.id, days: [now] });
      continue;
    }
    const isGsc = s.kind === 'gsc';
    if (isGsc)
      await env.COLLECT.send({ sourceId: s.id, days: [addDays(now, -1), now], fresh: true });
    if (!finalRun) continue;
    const last = [...(await q.collectedDays(t, s.id, s.kind))].sort().at(-1) ?? null;
    await env.COLLECT.send({ sourceId: s.id, days: dailyDays(now, last, LAG_DAYS[s.kind]) });
    if (isGsc) await env.COLLECT.send({ sourceId: s.id, days: [], index: true });
  }
}

/** First collection of a source: the last 28 days, then month by month back 16 months. */
export class Backfill extends WorkflowEntrypoint<Env, { sourceId: string }> {
  async run(event: WorkflowEvent<{ sourceId: string }>, step: WorkflowStep) {
    const { sourceId } = event.payload;
    const env = await withSettings(this.env);
    const t = tenantOf(env);
    const progress = async (status: string, done: number, total: number) => {
      const [s] = await q.listSources(t, undefined, [sourceId]);
      if (s)
        await q.updateSource(t, sourceId, {
          status,
          meta: { ...s.meta, backfill: { done, total } },
        });
    };
    const plan = await step.do('plan', async () => {
      const [s] = await q.listSources(t, undefined, [sourceId]);
      const kind = s?.kind ?? 'gsc';
      const p = backfillPlan(
        today(),
        await q.collectedDays(t, sourceId, kind),
        LAG_DAYS[kind],
        HISTORY_MONTHS[kind],
      );
      await progress(
        'backfilling',
        p.total - p.steps.reduce((n, s) => n + s.days.length, 0),
        p.total,
      );
      return p;
    });
    let done = plan.total - plan.steps.reduce((n, s) => n + s.days.length, 0);
    for (const s of plan.steps) {
      if (!s.days.length) continue;
      done += s.days.length;
      const reached = done;
      await step.do(
        s.name,
        { retries: { limit: 5, delay: '1 minute', backoff: 'exponential' } },
        async () => {
          try {
            await collectDays(env, sourceId, s.days);
          } catch (err) {
            if (err instanceof SourceError && !err.retryable)
              throw new NonRetryableError(err.message);
            throw err;
          }
          await progress('backfilling', reached, plan.total);
        },
      );
    }
    await step.do('finish', () => progress('ok', plan.total, plan.total));
  }
}
