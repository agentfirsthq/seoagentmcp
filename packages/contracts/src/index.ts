import { z } from 'zod';
import siteImportExample from '../fixtures/site-import.example.json' with { type: 'json' };

// Shared contracts for web, api, mcp and the fixtures; dates are ISO `YYYY-MM-DD`, timestamps ISO date-time in UTC.

// note: a short pattern keeps the generated JSON schema of every date argument small (tool descriptions have a size budget), calendar validity comes from the refine.
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => {
    const ms = Date.parse(`${d}T00:00:00Z`);
    return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(d);
  }, 'not a calendar date');
export const IsoDate = isoDate;
const isoTime = z.iso.datetime({ offset: true });
const domain = z.string().min(3);

export const SourceKind = z.enum(['gsc', 'bing', 'ga4', 'umami', 'cloudflare', 'crux']);
export type SourceKind = z.infer<typeof SourceKind>;

export const SourceStatus = z.object({
  kind: SourceKind,
  status: z.enum(['pending', 'backfilling', 'ok', 'broken', 'revoked']),
  external_id: z.string().nullable(),
  last_success_at: isoTime.nullable(),
  last_error: z.string().nullable(),
  backfill: z.object({ done: z.int().nonnegative(), total: z.int().positive() }).nullable(),
});
export type SourceStatus = z.infer<typeof SourceStatus>;

export const SiteHost = z.object({ host: z.string(), role: z.enum(['seo', 'analytics']) });
export type SiteHost = z.infer<typeof SiteHost>;

export const ContextEntry = z.object({
  key: z.string(),
  value: z.string(),
  locked: z.boolean(),
  updated_by: z.string().nullable(),
  updated_at: isoTime,
});
export type ContextEntry = z.infer<typeof ContextEntry>;

export const Site = z.object({
  id: z.uuid(),
  domain,
  display_name: z.string(),
  tags: z.array(z.string()),
  is_default: z.boolean(),
  status: z.enum(['active', 'paused']),
  hosts: z.array(SiteHost),
  sources: z.array(SourceStatus),
  context: z.array(ContextEntry),
  data_from: isoDate.nullable(),
  data_to: isoDate.nullable(),
  created_at: isoTime,
});
export type Site = z.infer<typeof Site>;

export const Period = z.object({ from: isoDate, to: isoDate });
export type Period = z.infer<typeof Period>;

/** A report window: the last `days` up to the newest data day, or fixed dates. The comparison is the same length right before it. */
export const Range = z.union([
  z.object({ days: z.int().min(1).max(540) }),
  Period.refine((p) => p.from <= p.to, 'from must not be after to'),
]);
export type Range = z.infer<typeof Range>;

export const Totals = z.object({
  clicks: z.int().nonnegative(),
  impressions: z.int().nonnegative(),
  ctr: z.number().min(0).max(1),
  position: z.number().positive().nullable(),
});
export type Totals = z.infer<typeof Totals>;

export const DataStatus = z.enum(['ok', 'partial', 'stale', 'backfilling', 'no_data']);
export type DataStatus = z.infer<typeof DataStatus>;

export const Summary = z.object({
  site: domain,
  period: Period,
  compare: Period,
  current: Totals,
  previous: Totals,
  data_status: DataStatus,
  partial_days: z.int().nonnegative(),
});
export type Summary = z.infer<typeof Summary>;

export const BingSite = z.object({
  clicks: z.int().nonnegative(),
  impressions: z.int().nonnegative(),
  clicks_delta: z.number().nullable(),
  impressions_delta: z.number().nullable(),
  crawl: z
    .object({
      crawled_pages: z.int().nonnegative(),
      errors: z.int().nonnegative(),
      blocked_by_robots: z.int().nonnegative(),
      in_index: z.int().nonnegative().nullable(),
    })
    .nullable(),
});
export type BingSite = z.infer<typeof BingSite>;

export const BingPage = z.object({
  clicks: z.int().nonnegative(),
  impressions: z.int().nonnegative(),
  clicks_delta: z.number().nullable(),
  position: z.number().positive().nullable(),
});
export type BingPage = z.infer<typeof BingPage>;

