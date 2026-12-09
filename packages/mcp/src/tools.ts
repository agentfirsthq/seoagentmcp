import {
  ChangeKind,
  type EvidenceRef,
  evidenceId,
  IMPORT_FORMAT,
  IsoDate,
  Metric,
  Period,
  SiteImport,
  type Totals,
} from '@seoagentmcp/contracts';
import { addDays, daysBetween, normalizePath, spikeText } from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { explain } from '@seoagentmcp/explain';
import { z } from 'zod';
import { aiTools } from './ai-tools.ts';
import { GUIDE } from './guide.ts';
import { marketTools } from './market-tools.ts';
import { DEFAULT_MAX_TOKENS, fail, page, respond } from './respond.ts';
import { API_TYPES, queryInput, runQuery } from './run-query.ts';
import { setupTools } from './setup-tools.ts';
import {
  chooseSite,
  noSite,
  optionalSite,
  type Scope,
  siteArg,
  siteTool,
  type Tool,
  type ToolCtx,
  today,
  tool,
} from './tool-kit.ts';

const RUN_QUERY_TOPIC = {
  topic: 'run_query',
  title: 'run_query API',
  text: API_TYPES,
};

const urlArg = z.string().optional().describe('Page URL or path; omit for a site-wide change.');
const deployedAt = IsoDate.optional().describe('Go-live date, default today.');
const prArg = z
  .int()
  .positive()
  .max(1e6)
  .optional()
  .describe('Pull request number. Without deployed_at the change waits for the merge.');

/** Only the first edit of a page that day gets a verdict run; later ones share it. */
const scheduleVerdict = async (ctx: ToolCtx, c: q.LoggedChange) => {
  if (c.started && c.rep === c.id) await ctx.verdict?.(c.id);
};
const verdictLine = (c: q.LoggedChange) =>
  c.pending
    ? 'the clock starts when the pull request is merged.'
    : `first verdict on ${q.verdictDue(c.date, 14)}.`;
const changeData = (c: q.LoggedChange) => ({
  change_id: c.id,
  group_id: c.rep,
  created: c.created,
  pending: c.pending,
  verdict_at: c.pending ? null : q.verdictDue(c.date, 14),
  final_verdict_at: c.pending ? null : q.verdictDue(c.date, 28),
});

const num = (n: number) => n.toLocaleString('en-US');
const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (d: number | null) =>
  d === null ? 'n/a' : `${d >= 0 ? '+' : ''}${Math.round(d * 1000) / 10}%`;
const change = (cur: number, prev: number) => (prev > 0 ? cur / prev - 1 : null);
const totalsLine = (c: Totals, p: Totals | null) =>
  `${num(c.clicks)} clicks (${pct(change(c.clicks, p?.clicks ?? 0))}), ${num(c.impressions)} impressions ` +
  `(${pct(change(c.impressions, p?.impressions ?? 0))}), CTR ${Math.round(c.ctr * 1000) / 10}%, ` +
  `avg position ${c.position ?? 'n/a'}`;

const beforeData = (p: Period, dataFrom: string | null | undefined) =>
  dataFrom && p.from < dataFrom ? `${p.from}..${p.to} starts before data (${dataFrom}).` : null;
const hiddenLine = (h: { share: number }) =>
  h.share >= 0.005
    ? ` ${pct(h.share).slice(1)} of clicks are missing from query rows (anonymized or past the API row cap): get_queries understates them, get_pages does not.`
    : '';

const registered = new WeakMap<EvidenceRef, q.EvidenceRecord>();
/** The site and params behind a ref built by `ev`, saved so get_evidence can expand its id. */
export const evidenceRecord = (ref: EvidenceRef) => registered.get(ref);

const ev = (
  site: string,
  kind: 'series' | 'rows',
  params: Record<string, unknown>,
  label: string,
): EvidenceRef => {
  const ref = { id: evidenceId(site, kind, params), kind, label };
  registered.set(ref, { id: ref.id, site, kind, params });
  return ref;
};
const evidenceLabel = (p: Record<string, unknown>) =>
  p.metric
    ? `Daily ${p.metric} ${p.from}..${p.to}`
    : `${p.tool === 'get_pages' ? 'Page' : 'Query'} ${p.filter}, 28 days`;
