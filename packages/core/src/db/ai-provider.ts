import { schema } from '@seoagentmcp/db';
import { eq } from 'drizzle-orm';
import type { Engine } from '../ai-answers.ts';
import {
  fetchTask,
  PROVIDER_ENGINES,
  type ProviderEngine,
  postTask,
  providerBody,
  providerCost,
  runLive,
} from '../collectors/ai-provider.ts';
import { type Market, MarketError, spendCheck } from '../collectors/treg.ts';
import { aiRunsDue, recordAiAnswers } from './ai-answers.ts';
import { listSites } from './entities.ts';
import { getBudget, logToolCall } from './keys.ts';
import type { Tenant } from './tenant.ts';

const tasks = schema.aiProviderTasks;
const MAX_POSTS_PER_TICK = 20;
const TASK_TIMEOUT_MS = 2 * 3600e3;

type Pending = {
  id: string;
  promptId: string;
  engine: string;
  locale: string;
  costUsd: number;
  at: string;
  domain: string;
};

async function collectPending(t: Tenant) {
  const pending = (await t.db
    .select({
      id: tasks.id,
      taskId: tasks.providerTaskId,
      promptId: tasks.promptId,
      engine: tasks.engine,
      locale: tasks.locale,
      costUsd: tasks.estimateUsd,
      at: tasks.createdAt,
      domain: schema.sites.domain,
    })
    .from(tasks)
    .innerJoin(schema.sites, eq(schema.sites.id, tasks.siteId))
    .where(eq(tasks.status, 'pending'))) as (Pending & { taskId: string })[];
  return pending;
}

const slotOf = (promptId: string, engine: string, locale: string) =>
  `${promptId}|${engine}|${locale}`;

type Answer = NonNullable<Awaited<ReturnType<typeof fetchTask>>>;

async function saveAnswer(
  t: Tenant,
  domain: string,
  run: { promptId: string; engine: string; locale: string; costUsd: number },
  answer: Answer | null,
  answeredAt: string,
) {
  await recordAiAnswers(
    t,
    domain,
    [
      {
        prompt_id: run.promptId,
        engine: run.engine as Engine,
        locale: run.locale,
        answered_at: answeredAt,
        status: !answer ? 'timeout' : answer.text ? 'ok' : 'failed',
        text: answer?.text ?? '',
        citations: answer?.citations ?? [],
        ...(answer?.model ? { model: answer.model } : {}),
      },
    ],
    { collector: 'provider', surface: 'ui', costUsd: run.costUsd },
  );
}

/** Saves finished and expired provider tasks; returns the slots still waiting for an answer. */
async function collectFinished(t: Tenant, market: Market, now: Date) {
  const stillOpen = new Set<string>();
  let collected = 0;
  for (const task of await collectPending(t)) {
    const answer = await fetchTask(market, task.taskId).catch(() => null);
    const expired = now.getTime() - Date.parse(task.at) > TASK_TIMEOUT_MS;
    if (!answer && !expired) {
      stillOpen.add(slotOf(task.promptId, task.engine, task.locale));
      continue;
    }
    await saveAnswer(t, task.domain, task, answer, now.toISOString());
    await t.db
      .update(tasks)
      .set({ status: answer ? 'done' : 'failed', error: answer ? null : 'no answer in 2 hours' })
      .where(eq(tasks.id, task.id));
    collected += 1;
  }
  return { stillOpen, collected };
}

async function postRun(
  t: Tenant,
  market: Market,
  site: { id: string; domain: string },
  d: { prompt_id: string; locale: string; engine: ProviderEngine; body: object; estimate: number },
  answeredAt: string,
) {
  const { engine, body, estimate } = d;
  if (engine === 'chatgpt') {
    const posted = await postTask(market, body, estimate);
    await t.db.insert(tasks).values({
      siteId: site.id,
      promptId: d.prompt_id,
      engine,
      locale: d.locale,
      providerTaskId: posted.taskId,
      estimateUsd: posted.costUsd,
    });
    return { costUsd: posted.costUsd, collected: 0 };
  }
  const live = await runLive(market, body, estimate);
  const run = { promptId: d.prompt_id, engine, locale: d.locale, costUsd: live.costUsd };
  await saveAnswer(t, site.domain, run, live, answeredAt);
  return { costUsd: live.costUsd, collected: 1 };
}

export async function runAiProvider(t: Tenant, market: Market, now = new Date()) {
  const iso = now.toISOString();
  const { stillOpen, collected } = await collectFinished(t, market, now);
  const result = { collected, posted: 0, stopped: null as string | null };

  const budget = await getBudget(t, iso.slice(0, 10));
  let spent = budget.spent_today_usd;
  for (const site of (await listSites(t)).filter((s) => s.status === 'active')) {
    const due = await aiRunsDue(t, site.domain, {
      engines: PROVIDER_ENGINES as Engine[],
      collector: 'provider',
      now: iso,
      limit: MAX_POSTS_PER_TICK,
    });
    let siteSpend = 0;
    let sitePosts = 0;
    try {
      for (const d of due ?? []) {
        if (result.posted >= MAX_POSTS_PER_TICK || result.stopped) break;
        const engine = d.engine as ProviderEngine;
        if (stillOpen.has(slotOf(d.prompt_id, d.engine, d.locale))) continue;
        const body = providerBody(d.prompt, d.locale);
        if (!body) continue;
        const estimate = providerCost(engine);
        const stop = spendCheck({
          estimate,
          maxCost: estimate,
          perCall: budget.per_call_limit_usd,
          perDay: budget.per_day_limit_usd,
          spentToday: spent,
        });
        if (stop) {
          result.stopped = stop.message;
          break;
        }
        try {
          const done = await postRun(t, market, site, { ...d, engine, body, estimate }, iso);
          spent += done.costUsd;
          siteSpend += done.costUsd;
          result.collected += done.collected;
          sitePosts += 1;
          result.posted += 1;
        } catch (err) {
          if (!(err instanceof MarketError)) throw err;
          spent += err.costUsd;
          siteSpend += err.costUsd;
          if (err.costUsd > 0) sitePosts += 1;
          if (err.code !== 'source_broken') result.stopped = err.message;
        }
      }
    } finally {
      if (siteSpend > 0)
        await logToolCall(t, {
          clientId: 'cron',
          tool: 'ai_provider_run',
          site: site.domain,
          summary: `AI answers by provider: ${sitePosts} requests`,
          tokens: 0,
          ms: 0,
          error: null,
          costUsd: siteSpend,
        });
    }
  }
  return result;
}