export const Vital = z.object({
  p75: z.number().nonnegative(),
  rating: z.enum(['good', 'needs_improvement', 'poor']),
  good: z.number().min(0).max(1),
  needs_improvement: z.number().min(0).max(1),
  poor: z.number().min(0).max(1),
});
export type Vital = z.infer<typeof Vital>;

export const FormFactorVitals = z.object({
  lcp: Vital.nullable(),
  inp: Vital.nullable(),
  cls: Vital.nullable(),
});
export type FormFactorVitals = z.infer<typeof FormFactorVitals>;

export const WebVitals = z.object({
  collected: isoDate,
  period_to: isoDate.nullable(),
  phone: FormFactorVitals.nullable(),
  desktop: FormFactorVitals.nullable(),
});
export type WebVitals = z.infer<typeof WebVitals>;

export const SummaryDetail = Summary.extend({
  bing: BingSite.nullable(),
  core_web_vitals: WebVitals.nullable(),
});
export type SummaryDetail = z.infer<typeof SummaryDetail>;

export const Metric = z.enum(['clicks', 'impressions', 'ctr', 'position']);
export type Metric = z.infer<typeof Metric>;

export const VerdictMetric = z.enum([...Metric.options, 'ai_share']);
export type VerdictMetric = z.infer<typeof VerdictMetric>;

export const MetricSeries = z.object({
  site: domain,
  metric: Metric,
  period: Period,
  points: z.array(z.object({ date: isoDate, value: z.number() })),
  partial_from: isoDate.nullable(),
});
export type MetricSeries = z.infer<typeof MetricSeries>;

/** Relative change vs the compare period, as a fraction (−0.18 = −18%); null if no base. */
const delta = z.number().nullable();

export const PageRow = z.object({
  site: domain,
  path: z.string().startsWith('/'),
  clicks: z.int().nonnegative(),
  impressions: z.int().nonnegative(),
  ctr: z.number().min(0).max(1),
  position: z.number().positive().nullable(),
  clicks_delta: delta,
  queries: z.int().nonnegative(),
});
export type PageRow = z.infer<typeof PageRow>;

const count = z.int().nonnegative();

export const PageDetail = PageRow.extend({
  period: Period,
  ai_referrals: z
    .object({
      sessions: count,
      sessions_delta: delta,
      by_assistant: z.array(z.object({ assistant: z.string(), sessions: count })),
    })
    .nullable(),
  ai_crawlers: z
    .object({
      requests: count,
      for_users: count,
      for_search: count,
      for_training: count,
      by_bot: z.array(
        z.object({
          bot: z.string(),
          category: z.enum(['user', 'index', 'training']),
          requests: count,
        }),
      ),
    })
    .nullable(),
  google_ai: z
    .object({ clicks: count, impressions: count, clicks_delta: delta })
    .nullable()
    .describe('Clicks and impressions in Google AI Overviews and AI Mode; no position.'),
  bing: BingPage.nullable(),
  core_web_vitals: WebVitals.nullable(),
});
export type PageDetail = z.infer<typeof PageDetail>;

const share = z.number().min(0).max(1).nullable();
const AiStats = z.object({
  runs: count,
  ok: count,
  coverage: share,
  mentioned: count,
  cited: count,
  mention_share: share,
  cited_share: share,
  visible_share: share,
  recommended_share: share,
});

export const AiEngine = z.enum([
  'chatgpt',
  'perplexity',
  'gemini',
  'claude',
  'copilot',
  'google_aio',
  'google_ai_mode',
]);
export type AiEngine = z.infer<typeof AiEngine>;

const AiTally = z.object({ date: z.string(), prompts: count, hits: count });