const clicksSeries = (domain: string, p: Period) =>
  ev(domain, 'series', { metric: 'clicks', ...p }, `Daily clicks ${p.from}..${p.to}`);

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

const paging = {
  limit: z.number().int().min(1).max(40).optional(),
  cursor: z.string().optional(),
  max_tokens: z.number().int().min(500).max(20000).optional(),
};
const pageOf = <T>(
  rows: T[],
  args: {
    limit?: number | undefined;
    cursor?: string | undefined;
    max_tokens?: number | undefined;
  },
) =>
  page(rows, {
    limit: args.limit ?? 20,
    cursor: args.cursor,
    maxTokens: args.max_tokens ?? DEFAULT_MAX_TOKENS,
  });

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

type PageArgs = Parameters<typeof pageOf>[1];

const listing = <T>(site: string | undefined, list: T[], args: PageArgs, summary: string) => {
  const { items, cursor } = pageOf(list, args);
  return {
    ...(site ? { site } : {}),
    summary,
    data: items,
    data_status: list.length ? ('ok' as const) : ('no_data' as const),
    ...(cursor ? { cursor } : {}),
  };
};

const listChangesInput = z.object({
  site: siteArg,
  url: z.string().optional(),
  since: IsoDate.optional(),
  rivals: z.boolean().optional(),
  ...paging,
});
type ListChangesArgs = z.infer<typeof listChangesInput>;

const rivalPages = async (
  args: ListChangesArgs,
  ctx: ToolCtx,
  scope: Scope,
  site: string | undefined,
) => {
  const pages = (await q.listRivalPages(ctx.t, site)).filter((p) => scope.allowed.has(p.site));
  return respond(
    listing(
      site,
      pages,
      args,
      pages[0]
        ? `${pages.length} rival page(s) new, changed or ranking for our queries.`
        : 'No rival pages yet: add competitors to the site context.',
    ),
  );
};

const changeList = async (
  args: ListChangesArgs,
  ctx: ToolCtx,
  scope: Scope,
  site: string | undefined,
) => {
  const path = args.url ? normalizePath(args.url) : null;
  const list = (await q.listChanges(ctx.t, site)).filter(
    (c) =>
      scope.allowed.has(c.site) &&
      (!path || c.paths.includes(path)) &&
      (!args.since || c.date >= args.since),
  );
  const summary = list[0] ? `${list.length} change(s); latest: ${list[0].title}` : 'No changes.';
  return respond(listing(site, list, args, summary));
};

