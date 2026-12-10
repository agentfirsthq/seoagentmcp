import { Metric, Period } from '@seoagentmcp/contracts';
import { normalizePath, spikeText } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { z } from 'zod';
import { clicksSeries, ev } from './evidence.ts';
import {
  beforeData,
  brandLine,
  change,
  hiddenLine,
  num,
  pct,
  priorWindow,
  totalsLine,
} from './format.ts';
import { fail, pageOf, paging, respond } from './respond.ts';
import { queryInput, runQuery } from './run-query.ts';
import {
  chooseSite,
  optionalSite,
  siteArg,
  siteTool,
  type Tool,
  type ToolCtx,
  today,
  tool,
} from './tool-kit.ts';

const rowSources = {
  get_pages: {
    noun: 'pages',
    description:
      'Top 40 pages by clicks over the last 28 days, with clicks change vs the previous 28.',
    fetch: async (t: q.Tenant, d: string) =>
      (await q.getPages(t, d)).map(({ site: _, ...r }) => ({ key: r.path, row: r })),
  },
  get_queries: {
    noun: 'queries',
    description:
      'Top 40 search queries by clicks over the last 28 days, with clicks and position change.',
    fetch: async (t: q.Tenant, d: string) =>
      (await q.getQueries(t, d)).map(({ site: _, ...r }) => ({ key: r.query, row: r })),
    note: async (t: q.Tenant, d: string) =>
      hiddenLine(await q.hiddenQueryClicks(t, d, (await q.dataWindow(t)).cur)),
  },
};

const rowsTool = (name: keyof typeof rowSources) => {
  const source: (typeof rowSources)[typeof name] & {
    note?: (t: q.Tenant, d: string) => Promise<string>;
  } = rowSources[name];
  const { noun, description, fetch } = source;
  return siteTool({
    name,
    description,
    input: z.object({ filter: z.string().optional().describe('Substring to keep'), ...paging }),
    run: async (args, ctx, domain) => {
      const f = args.filter?.toLowerCase();
      const [all, note] = await Promise.all([
        fetch(ctx.t, domain),
        source.note?.(ctx.t, domain) ?? '',
      ]);
      const kept = f ? all.filter((r) => r.key.toLowerCase().includes(f)) : all;
      const { items, cursor } = pageOf(kept, args);
      return respond({
        site: domain,
        summary: items[0]
          ? `${kept.length} ${noun}${f ? ` matching "${f}"` : ''}; top: ${items[0].key}.${note}`
          : 'No rows in the last 28 days.',
        data: items.map((r) => r.row),
        evidence: [ev(domain, 'rows', { tool: name, filter: f ?? null }, `${noun}, 28 days`)],
        data_status: items.length ? 'ok' : 'no_data',
        ...(cursor ? { cursor } : {}),
      });
    },
  });
};

const siteSummary = async (ctx: ToolCtx, domain: string) => {
  const [summary, newPages, behavior, site] = await Promise.all([
    q.getSummaryDetail(ctx.t, domain),
    q.newPagesReport(ctx.t, domain),
    q.getBehavior(ctx.t, domain),
    q.getSite(ctx.t, domain),
  ]);
  const note = summary && beforeData(summary.compare, site?.data_from);
  const [hidden, spike, brand] = summary
    ? await Promise.all([
        q.hiddenQueryClicks(ctx.t, domain, summary.period),
        note ? null : q.periodSpike(ctx.t, domain, summary.period, summary.compare),
        q.brandSplit(ctx.t, domain, summary.period, summary.compare),
      ])
    : [null, null, null];
  const s = summary && {
    ...summary,
    previous: note ? null : summary.previous,
    previous_note: note,
    hidden_query_clicks: hidden,
    brand_split: brand,
    spike,
    new_pages: newPages,
    behavior,
  };
  if (!s || s.data_status === 'no_data')
    return respond({
      site: domain,
      summary: 'No Search Console data yet.',
      data: s,
      data_status: 'no_data',
      next_actions: [{ tool: 'setup_status', args: {}, why: 'Check source status' }],
    });
  return respond({
    site: domain,
    summary: `${s.period.from}..${s.period.to}: ${totalsLine(s.current, s.previous)}.${note ? ` No comparison: ${note}` : ''}${brandLine(brand)}${spike ? ` A ${spikeText(spike)}, not a new level.` : ''}${hidden ? hiddenLine(hidden) : ''}`,
    data: s,
    evidence: [clicksSeries(domain, s.period)],
    data_status: s.data_status,
    next_actions: [
      { tool: 'get_pages', args: { site: domain }, why: 'Which pages moved' },
      { tool: 'get_queries', args: { site: domain }, why: 'Which queries moved' },
    ],
  });
};