export const AiAnswers = z.object({
  site: domain,
  answers: count,
  checked_at: isoDate.nullable(),
  stale: z.boolean(),
  headline: z.object({ non_brand: AiStats, brand: AiStats }),
  trend: z.array(
    z.object({ engine: AiEngine, date: isoDate, prompts: count, visible: count, cited: count }),
  ),
  changes: z.array(z.object({ date: isoDate, title: z.string() })),
  engines: z.array(
    z.object({
      engine: AiEngine,
      collectors: z.array(z.enum(['agent', 'provider'])),
      models: z.array(z.string()),
      latest: AiTally,
      previous: AiTally.nullable(),
      gained: z.array(z.string()),
      lost: z.array(z.string()),
      new_hosts: z.array(z.string()).default([]),
      competitors: z.array(z.object({ host: z.string(), answers: count })),
    }),
  ),
  prompts: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      intent: z.enum(['choose', 'compare', 'alternatives', 'how', 'brand']),
      origin: z.enum(['observed', 'generated']),
      brand: z.boolean(),
      query: z.string().nullable(),
      demand: count.nullable(),
      checked: isoDate.nullable(),
      result: z.record(z.string(), z.string()),
      rate: z.record(z.string(), z.object({ hits: count, passes: count })).default({}),
    }),
  ),
  share_of_voice: z
    .array(z.object({ name: z.string(), own: z.boolean(), answers: count, share: z.number() }))
    .default([]),
  sources: z
    .array(
      z.object({
        domain: z.string(),
        type: z.enum(['listing', 'forum', 'media', 'competitor', 'other']),
        prompts: count,
        competitors: count,
        site: count,
      }),
    )
    .default([]),
  ai_visits: z
    .object({
      sessions: count,
      sessions_delta: z.number().nullable(),
      by_assistant: z.array(z.object({ assistant: z.string(), sessions: count })),
      pages: z.array(z.object({ path: z.string(), sessions: count })),
    })
    .nullable()
    .default(null),
  open_prompts: z
    .array(z.object({ prompt_id: z.string(), text: z.string(), demand: count.nullable() }))
    .default([]),
  new_competitors: z
    .array(z.object({ name: z.string(), prompts: count, answers: count }))
    .default([]),
  wrong_claims: z
    .array(
      z.object({
        fact_key: z.string(),
        answers: count,
        engines: z.array(z.string()),
        source: z.enum(['own', 'third_party']).nullable(),
        example: z.string(),
      }),
    )
    .default([]),
  cited_pages: z.array(
    z.object({
      path: z.string(),
      cited: z.string(),
      cited_answers: count,
      oai_search_bot: z.string().nullable(),
      chatgpt_user: z.string().nullable(),
      bing: z.string().nullable(),
    }),
  ),
});
export type AiAnswers = z.infer<typeof AiAnswers>;

export const AiPromptRuns = z.object({
  site: domain,
  prompt: z.object({
    id: z.string(),
    text: z.string(),
    intent: z.enum(['choose', 'compare', 'alternatives', 'how', 'brand']),
  }),
  runs: z.array(
    z.object({
      engine: AiEngine,
      locale: z.string(),
      at: z.string(),
      outcome: z.string(),
      text: z.string(),
      competitors: z.array(z.string()),
      links: z.array(z.string()),
    }),
  ),
});
export type AiPromptRuns = z.infer<typeof AiPromptRuns>;

export const QueryRow = z.object({
  site: domain,
  query: z.string(),
  clicks: z.int().nonnegative(),
  impressions: z.int().nonnegative(),
  ctr: z.number().min(0).max(1),
  position: z.number().positive().nullable(),
  position_delta: z.number().nullable(),
  clicks_delta: delta,
  top_path: z.string().nullable(),
});
export type QueryRow = z.infer<typeof QueryRow>;

export const Outcome = z.enum(['helped', 'hurt', 'no_effect', 'inconclusive', 'measuring']);
export type Outcome = z.infer<typeof Outcome>;

export const ChangeKind = z.enum([
  'title',
  'description',
  'h1',
  'content',
  'internal_links',
  'redirect',
  'canonical',
  'robots',
  'schema',
  'template',
  'other',
]);
export type ChangeKind = z.infer<typeof ChangeKind>;

