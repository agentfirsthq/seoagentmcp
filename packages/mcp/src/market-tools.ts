import { type ToolResponse, tuningFor } from '@seoagentmcp/contracts';
import {
  estimateCost,
  keywordRows,
  MARKET,
  MARKET_SOURCE,
  MarketError,
  type MarketTool,
  serpOf,
  spendCheck,
} from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { z } from 'zod';
import { fail, respond } from './respond.ts';
import { siteTool, type Tool, type ToolCtx, today } from './tool-kit.ts';

type Paid = { result: unknown; costUsd: number; cached: boolean };

/** A paid market answer: from cache for free, else within max_cost and the owner's budget. */
async function paid(
  ctx: ToolCtx,
  tool: MarketTool,
  body: object,
  maxCost: number | undefined,
): Promise<Paid | ToolResponse<unknown>> {
  const key = `${tool}:${JSON.stringify(body)}`;
  const hit = await q.cachedMarket(ctx.t, key, MARKET[tool].ttlDays);
  if (hit) return { result: hit.data, costUsd: 0, cached: true };
  if (!ctx.market)
    return fail('not_configured', 'Market data needs a treg.to token: Settings → Connections.');
  const estimate = estimateCost(tool, body);
  const budget = await q.getBudget(ctx.t, today());
  const stop = spendCheck({
    estimate,
    maxCost,
    perCall: budget.per_call_limit_usd,
    perDay: budget.per_day_limit_usd,
    spentToday: budget.spent_today_usd,
  });
  if (stop) return fail(stop.code, stop.message);
  try {
    const { result, costUsd } = await ctx.market(MARKET[tool].path, body, maxCost ?? estimate);
    await q.saveMarket(ctx.t, key, result, costUsd);
    return { result, costUsd, cached: false };
  } catch (err) {
    if (!(err instanceof MarketError)) throw err;
    return { ...fail(err.code, err.message), cost_usd: err.costUsd };
  }
}

/** The agent's location and language win; otherwise the owner's market for this site. */
const marketOf = async (
  ctx: ToolCtx,
  domain: string,
  args: { location_code?: number | undefined; language_code?: string | undefined },
) => {
  const { market } = tuningFor(await q.readTuning(ctx.t), domain);
  return {
    location_code: args.location_code ?? market.location_code,
    language_code: args.language_code ?? market.language_code,
  };
};

const spent = (r: Paid) => (r.cached ? 'cached, free' : `$${r.costUsd.toFixed(3)}`);

const marketArgs = {
  location_code: z
    .int()
    .optional()
    .describe(
      "DataForSEO location code, e.g. 2840 for the United States; omit it for the site's market",
    ),
  language_code: z.string().min(2).max(5).optional(),
  max_cost: z
    .number()
    .positive()
    .max(5)
    .optional()
    .describe('Most USD you agree to spend; omit it to get the price first'),
};

export const marketTools: Tool[] = [
  siteTool({
    name: 'record_keyword_demand',
    write: true,
    description:
      'Records monthly search volume from your own tools for queries with no impressions yet; demand without a page becomes a missing_page task.',
    input: z.object({
      keywords: z
        .array(
          z.object({
            query: z.string().min(2).max(120),
            volume: z.number().int().min(0).max(1e9).describe('Average monthly searches'),
            source: z
              .string()
              .min(2)
              .max(40)
              .refine((s) => s !== MARKET_SOURCE, `${MARKET_SOURCE} is set by keyword_metrics`)
              .describe('Where the number comes from, e.g. keyword_planner'),
          }),
        )
        .min(1)
        .max(200),
    }),
    run: async (args, ctx, domain) => {
      const saved = await q.recordKeywordDemand(ctx.t, domain, args.keywords);
      await q.refreshTasks(ctx.t, domain);
      const tasks = await q.listOpportunityTasks(ctx.t, domain, 'missing_page');
      return respond({
        site: domain,
        summary: `Recorded ${saved} keyword(s); ${tasks.length} missing_page task(s) open.`,
        data: tasks,
        data_status: tasks.length ? 'ok' : 'no_data',
        next_actions: tasks[0]
          ? [
              {
                tool: 'list_opportunities',
                args: { site: domain, kind: 'missing_page' },
                why: 'Pages to create',
              },
            ]
          : [],
      });
    },
  }),
  siteTool({
    name: 'keyword_metrics',
    write: true,
    description:
      'Paid, via treg.to: Google monthly volume, CPC, difficulty, intent and 12-month trend for up to 100 keywords. Without max_cost it returns the price and spends nothing; repeats within 30 days are free. Volumes are saved as keyword demand for missing_page tasks.',
    input: z.object({
      keywords: z.array(z.string().trim().min(2).max(120)).min(1).max(100),
      ...marketArgs,
    }),
    run: async (args, ctx, domain) => {
      const body = {
        keywords: [...new Set(args.keywords.map((k) => k.toLowerCase()))],
        ...(await marketOf(ctx, domain, args)),
      };
      const r = await paid(ctx, 'keyword_metrics', body, args.max_cost);
      if ('summary' in r) return r;
      const rows = keywordRows(r.result);
      const demand = rows.flatMap((k) =>
        k.volume === null ? [] : [{ query: k.keyword, volume: k.volume, source: MARKET_SOURCE }],
      );
      if (demand.length) {
        await q.recordKeywordDemand(ctx.t, domain, demand);
        await q.refreshTasks(ctx.t, domain);
      }
      return respond({
        site: domain,
        summary: `${rows.length} keyword(s) (${spent(r)}); ${demand.length} saved as demand.`,
        data: rows,
        data_status: rows.length ? 'ok' : 'no_data',
        cost_usd: r.costUsd,
        next_actions: demand.length
          ? [
              {
                tool: 'list_opportunities',
                args: { site: domain, kind: 'missing_page' },
                why: 'Demand without a page',
              },
            ]
          : [],
      });
    },
  }),
  siteTool({
    name: 'serp_snapshot',
    write: true,
    description:
      'Paid, via treg.to: live Google results for a keyword: site rank, who is above, SERP features. Without max_cost returns only the price; a repeat within a day is free.',
    input: z.object({
      keyword: z.string().trim().min(2).max(120),
      depth: z
        .int()
        .min(10)
        .max(100)
        .default(10)
        .describe('Results to fetch; the price grows per 10'),
      ...marketArgs,
    }),
    run: async (args, ctx, domain) => {
      const body = {
        keyword: args.keyword.toLowerCase(),
        ...(await marketOf(ctx, domain, args)),
        depth: args.depth,
      };
      const r = await paid(ctx, 'serp_snapshot', body, args.max_cost);
      if ('summary' in r) return r;
      const serp = serpOf(r.result, domain);
      await q.saveAioCheck(ctx.t, domain, today(), {
        query: body.keyword,
        hasAio: !!serp.ai_overview,
        cited: !!serp.ai_overview?.cited,
        ourUrl: serp.ai_overview?.url ?? null,
        sources: (serp.ai_overview?.sources ?? []).map(({ url, title }) => ({ url, title })),
        costUsd: r.costUsd,
      });
      await q.recordRivalRanks(ctx.t, domain, body.keyword, serp.results);
      const rank = serp.position
        ? `${domain} ranks #${serp.position}`
        : `${domain} is not in the top ${args.depth}`;
      const features = serp.features.length ? `; features: ${serp.features.join(', ')}` : '';
      return respond({
        site: domain,
        summary: `${rank} for "${body.keyword}"${features} (${spent(r)}).`,
        data: { ...serp, results: serp.results.slice(0, 20) },
        cost_usd: r.costUsd,
      });
    },
  }),
];