const periodTotals = async (ctx: ToolCtx, domain: string, current: Period, previous: Period) => {
  const [r, site, brand] = await Promise.all([
    q.comparePeriods(ctx.t, domain, current, previous),
    q.getSite(ctx.t, domain),
    q.brandSplit(ctx.t, domain, current, previous),
  ]);
  const note = [current, previous].map((p) => beforeData(p, site?.data_from)).find(Boolean) ?? null;
  const data = {
    current: r.current,
    previous: note ? null : r.previous,
    previous_note: note,
    brand_split: brand,
  };
  return respond({
    site: domain,
    summary: `${current.from}..${current.to} vs ${previous.from}..${previous.to}: ${totalsLine(data.current, data.previous)}.${brandLine(brand)}${note ? ` No comparison: ${note}` : ''}`,
    data,
    evidence: [clicksSeries(domain, current), clicksSeries(domain, previous)],
    data_status: data.current.impressions ? 'ok' : 'no_data',
  });
};

export const readTools: Tool[] = [
  tool({
    name: 'list_sites',
    description:
      'Sites this key reads, each with 28-day clicks and change vs the previous 28 days.',
    input: z.object({}),
    run: async (_, ctx, { allowed }) => {
      const list = (await q.listSummaries(ctx.t)).filter((s) => allowed.has(s.site));
      return respond({
        summary: `${list.length} site(s).`,
        data: list.map((s) => ({
          site: s.site,
          clicks: s.current.clicks,
          clicks_change: change(s.current.clicks, s.previous.clicks),
          impressions: s.current.impressions,
          data_status: s.data_status,
        })),
        data_status: list.length ? 'ok' : 'no_data',
      });
    },
  }),
  siteTool({
    name: 'get_summary',
    description:
      'Clicks, impressions, CTR, position: last 28 days vs the 28 before, or current vs previous (default: the same length right before). Plus brand_split (queries naming the site vs the rest), new_pages funnel, behavior (GA4/Umami views, conversions), bing, core_web_vitals.',
    input: z.object({ current: Period.optional(), previous: Period.optional() }),
    run: async ({ current, previous }, ctx, domain) => {
      if (!current)
        return previous
          ? fail('invalid_input', 'previous needs current.')
          : siteSummary(ctx, domain);
      return periodTotals(ctx, domain, current, previous ?? priorWindow(current));
    },
  }),
  rowsTool('get_pages'),
  rowsTool('get_queries'),
  siteTool({
    name: 'get_page',
    description:
      'One page (e.g. /pricing), last 28 days: clicks, CTR, position, queries, Bing clicks, Core Web Vitals, behavior (views, sessions, engagement rate, conversions from GA4 or Umami), Google AI Overviews and AI Mode clicks (google_ai), AI visits, crawler fetches, AI Overview and answers; null if a source is off.',
    input: z.object({ path: z.string().startsWith('/') }),
    run: async ({ path }, ctx, domain) => {
      const [p, ai, extra, behavior, aio, answers] = await Promise.all([
        q.getPage(ctx.t, domain, path),
        q.getPageAi(ctx.t, domain, path),
        q.getPageSources(ctx.t, domain, path),
        q.getBehavior(ctx.t, domain, normalizePath(path)),
        q.getPageAio(ctx.t, domain, path),
        q.getPageAiAnswers(ctx.t, domain, path, today()),
      ]);
      const aiLine = [
        ai.google_ai?.impressions &&
          ` ${num(ai.google_ai.clicks)} clicks from Google AI Overviews and AI Mode.`,
        behavior?.views != null && ` ${num(behavior.views)} views.`,
        behavior?.conversions != null && ` ${num(behavior.conversions)} conversions.`,
        ai.ai_referrals && ` ${num(ai.ai_referrals.sessions)} visits from AI assistants.`,
        ai.ai_crawlers && ` ${num(ai.ai_crawlers.for_users)} AI fetches for users.`,
      ]
        .filter(Boolean)
        .join('');
      return respond({
        site: domain,
        summary: p
          ? `${p.path}: ${num(p.clicks)} clicks (${pct(p.clicks_delta)}), position ${p.position ?? 'n/a'}.${aiLine}`
          : `No Search Console rows for ${path} in the last 28 days.`,
        data: p && {
          ...p,
          behavior,
          ai_referrals: ai.ai_referrals,
          ai_crawlers: ai.ai_crawlers,
          google_ai: ai.google_ai,
          ai_overview: aio,
          ai_answers: answers,
          ...extra,
        },
        data_status: p ? 'ok' : 'no_data',
        next_actions: p
          ? [{ tool: 'get_queries', args: { site: domain }, why: 'Queries behind the page' }]
          : [{ tool: 'get_pages', args: { site: domain }, why: 'Paths that have data' }],
      });
    },
  }),
  siteTool({
    name: 'get_index_status',
    description:
      'Google index status from URL Inspection. Without url: pages per coverage state, important pages not indexed, sitemaps. With url: that page’s latest inspection.',
    input: z.object({ url: z.string().optional().describe('Page URL or path like /pricing') }),
    run: async ({ url }, ctx, domain) => {
      if (url) {
        const page = await q.getIndexPage(ctx.t, domain, url);
        const path = normalizePath(url);
        return respond({
          site: domain,
          summary: page
            ? `${path} on ${page.date}: ${page.coverage_state ?? page.verdict ?? 'unknown'}.`
            : `${path} was never inspected; important pages are checked daily.`,
          data: page && { path, ...page },
          data_status: page ? 'ok' : 'no_data',
        });
      }
      const [coverage, problems, sitemaps] = await Promise.all([
        q.getIndexCoverage(ctx.t, domain),
        q.getIndexProblems(ctx.t, domain),
        q.getSitemaps(ctx.t, domain),
      ]);
      const indexed = coverage?.states
        .filter((s) => s.verdict === 'PASS')
        .reduce((n, s) => n + s.pages, 0);
      return respond({
        site: domain,
        summary: coverage
          ? `${indexed} of ${coverage.states.reduce((n, s) => n + s.pages, 0)} inspected pages indexed on ${coverage.date}; ${problems.length} important page(s) need attention.`
          : 'No URL Inspection data yet.',
        data: {
          coverage,
          problems: problems.map(({ domain: _, ...p }) => p),
          sitemaps,
        },
        data_status: coverage ? 'ok' : 'no_data',
        next_actions: problems[0]
          ? [
              {
                tool: 'get_index_status',
                args: { site: domain, url: problems[0].path },
                why: 'Full inspection of the first problem page',
              },
            ]
          : [],
      });
    },
  }),
  tool({
    name: 'list_alerts',
    description:
      'Significant drops and spikes (z >= 2) and broken sources. Without site: all sites.',
    input: z.object({ site: siteArg, ...paging }),
    run: async (args, ctx, scope) => {
      const site = optionalSite(args.site, scope);
      if (typeof site === 'object') return site;
      const list = (await q.listAlerts(ctx.t, site)).filter((a) => scope.allowed.has(a.site));
      const { items, cursor } = pageOf(list, args);
      return respond({
        ...(site ? { site } : {}),
        summary: list[0]
          ? `${list.length} alert(s); latest: ${list[0].detail}${list[0].cause ? `; likely: ${list[0].cause}` : ''}`
          : 'No alerts.',
        data: items,
        ...(cursor ? { cursor } : {}),
      });
    },
  }),
  tool({
    name: 'get_evidence',
    description:
      'Expands an evidence id (ev_…) from an earlier response into its daily points or rows.',
    input: z.object({ id: z.string().startsWith('ev_'), ...paging }),
    run: async (args, ctx, scope) => {
      const rec = await q.getEvidence(ctx.t, args.id);
      if (!rec)
        return fail('evidence_not_found', `No evidence ${args.id}; ids come from tool responses.`);
      if (!scope.allowed.has(rec.site))
        return fail('forbidden_site', `This key does not read ${rec.site}.`);
      if (rec.kind === 'series') {
        const { metric, from, to } = z
          .object({ metric: Metric, from: z.string(), to: z.string() })
          .parse(rec.params);
        const series = await q.getSeries(ctx.t, rec.site, metric, { from, to });
        return respond({
          site: rec.site,
          summary: `Daily ${metric} ${from}..${to}: ${series?.points.length ?? 0} point(s).`,
          data: series,
          data_status: series?.points.length ? 'ok' : 'no_data',
        });
      }
      // note: rows expand over the current 28-day window, not the one at response time; store the
      // window in params if agents start comparing old ids.
      const { tool: name, filter } = z
        .object({ tool: z.enum(['get_pages', 'get_queries']), filter: z.string().nullable() })
        .parse(rec.params);
      const all = await rowSources[name].fetch(ctx.t, rec.site);
      const kept = filter ? all.filter((r) => r.key.toLowerCase().includes(filter)) : all;
      const { items, cursor } = pageOf(kept, args);
      return respond({
        site: rec.site,
        summary: `${kept.length} ${rowSources[name].noun} behind ${args.id}.`,
        data: items.map((r) => r.row),
        data_status: items.length ? 'ok' : 'no_data',
        ...(cursor ? { cursor } : {}),
      });
    },
  }),
  siteTool({
    name: 'get_site_context',
    description:
      "What the owner told about the site: product, audience, money pages, other keys (locked ones marked), and the owner's rules: what the agent does alone, asks first, never does.",
    input: z.object({}),
    run: async (_, ctx, domain) => {
      const entries = (await q.getSiteContext(ctx.t, domain)) ?? [];
      if (entries.length === 0)
        return respond({
          site: domain,
          summary: `No context for ${domain} yet.`,
          data: { rules: { alone: [], ask: [], never: [] }, entries },
          next_actions: [
            { tool: 'set_site_context', args: { site: domain }, why: 'Describe the site' },
          ],
        });
      return respond({
        site: domain,
        summary: `${entries.length} context keys for ${domain}.`,
        data: {
          rules: q.agentRules(entries),
          entries: entries.filter((e) => !e.key.startsWith('rules_')),
        },
      });
    },
  }),
  tool({
    name: 'run_query',
    description:
      'Read-only JavaScript over the site data for a cut the ready tools lack or an answer that takes ten calls. Body of an async function using `seo`; return a small JSON value. Types: guide topic run_query.',
    input: queryInput.extend({
      site: z.string().optional().describe('Default site for seo calls.'),
    }),
    run: async ({ site, ...args }, ctx, scope) => {
      if (site === undefined) return runQuery(args, undefined, ctx, scope);
      const chosen = chooseSite(site, scope);
      return typeof chosen === 'object' ? chosen : runQuery(args, chosen, ctx, scope);
    },
  }),
];