export const tools: Tool[] = [
  tool({
    name: 'whoami',
    description:
      'What this key may do: its sites, and per site each data source with status, data range and last error.',
    input: z.object({}),
    run: async (_, ctx, { sites }) =>
      respond({
        summary: `Key "${ctx.key.name}" reads ${sites.length} site(s): ${sites.map((s) => s.domain).join(', ') || 'none'}.`,
        data: {
          client: ctx.key.name,
          scopes: ctx.key.scopes,
          version: ctx.version,
          sites: sites.map((s) => ({
            site: s.domain,
            data_from: s.data_from,
            data_to: s.data_to,
            sources: s.sources.map(({ kind, status, last_success_at, last_error }) => ({
              kind,
              status,
              last_success_at,
              last_error,
            })),
          })),
        },
        next_actions: sites[0]
          ? [{ tool: 'get_summary', args: { site: sites[0].domain }, why: 'How the site is doing' }]
          : [],
      }),
  }),
  tool({
    name: 'get_usage',
    description: 'Paid spend so far today against the day limit, and by day for the last 30 days.',
    input: z.object({}),
    run: async (_, ctx) => {
      const budget = await q.getBudget(ctx.t, today());
      const over30 = budget.spend_30d.reduce((n, d) => n + d.usd, 0);
      return respond({
        summary: `Spent $${budget.spent_today_usd.toFixed(2)} today of $${budget.per_day_limit_usd.toFixed(2)} a day; $${over30.toFixed(2)} over 30 days.`,
        data: budget,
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
  tool({
    name: 'read_product_guide',
    description:
      'How this product works, from its own guide: what it is, setup, call order, rules, what not to do. Call without topic for the list.',
    input: z.object({ topic: z.string().max(40).optional() }),
    run: async ({ topic }) => {
      if (topic === undefined)
        return respond({
          summary: `Guide topics: ${[...GUIDE, RUN_QUERY_TOPIC].map((t) => t.topic).join(', ')}.`,
          data: {
            topics: [...GUIDE, RUN_QUERY_TOPIC].map(({ topic, title }) => ({ topic, title })),
          },
        });
      const found = [...GUIDE, RUN_QUERY_TOPIC].find((t) => t.topic === topic);
      if (!found)
        return fail(
          'not_found',
          `No guide topic "${topic}".`,
          [...GUIDE, RUN_QUERY_TOPIC].map((t) => t.topic),
        );
      const { title, text } = found;
      return respond({ summary: title, data: { topic, title, text } });
    },
  }),
  tool({
    name: 'send_feedback',
    description: 'Send a bug or a wish from your client; the owner reads it in the app.',
    input: z.object({
      message: z.string().trim().min(5).max(2000),
      tool: z.string().max(60).optional(),
      call_id: z.string().max(60).optional(),
    }),
    run: async (args, ctx) => {
      const id = await q.saveFeedback(ctx.t, {
        clientId: ctx.key.name,
        message: args.message,
        tool: args.tool,
        callId: args.call_id,
      });
      return respond({ summary: 'Thanks, feedback saved.', data: { id } });
    },
  }),
  siteTool({
    name: 'pause_site',
    description: 'Pause collection for one site, or resume it; paused sites keep their data.',
    input: z.object({ paused: z.boolean() }),
    write: true,
    run: async ({ paused }, ctx, domain) => {
      const row = await q.setSiteStatus(ctx.t, domain, paused ? 'paused' : 'active');
      if (!row) return noSite(domain);
      return respond({
        site: domain,
        summary: paused
          ? `Collection paused for ${domain}; data is kept.`
          : `Collection resumed for ${domain}.`,
        data: row,
      });
    },
  }),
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
      'Clicks, impressions, CTR and average position for the last 28 days against the previous 28; new_pages: funnel of pages shipped from missing_page tasks and days to index, impressions, clicks; behavior: page views and conversions from GA4 or Umami, null without them; plus bing and core_web_vitals.',
    input: z.object({}),
    run: async (_, ctx, domain) => {
      const [summary, newPages, behavior, site] = await Promise.all([
        q.getSummaryDetail(ctx.t, domain),
        q.newPagesReport(ctx.t, domain),
        q.getBehavior(ctx.t, domain),
        q.getSite(ctx.t, domain),
      ]);
      const note = summary && beforeData(summary.compare, site?.data_from);
      const [hidden, spike] = summary
        ? await Promise.all([
            q.hiddenQueryClicks(ctx.t, domain, summary.period),
            note ? null : q.periodSpike(ctx.t, domain, summary.period, summary.compare),
          ])
        : [null, null];
      const s = summary && {
        ...summary,
        previous: note ? null : summary.previous,
        previous_note: note,
        hidden_query_clicks: hidden,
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
          next_actions: [{ tool: 'whoami', args: {}, why: 'Check source status' }],
        });
      return respond({
        site: domain,
        summary: `${s.period.from}..${s.period.to}: ${totalsLine(s.current, s.previous)}.${note ? ` No comparison: ${note}` : ''}${spike ? ` A ${spikeText(spike)}, not a new level.` : ''}${hidden ? hiddenLine(hidden) : ''}`,
        data: s,
        evidence: [clicksSeries(domain, s.period)],
        data_status: s.data_status,
        next_actions: [
          { tool: 'get_pages', args: { site: domain }, why: 'Which pages moved' },
          { tool: 'get_queries', args: { site: domain }, why: 'Which queries moved' },
        ],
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
  siteTool({
    name: 'set_site_context',
    description:
      'Save one thing the agent learned about the site under a known key; a value a person locked comes back as context_locked.',
    input: z.object({
      key: z.enum(q.SITE_CONTEXT_KEYS),
      value: z.union([
        z.string().trim().min(1).max(2000),
        z.array(z.string().trim().min(1).max(300)).min(1).max(50),
      ]),
    }),
    write: true,
    run: async ({ key, value }, ctx, domain) => {
      if (key.startsWith('rules_')) {
        const lines = Array.isArray(value) ? value : value.split('\n');
        if (lines.length > q.RULE_LIMITS.lines || lines.some((l) => l.length > q.RULE_LIMITS.chars))
          return fail('invalid_input', 'Rules take up to 12 lines of 200 characters.');
      }
      const joined = Array.isArray(value) ? value.join('\n') : value;
      const r = await q.setSiteContext(ctx.t, domain, key, joined, ctx.key.name);
      if ('error' in r) {
        if (r.error === 'locked')
          return fail('context_locked', `A person locked ${key}; ask the owner to change it.`);
        return noSite(domain);
      }
      const reanalyzed =
        key === 'competitors' || key === 'brand_names'
          ? await q.reanalyzeAiAnswers(ctx.t, domain)
          : null;
      return respond({
        site: domain,
        summary: `Saved ${key} for ${domain}.${reanalyzed ? ` Re-read ${reanalyzed.answers} AI answer(s) and ${reanalyzed.prompts} prompt(s).` : ''}`,
        data: { entry: r.entry, reanalyzed },
      });
    },
  }),
  rowsTool('get_pages'),
  rowsTool('get_queries'),
  siteTool({
    name: 'get_page',
    description:
      'One page (path like /pricing) over the last 28 days: clicks, CTR, position, queries, Bing clicks, Core Web Vitals, behavior (views, sessions, engagement rate, conversions from GA4 or Umami), AI visits, crawler fetches, AI Overview and answers; null while a source is not connected.',
    input: z.object({ path: z.string().startsWith('/') }),
    run: async ({ path }, ctx, domain) => {
      const [p, ai, extra, behavior] = await Promise.all([
        q.getPage(ctx.t, domain, path),
        q.getPageAi(ctx.t, domain, path),
        q.getPageSources(ctx.t, domain, path),
        q.getBehavior(ctx.t, domain, normalizePath(path)),
      ]);
      const [aio, answers] = await Promise.all([
        q.getPageAio(ctx.t, domain, path),
        q.getPageAiAnswers(ctx.t, domain, path, today()),
      ]);
      const aiLine = [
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
  siteTool({
    name: 'compare_periods',
    description: 'Site totals for two date ranges (YYYY-MM-DD), e.g. before and after a release.',
    input: z.object({ current: Period, previous: Period }),
    run: async ({ current, previous }, ctx, domain) => {
      const [r, site] = await Promise.all([
        q.comparePeriods(ctx.t, domain, current, previous),
        q.getSite(ctx.t, domain),
      ]);
      const note =
        [current, previous].map((p) => beforeData(p, site?.data_from)).find(Boolean) ?? null;
      const data = { current: r.current, previous: note ? null : r.previous, previous_note: note };
      return respond({
        site: domain,
        summary: `${current.from}..${current.to} vs ${previous.from}..${previous.to}: ${totalsLine(data.current, data.previous)}.${note ? ` No comparison: ${note}` : ''}`,
        data,
        evidence: [clicksSeries(domain, current), clicksSeries(domain, previous)],
        data_status: data.current.impressions ? 'ok' : 'no_data',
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
    name: 'log_change',
    write: true,
    description:
      'Records an SEO change that went live so its effect on clicks is judged 14 and 28 days later. Returns change_id for get_verdict.',
    input: z.object({
      url: urlArg,
      kind: ChangeKind,
      summary: z.string().min(3).max(200).describe('What changed, in one line.'),
      before: z.string().max(500).optional(),
      after: z.string().max(500).optional(),
      deployed_at: deployedAt,
      pr: prArg,
      commit: z.string().max(80).optional(),
      actor: z.string().max(80).optional().describe('Who shipped it; defaults to the agent name.'),
      idempotency_key: z
        .string()
        .max(120)
        .optional()
        .describe('Same key returns the first change.'),
    }),
    run: async (args, ctx, domain) => {
      const c = await q.logChange(ctx.t, {
        domain,
        path: args.url ? normalizePath(args.url) : null,
        kind: args.kind,
        summary: args.summary,
        before: args.before,
        after: args.after,
        actor: args.actor ?? ctx.key.name,
        date: args.deployed_at ?? today(),
        commit: args.commit,
        idempotencyKey: args.idempotency_key,
        pr: args.pr,
        pending: args.pr !== undefined && args.deployed_at === undefined,
      });
      await scheduleVerdict(ctx, c);
      return respond({
        site: domain,
        summary: `${c.created ? 'Logged' : 'Already logged'} ${c.id}; ${verdictLine(c)}`,
        data: changeData(c),
        next_actions: [{ tool: 'get_verdict', args: { change_id: c.id }, why: 'Progress so far' }],
      });
    },
  }),
  tool({
    name: 'list_changes',
    description: 'Changes, deploys with verdicts, newest first. rivals=true: rival pages.',
    input: listChangesInput,
    run: async (args, ctx, scope) => {
      const site = optionalSite(args.site, scope);
      if (typeof site === 'object') return site;
      return args.rivals ? rivalPages(args, ctx, scope, site) : changeList(args, ctx, scope, site);
    },
  }),
  siteTool({
    name: 'import_site_data',
    write: true,
    description: `Imports a ${IMPORT_FORMAT} bundle (schema: /import/schema.json): site context, past SEO changes, open tasks, target keywords. dry_run (default) only plans; changes older than 14 days get verdicts at once.`,
    input: z.object({
      bundle: z.record(z.string(), z.unknown()).describe(`A ${IMPORT_FORMAT} bundle for this site`),
      dry_run: z.boolean().default(true),
    }),
    run: async (args, ctx, domain) => {
      if (args.bundle.format !== IMPORT_FORMAT)
        return fail('unsupported_format', `bundle.format must be ${IMPORT_FORMAT}.`);
      const parsed = SiteImport.safeParse(args.bundle);
      if (!parsed.success)
        return fail(
          'invalid_input',
          parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        );
      if (parsed.data.site !== domain)
        return fail('invalid_input', `bundle.site is ${parsed.data.site}, not ${domain}.`);
      const report = await q.importSiteData(ctx.t, parsed.data, {
        dryRun: args.dry_run,
        agent: ctx.key.name,
      });
      if (!report) return noSite(domain);
      for (const id of report.verdict_change_ids) await ctx.verdict?.(id);
      const total = (c: Record<string, number>) => Object.values(c).reduce((n, v) => n + v, 0);
      return respond({
        site: domain,
        summary: `${report.dry_run ? 'Would create' : 'Created'} ${total(report.created)}, update ${total(report.updated)}, skip ${report.skipped.length}; ${report.verdict_ready} change(s) old enough for a verdict.`,
        data: report,
        next_actions: report.dry_run
          ? [
              {
                tool: 'import_site_data',
                args: { dry_run: false },
                why: 'Send the same bundle once the owner agrees',
              },
            ]
          : [{ tool: 'list_changes', args: {}, why: 'Imported changes and their verdicts' }],
      });
    },
  }),
  ...marketTools,
  ...aiTools,
  tool({
    name: 'list_opportunities',
    description:
      "What to do first: open tasks by expected clicks a week. Kinds: snippet (CTR below its position), content (position 10–30), decay (clicks down 30%+), revert (a change that hurt), not_indexed, missing_page (demand with no page: path, queries, demand source in facts; 3 a site at most), cannibal (2+ pages swap ranking for one query; merge or pick one), query_title_mismatch (a page's main query is missing from its title and H1), link_new_page (a new page nothing links to: up to 5 donors with anchor and paragraph; ship_task once linked, rechecked a day later), weak_new_page (shipped page, no impressions 28 days after indexing). AI answers: ai_own, ai_contest, ai_claim (new page), ai_tech, ai_fact (wrong claim), ai_earn (owner human: the owner does it, not you).",
    input: z.object({ site: siteArg, kind: z.enum(q.OPPORTUNITY_KINDS).optional(), ...paging }),
    run: async (args, ctx, scope) => {
      const site = optionalSite(args.site, scope);
      if (typeof site === 'object') return site;
      const list = (await q.listOpportunityTasks(ctx.t, site, args.kind)).filter((o) =>
        scope.allowed.has(o.site),
      );
      const first = list[0];
      return respond({
        ...listing(
          site,
          list,
          args,
          first
            ? `${list.length} open task(s); first: ${first.title}${first.gain_week === null ? '' : `, about +${first.gain_week} clicks a week`}.`
            : 'No open tasks. They are refreshed daily from Search Console data.',
        ),
        next_actions: first
          ? [
              {
                tool: 'ship_task',
                args: { task_id: first.task_id },
                why: 'After deploying the fix, log it to get a verdict',
              },
            ]
          : [],
      });
    },
  }),
  siteTool({
    name: 'explain_change',
    description:
      'Why clicks moved on a page or the whole site: ranks causes (own change, Google update, rankings, CTR, demand, index, site-wide, seasonality) with confidence and evidence. Default: the last 28 days vs the 28 before; period sets the after window.',
    input: z.object({ url: urlArg, period: Period.optional() }),
    run: async (args, ctx, domain) => {
      const after = args.period ?? (await q.dataWindow(ctx.t)).cur;
      const days = daysBetween(after.from, after.to) + 1;
      const path = args.url ? normalizePath(args.url) : null;
      const signal = {
        site: domain,
        path,
        before: { from: addDays(after.from, -days), to: addDays(after.from, -1) },
        after,
      };
      const r = await explain(ctx.t, signal);
      const { d, target } = r.ctx;
      const refs = r.evidence.map((e) =>
        ev(e.site, e.kind as 'series' | 'rows', e.params, evidenceLabel(e.params)),
      );
      const top = r.causes[0];
      const where = path ?? domain;
      return respond({
        site: domain,
        summary: top
          ? `${where}, clicks ${pct(d.clicks)}: ${top.title}.`
          : r.spike
            ? `${where}, clicks ${pct(d.clicks)}: back to the usual level after a ${spikeText(r.spike)}, not a drop.`
            : `${where}, clicks ${pct(d.clicks)}: ${d.loss > 0.1 ? 'no checked cause fits' : 'no drop to explain'}.`,
        data: {
          signal,
          clicks: { before: target.before.clicks, after: target.after.clicks },
          impressions: { before: target.before.impressions, after: target.after.impressions },
          drop_shares: {
            impressions: round2(d.shares.impressions),
            position: round2(d.shares.position),
            ctr: round2(d.shares.ctr),
          },
          position: {
            fixed: d.mix.fixed === null ? null : round2(d.mix.fixed),
            query_mix: d.mix.mix === null ? null : round2(d.mix.mix),
            no_data_queries: d.mix.noData.length,
          },
          causes: r.causes,
          ruled_out: r.ruled_out,
          spike: r.spike,
        },
        evidence: refs,
        data_status: target.before.impressions || target.after.impressions ? 'ok' : 'no_data',
        next_actions: top?.next_actions ?? [],
      });
    },
  }),
  tool({
    name: 'get_verdict',
    description:
      'Verdict on a logged change: helped, hurt, no_effect, inconclusive, or measuring with the day count. Clicks are judged against what the rest of the site predicts; title and description changes on CTR. AI-answer changes: metric ai_share, pct in share points (0.15 = +15 pp).',
    input: z.object({ change_id: z.string() }),
    run: async ({ change_id }, ctx, scope) => {
      const v = await q.getVerdict(ctx.t, change_id);
      if (!v)
        return fail(
          'not_found',
          `No change ${change_id}; ids come from log_change or list_changes.`,
        );
      if (!scope.allowed.has(v.change.site))
        return fail('forbidden_site', `This key does not read ${v.change.site}.`);
      return respond({
        site: v.change.site,
        summary: `${v.change.title}: ${v.ready ? `${v.outcome}. ` : ''}${v.reason}`,
        data: v,
        data_status: v.ready ? 'ok' : 'partial',
      });
    },
  }),
  tool({
    name: 'ship_task',
    write: true,
    description:
      'Marks a task (T-12) shipped: logs the change and moves the task to measuring; the 28-day verdict closes it. expect: the metric the verdict judges.',
    input: z.object({
      task_id: z.string().regex(/^T-\d+$/),
      summary: z.string().min(3).max(200),
      url: urlArg,
      kind: ChangeKind.default('other'),
      deployed_at: deployedAt,
      pr: prArg,
      commit: z.string().max(80).optional(),
      expect: z
        .object({ metric: z.enum(['clicks', 'ctr']), pct: z.number().min(-1).max(10) })
        .optional(),
    }),
    run: async (args, ctx, scope) => {
      const task = await q.getTask(ctx.t, args.task_id);
      if (!task) return fail('not_found', `No task ${args.task_id}.`);
      if (!scope.allowed.has(task.site))
        return fail('forbidden_site', `This key does not read ${task.site}.`);
      const r = await q.shipTask(
        ctx.t,
        args.task_id,
        {
          path: args.url ? normalizePath(args.url) : null,
          kind: args.kind,
          summary: args.summary,
          actor: ctx.key.name,
          date: args.deployed_at ?? today(),
          commit: args.commit,
          pr: args.pr,
          pending: args.pr !== undefined && args.deployed_at === undefined,
        },
        args.expect,
      );
      if ('error' in r) return fail('conflict', r.error);
      await scheduleVerdict(ctx, r.change);
      return respond({
        site: task.site,
        summary: `${args.task_id} is measuring; ${verdictLine(r.change)}`,
        data: { task_id: args.task_id, ...changeData(r.change) },
        next_actions: [
          { tool: 'get_verdict', args: { change_id: r.change.id }, why: 'Progress so far' },
        ],
      });
    },
  }),
  tool({
    name: 'claim_task',
    write: true,
    description:
      'Claims a task (T-12) for a run for 6 hours so two runs never do the same work; claiming again with the same run_id extends the claim.',
    input: z.object({
      task_id: z.string().regex(/^T-\d+$/),
      run_id: z.string().min(1).max(80),
    }),
    run: async (args, ctx, scope) => {
      const task = await q.getTask(ctx.t, args.task_id);
      if (!task) return fail('not_found', `No task ${args.task_id}.`);
      if (!scope.allowed.has(task.site))
        return fail('forbidden_site', `This key does not read ${task.site}.`);
      const r = await q.claimTask(ctx.t, args.task_id, args.run_id);
      if ('error' in r) return fail('conflict', r.error);
      return respond({
        site: task.site,
        summary: `${args.task_id} is yours until ${r.claimedUntil}.`,
        data: { task_id: args.task_id, run_id: args.run_id, claimed_until: r.claimedUntil },
        next_actions: [
          {
            tool: 'ship_task',
            args: { task_id: args.task_id },
            why: 'Log the edit and start the verdict',
            after: 'the change is live',
          },
        ],
      });
    },
  }),
  tool({
    name: 'review_change',
    write: true,
    description:
      'Records what happened after a verdict: kept the change, reverted it, or iterated, with an optional comment.',
    input: z.object({
      change_id: z.string(),
      outcome: z.enum(['kept', 'reverted', 'iterated']),
      comment: z.string().max(500).optional(),
    }),
    run: async (args, ctx, scope) => {
      const site = await q.changeSite(ctx.t, args.change_id);
      if (!site) return fail('not_found', `No change ${args.change_id}.`);
      if (!scope.allowed.has(site))
        return fail('forbidden_site', `This key does not read ${site}.`);
      const r = await q.reviewChange(ctx.t, args.change_id, args.outcome, args.comment);
      if (!r) return fail('not_found', `No change ${args.change_id}.`);
      return respond({
        site,
        summary: `Change ${args.change_id} marked ${args.outcome}.`,
        data: r,
      });
    },
  }),
  ...setupTools,
];