export const Change = z.object({
  id: z.string(),
  site: domain,
  date: isoDate,
  title: z.string(),
  note: z.string().nullable(),
  paths: z.array(z.string()),
  source: z.enum(['manual', 'agent', 'page_watch', 'import', 'deploy']),
  commit: z.string().nullable(),
  created_by: z.string().nullable(),
  pr: z.int().nullable().default(null),
  pending: z.boolean().default(false),
  verdict: Outcome.nullable(),
  verdict_metric: VerdictMetric.nullable().default(null),
});
export type Change = z.infer<typeof Change>;

export const RivalPage = z.object({
  site: domain,
  rival: z.string(),
  url: z.string(),
  title: z.string().nullable(),
  first_seen: isoDate,
  lastmod: isoDate.nullable(),
  change: z.enum(['new_page', 'title', 'h1', 'content']).nullable(),
  changed_at: isoDate.nullable(),
  queries: z.int().nonnegative(),
  top_query: z.string().nullable(),
  position: z.int().positive().nullable(),
});
export type RivalPage = z.infer<typeof RivalPage>;

export const RivalRead = z.object({
  site: domain,
  rival: z.string(),
  checked_at: isoDate.nullable(),
  pages: z.int().nonnegative(),
  error: z.string().nullable(),
});
export type RivalRead = z.infer<typeof RivalRead>;

export const Verdict = z.object({
  id: z.string(),
  change_id: z.string(),
  site: domain,
  metric: VerdictMetric,
  window_days: z.int().positive(),
  day: z.int().nonnegative(),
  before: z.array(z.number()),
  after: z.array(z.number()),
  expected: z.array(z.number()),
  pct: z.number(),
  z: z.number(),
  outcome: Outcome,
  decided_at: isoTime.nullable(),
});
export type Verdict = z.infer<typeof Verdict>;

export const EvidenceRef = z.object({
  id: z.string().regex(/^ev_(series|rows|event|change|update)_[a-z2-7]+$/),
  kind: z.enum(['series', 'rows', 'event', 'change', 'update']),
  label: z.string(),
});
export type EvidenceRef = z.infer<typeof EvidenceRef>;

export const AgentKind = z.enum(['claude', 'cursor', 'codex', 'chatgpt', 'other']);
export type AgentKind = z.infer<typeof AgentKind>;

export const TaskStatus = z.enum([
  'new',
  'agent',
  'blocked',
  'snoozed',
  'measuring',
  'done',
  'dismissed',
]);
export type TaskStatus = z.infer<typeof TaskStatus>;

export const TaskLever = z.enum([
  'snippet',
  'content',
  'indexing',
  'hreflang',
  'links',
  'query_intent',
  'revert',
  'site',
  'ai',
]);
export type TaskLever = z.infer<typeof TaskLever>;

export const Task = z.object({
  id: z.string().regex(/^T-\d+$/),
  site: domain,
  title: z.string(),
  why: z.string(),
  status: TaskStatus,
  kind: z.enum(['drop', 'opportunity', 'source', 'index', 'spend', 'change']),
  created_by: z.string(),
  assignee: z.string().nullable(),
  action: z.string().nullable(),
  lever: TaskLever.nullable().default(null),
  hypothesis: z.string().nullable().default(null),
  reason: z.string().nullable().default(null),
  until: IsoDate.nullable().default(null),
  facts: z.array(z.object({ label: z.string(), value: z.string() })),
  evidence: z.array(EvidenceRef),
  change_id: z.string().nullable(),
  outcome: Outcome.nullable(),
  timeline: z.array(z.object({ who: z.string(), at: isoTime, text: z.string() })),
  created_at: isoTime,
  updated_at: isoTime,
});
export type Task = z.infer<typeof Task>;

export const Alert = z.object({
  id: z.string(),
  site: domain,
  kind: z.enum(['drop', 'spike', 'source_broken', 'index', 'other']),
  metric: Metric.nullable(),
  z: z.number().nullable(),
  detail: z.string(),
  cause: z.string().nullable(),
  sent_at: isoTime,
});
export type Alert = z.infer<typeof Alert>;

export const Opportunity = z.object({
  site: domain,
  query: z.string(),
  path: z.string().nullable(),
  position: z.number().positive(),
  impressions: z.int().nonnegative(),
  clicks: z.int().nonnegative(),
  potential_clicks: z.int().nonnegative(),
});
export type Opportunity = z.infer<typeof Opportunity>;

export const AgentClient = z.object({
  id: z.string(),
  name: z.string(),
  kind: AgentKind,
  sites: z.array(domain),
  rights: z.object({ read: z.boolean(), tasks: z.boolean(), build: z.boolean() }),
  status: z.enum(['active', 'revoked']),
  last_call_at: isoTime.nullable(),
  connected_at: isoTime,
});
export type AgentClient = z.infer<typeof AgentClient>;

export const ErrorCode = z.enum([
  'site_ambiguous',
  'site_not_found',
  'forbidden_site',
  'scope_missing',
  'context_locked',
  'source_broken',
  'cost_estimate',
  'held_for_approval',
  'insufficient_balance',
  'rate_limited',
  'unsupported_format',
  'evidence_not_found',
  'not_found',
  'conflict',
  'not_configured',
  'invalid_input',
  'query_error',
  'query_timeout',
  'query_limit',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ToolCall = z.object({
  id: z.string(),
  client_id: z.string(),
  tool: z.string(),
  site: domain.nullable(),
  summary: z.string(),
  tokens: z.int().nonnegative(),
  cost_usd: z.number().nonnegative(),
  error: ErrorCode.nullable(),
  code: z.string().nullable().optional(),
  at: isoTime,
});
export type ToolCall = z.infer<typeof ToolCall>;

export const Budget = z.object({
  per_call_limit_usd: z.number().positive(),
  per_day_limit_usd: z.number().positive(),
  spent_today_usd: z.number().nonnegative(),
  spend_30d: z.array(z.object({ date: isoDate, usd: z.number().nonnegative() })),
});
export type Budget = z.infer<typeof Budget>;

export const GscProperty = z.object({
  property: z.string(),
  domain,
  clicks_28d: z.int().nonnegative(),
  impressions_28d: z.int().nonnegative(),
  merged: z.array(z.string()),
  added: z.boolean(),
});
export type GscProperty = z.infer<typeof GscProperty>;

const widget = {
  title: z.string(),
  span: z.union([z.literal(3), z.literal(4), z.literal(6), z.literal(8), z.literal(12)]),
};
const days = z.union([z.literal(28), z.literal(90)]);

export const Widget = z.discriminatedUnion('type', [
  z.object({
    ...widget,
    type: z.literal('metric'),
    measure: z.union([Metric, z.literal('tasks')]),
  }),
  z.object({ ...widget, type: z.literal('trend'), metrics: z.array(Metric).min(1).max(2), days }),
  z.object({
    ...widget,
    type: z.literal('table'),
    object: z.enum(['queries', 'pages']),
    view: z.enum(['top', 'dropping', 'growing', 'page2']),
    limit: z.int().min(1).max(20),
  }),
  z.object({ ...widget, type: z.literal('changes'), limit: z.int().min(1).max(20) }),
  z.object({ ...widget, type: z.literal('outcomes') }),
  z.object({ ...widget, type: z.literal('sites'), limit: z.int().min(1).max(20) }),
  z.object({ ...widget, type: z.literal('tasks'), limit: z.int().min(1).max(20) }),
]);
export type Widget = z.infer<typeof Widget>;

export const Dashboard = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string(),
  site: domain.nullable(),
  created_by: z.string(),
  prompt: z.string().nullable(),
  widgets: z.array(Widget).min(1),
  created_at: isoTime,
  updated_at: isoTime,
});
export type Dashboard = z.infer<typeof Dashboard>;

export const SharedDashboard = Dashboard.pick({
  id: true,
  title: true,
  site: true,
  widgets: true,
  updated_at: true,
});
export type SharedDashboard = z.infer<typeof SharedDashboard>;

export const SharedSite = Site.pick({ domain: true });
export type SharedSite = z.infer<typeof SharedSite>;
export const SharedChange = Change.pick({
  id: true,
  site: true,
  date: true,
  title: true,
  verdict: true,
});
export type SharedChange = z.infer<typeof SharedChange>;
export const SharedVerdict = Verdict.pick({
  change_id: true,
  metric: true,
  outcome: true,
  pct: true,
  day: true,
  window_days: true,
});
export type SharedVerdict = z.infer<typeof SharedVerdict>;
export const SharedTask = Task.pick({ id: true, site: true, title: true, status: true });
export type SharedTask = z.infer<typeof SharedTask>;

export const Share = z.object({
  id: z.string(),
  created_at: isoTime,
  expires_at: isoTime.nullable(),
});
export type Share = z.infer<typeof Share>;

export const IMPORT_FORMAT = 'seoagentmcp/site-import@1';
export const IMPORT_MAX_BYTES = 1_000_000;

const sitePath = z.string().startsWith('/').max(2000);
const line = (max: number) => z.string().trim().min(1).max(max);
const today = () => new Date().toISOString().slice(0, 10);

export const SiteImport = z.strictObject({
  format: z.literal(IMPORT_FORMAT),
  site: domain,
  context: z
    .strictObject({
      product: line(2000),
      audience: line(2000),
      targets: line(2000),
      money_pages: z.array(sitePath).max(50),
      competitors: z.array(domain).max(50),
      dont_touch: z.array(sitePath).max(50),
      notes: line(2000),
    })
    .partial()
    .default({}),
  changes: z
    .array(
      z.strictObject({
        date: isoDate.refine((d) => d <= today(), 'date is in the future'),
        title: line(200),
        paths: z.array(sitePath).min(1).max(50),
        note: line(2000).optional(),
        commit: z
          .string()
          .regex(/^[0-9a-f]{7,40}$/)
          .optional(),
      }),
    )
    .max(1000)
    .default([]),
  tasks: z
    .array(
      z.strictObject({
        title: line(200),
        why: line(2000),
        paths: z.array(sitePath).max(50).optional(),
      }),
    )
    .max(100)
    .default([]),
  keywords: z
    .array(z.strictObject({ query: line(200), path: sitePath.optional() }))
    .max(500)
    .default([]),
});
export type SiteImport = z.infer<typeof SiteImport>;

const ImportCounts = z.object({
  context: z.int().nonnegative(),
  changes: z.int().nonnegative(),
  tasks: z.int().nonnegative(),
  keywords: z.int().nonnegative(),
});
export const ImportReport = z.object({
  dry_run: z.boolean(),
  created: ImportCounts,
  updated: ImportCounts,
  skipped: z.array(
    z.object({
      section: z.enum(['context', 'changes', 'tasks', 'keywords']),
      index: z.int().nonnegative(),
      reason: z.string(),
    }),
  ),
  verdict_ready: z.int().nonnegative(),
  verdict_change_ids: z.array(z.string()),
});
export type ImportReport = z.infer<typeof ImportReport>;

export { siteImportExample };

export const siteImportJsonSchema = () =>
  z.toJSONSchema(SiteImport, { io: 'input', unrepresentable: 'any' });

export const Evidence = EvidenceRef;

export const toolResponse = <T extends z.ZodType>(data: T) =>
  z.object({
    site: domain.optional(),
    summary: z.string(),
    data,
    evidence: z.array(EvidenceRef),
    next_actions: z.array(
      z.object({
        tool: z.string(),
        args: z.record(z.string(), z.unknown()),
        why: z.string(),
        after: z.string().optional(),
      }),
    ),
    data_status: DataStatus,
    cursor: z.string().optional(),
    tokens: z.int().nonnegative(),
    cost_usd: z.number().nonnegative().optional(),
    error: z
      .object({
        code: ErrorCode,
        message: z.string(),
        candidates: z.array(z.string()).optional(),
        approve_url: z.url().optional(),
      })
      .optional(),
  });
export type ToolResponse<T> = Omit<z.infer<ReturnType<typeof toolResponse>>, 'data'> & { data: T };

export * from './datasource.ts';
export { evidenceId } from './evidence.ts';
export * from './tuning.ts';
