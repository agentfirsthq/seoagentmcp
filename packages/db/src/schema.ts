import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
} from 'drizzle-orm/sqlite-core';

// One D1 database per installation, one owner: no workspace column anywhere. Dates are ISO
// `YYYY-MM-DD` text, timestamps ISO text in UTC, so string order is time order.
// ctr is never stored: clicks / impressions at read time; position aggregates as
// sum(position * impressions) / sum(impressions).

export const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const createdAt = () => text('created_at').notNull().default(now);
const siteId = () =>
  text('site_id')
    .notNull()
    .references(() => sites.id, { onDelete: 'cascade' });
const json = <T>(name: string, empty: '[]' | '{}') =>
  text(name, { mode: 'json' })
    .$type<T>()
    .notNull()
    .default(sql.raw(`'${empty}'`));

const gscCounts = (table: string) => [
  check(`${table}_clicks`, sql`clicks >= 0`),
  check(`${table}_impressions`, sql`impressions >= 0`),
];
const gscChecks = (table: string) => [
  ...gscCounts(table),
  check(`${table}_position`, sql`position > 0`),
];
const gscMetrics = () => ({
  clicks: integer('clicks').notNull(),
  impressions: integer('impressions').notNull(),
  position: real('position'),
});
const final = () => integer('final', { mode: 'boolean' }).notNull().default(true);

export const sites = sqliteTable(
  'sites',
  {
    id: id(),
    domain: text('domain').notNull().unique(),
    displayName: text('display_name').notNull(),
    tags: json<string[]>('tags', '[]'),
    repoHints: json<Record<string, unknown>>('repo_hints', '{}'),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    status: text('status').notNull().default('active'),
    createdAt: createdAt(),
  },
  (t) => [check('sites_status', sql`${t.status} in ('active', 'paused')`)],
);

export const siteHosts = sqliteTable(
  'site_hosts',
  {
    siteId: siteId(),
    host: text('host').notNull().unique(),
    role: text('role').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.host] }),
    check('site_hosts_role', sql`${t.role} in ('seo', 'analytics')`),
  ],
);

export const sources = sqliteTable(
  'sources',
  {
    id: id(),
    siteId: siteId(),
    kind: text('kind').notNull(),
    externalId: text('external_id'),
    accountId: text('account_id'),
    status: text('status').notNull().default('pending'),
    lastSuccessAt: text('last_success_at'),
    lastError: text('last_error'),
    meta: json<Record<string, unknown>>('meta', '{}'),
  },
  (t) => [
    unique('sources_site_kind').on(t.siteId, t.kind),
    check('sources_kind', sql`${t.kind} in ('gsc', 'bing', 'ga4', 'umami', 'cloudflare', 'crux')`),
    check(
      'sources_status',
      sql`${t.status} in ('pending', 'backfilling', 'ok', 'broken', 'revoked')`,
    ),
  ],
);

export const siteContext = sqliteTable(
  'site_context',
  {
    siteId: siteId(),
    key: text('key').notNull(),
    value: text('value').notNull(),
    locked: integer('locked', { mode: 'boolean' }).notNull().default(false),
    updatedBy: text('updated_by'),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.key] })],
);

export const pageSnapshots = sqliteTable(
  'page_snapshots',
  {
    siteId: siteId(),
    path: text('path').notNull(),
    snapshot: text('snapshot', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    checkedAt: text('checked_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.path] })],
);

export const collectRuns = sqliteTable(
  'collect_runs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sourceId: text('source_id').references(() => sources.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    day: text('day'),
    status: text('status').notNull(),
    rows: integer('rows'),
    error: text('error'),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at'),
  },
  (t) => [index('collect_runs_source_day').on(t.sourceId, t.day)],
);

/**
 * Three grains, each from its own Search Console request: site × day, page × day, page × query × day.
 * They never sum into each other: GSC hides anonymized queries, so query rows add up to less than
 * the page, and pages to more than the site (one result can show several pages).
 */
export const gscDaily = sqliteTable(
  'gsc_daily',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    path: text('path').notNull(),
    query: text('query').notNull(),
    clicks: integer('clicks').notNull(),
    impressions: integer('impressions').notNull(),
    position: real('position').notNull(),
    final: final(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.date, t.path, t.query] }),
    index('gsc_daily_site_path_date').on(t.siteId, t.path, t.date),
    index('gsc_daily_site_query_date').on(t.siteId, t.query, t.date),
    ...gscChecks('gsc_daily'),
    check('gsc_daily_query', sql`query <> ''`),
  ],
);

export const gscPageDaily = sqliteTable(
  'gsc_page_daily',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    path: text('path').notNull(),
    clicks: integer('clicks').notNull(),
    impressions: integer('impressions').notNull(),
    position: real('position').notNull(),
    final: final(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.date, t.path] }), ...gscChecks('gsc_page_daily')],
);

export const gscSiteDaily = sqliteTable(
  'gsc_site_daily',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    clicks: integer('clicks').notNull(),
    impressions: integer('impressions').notNull(),
    position: real('position').notNull(),
    final: final(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.date] }), ...gscChecks('gsc_site_daily')],
);

/**
 * Slices collected only from final data. Position is null where GSC reports none (Discover,
 * Google News) or the row has no impressions.
 */
export const gscBreakdownDaily = sqliteTable(
  'gsc_breakdown_daily',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    dimension: text('dimension').notNull(),
    key: text('key').notNull(),
    ...gscMetrics(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.date, t.dimension, t.key] }),
    check('gsc_breakdown_dimension', sql`dimension in ('country', 'device', 'type', 'appearance')`),
    ...gscCounts('gsc_breakdown_daily'),
  ],
);

export const gscDeviceDaily = sqliteTable(
  'gsc_device_daily',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    path: text('path').notNull(),
    device: text('device').notNull(),
    ...gscMetrics(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.date, t.path, t.device] }),
    ...gscCounts('gsc_device_daily'),
  ],
);

export const gscTypeDaily = sqliteTable(
  'gsc_type_daily',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    type: text('type').notNull(),
    path: text('path').notNull(),
    query: text('query').notNull(),
    ...gscMetrics(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.date, t.type, t.path, t.query] }),
    check('gsc_type_daily_type', sql`type in ('image', 'video')`),
    ...gscCounts('gsc_type_daily'),
  ],
);

export const gscAppearanceDaily = sqliteTable(
  'gsc_appearance_daily',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    appearance: text('appearance').notNull(),
    path: text('path').notNull(),
    ...gscMetrics(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.date, t.appearance, t.path] }),
    ...gscCounts('gsc_appearance_daily'),
  ],
);

/** The last 48 hours by hour (UTC ISO, `YYYY-MM-DDTHH:00:00.000Z`), replaced on every run. */
export const gscHourly = sqliteTable(
  'gsc_hourly',
  {
    siteId: siteId(),
    hour: text('hour').notNull(),
    ...gscMetrics(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.hour] }), ...gscCounts('gsc_hourly')],
);

export const indexStatus = sqliteTable(
  'index_status',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    path: text('path').notNull(),
    verdict: text('verdict'),
    coverageState: text('coverage_state'),
    indexingState: text('indexing_state'),
    robotsTxtState: text('robots_txt_state'),
    pageFetchState: text('page_fetch_state'),
    lastCrawlTime: text('last_crawl_time'),
    googleCanonical: text('google_canonical'),
    userCanonical: text('user_canonical'),
    richVerdict: text('rich_verdict'),
    richTypes: text('rich_types'),
    richIssues: text('rich_issues'),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.date, t.path] }),
    index('index_status_site_verdict').on(t.siteId, t.date, t.verdict),
  ],
);

export const gscSitemaps = sqliteTable(
  'gsc_sitemaps',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    url: text('url').notNull(),
    lastSubmitted: text('last_submitted'),
    lastDownloaded: text('last_downloaded'),
    isPending: integer('is_pending', { mode: 'boolean' }).notNull().default(false),
    isIndex: integer('is_index', { mode: 'boolean' }).notNull().default(false),
    errors: integer('errors').notNull().default(0),
    warnings: integer('warnings').notNull().default(0),
    submitted: integer('submitted'),
    indexed: integer('indexed'),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.date, t.url] })],
);

const sourceId = () =>
  text('source_id')
    .notNull()
    .references(() => sources.id, { onDelete: 'cascade' });

/**
 * Analytics sources (Umami, GA4) per page and day. A column the source does not report stays null:
 * Umami has no engaged sessions or conversions, and Umami v2 reports only users.
 */
export const analyticsDaily = sqliteTable(
  'analytics_daily',
  {
    siteId: siteId(),
    sourceId: sourceId(),
    date: text('date').notNull(),
    path: text('path').notNull(),
    users: integer('users').notNull(),
    sessions: integer('sessions'),
    engagedSessions: integer('engaged_sessions'),
    views: integer('views'),
    conversions: integer('conversions'),
  },
  (t) => [
    primaryKey({ columns: [t.sourceId, t.date, t.path] }),
    index('analytics_daily_site_path_date').on(t.siteId, t.path, t.date),
  ],
);

/**
 * Entry pages per referrer and day. `referrer` is the referring host, or `utm_source=<value>` for
 * AI assistants that send no referrer; `ai_assistant` names the assistant when there is one.
 */
export const referrerDaily = sqliteTable(
  'referrer_daily',
  {
    siteId: siteId(),
    sourceId: sourceId(),
    date: text('date').notNull(),
    path: text('path').notNull(),
    referrer: text('referrer').notNull(),
    referrerGroup: text('referrer_group').notNull(),
    aiAssistant: text('ai_assistant'),
    sessions: integer('sessions').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.sourceId, t.date, t.path, t.referrer] }),
    index('referrer_daily_site_date').on(t.siteId, t.date, t.referrerGroup),
    check(
      'referrer_daily_group',
      sql`${t.referrerGroup} in ('google', 'bing', 'yandex', 'duckduckgo', 'ai', 'direct', 'other')`,
    ),
  ],
);

/** AI crawler requests per path and day from Cloudflare: fetches for a user, a search index, or training. */
export const aiCrawlerDaily = sqliteTable(
  'ai_crawler_daily',
  {
    siteId: siteId(),
    sourceId: sourceId(),
    date: text('date').notNull(),
    path: text('path').notNull(),
    bot: text('bot').notNull(),
    category: text('category').notNull(),
    requests: integer('requests').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.sourceId, t.date, t.path, t.bot] }),
    index('ai_crawler_daily_site_path_date').on(t.siteId, t.path, t.date),
    check('ai_crawler_daily_category', sql`${t.category} in ('user', 'index', 'training')`),
  ],
);

/**
 * Bing Webmaster Tools. The site series is daily; page and query stats come in the weekly grain
 * Bing returns, dated by the day Bing gives. A position of null means Bing sent none.
 */
export const bingSiteDaily = sqliteTable(
  'bing_site_daily',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    clicks: integer('clicks').notNull(),
    impressions: integer('impressions').notNull(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.date] }), ...gscCounts('bing_site_daily')],
);

export const bingPageStats = sqliteTable(
  'bing_page_stats',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    path: text('path').notNull(),
    clicks: integer('clicks').notNull(),
    impressions: integer('impressions').notNull(),
    position: real('position'),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.date, t.path] }), ...gscCounts('bing_page_stats')],
);

export const bingQueryStats = sqliteTable(
  'bing_query_stats',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    query: text('query').notNull(),
    clicks: integer('clicks').notNull(),
    impressions: integer('impressions').notNull(),
    position: real('position'),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.date, t.query] }), ...gscCounts('bing_query_stats')],
);

/** Bing's crawl counters per day: pages crawled, errors by kind, and what the index holds. */
export const bingCrawlDaily = sqliteTable(
  'bing_crawl_daily',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    inIndex: integer('in_index').notNull(),
    inLinks: integer('in_links').notNull(),
    crawledPages: integer('crawled_pages').notNull(),
    crawlErrors: integer('crawl_errors').notNull(),
    code2xx: integer('code_2xx').notNull(),
    code301: integer('code_301').notNull(),
    code302: integer('code_302').notNull(),
    code4xx: integer('code_4xx').notNull(),
    code5xx: integer('code_5xx').notNull(),
    blockedByRobots: integer('blocked_by_robots').notNull(),
    dnsFailures: integer('dns_failures').notNull(),
    connectionTimeout: integer('connection_timeout').notNull(),
    otherCodes: integer('other_codes').notNull(),
    containsMalware: integer('contains_malware').notNull(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.date] })],
);

/**
 * Chrome UX Report snapshots: `date` is the day collected, `path` is '' for the whole origin.
 * `*_p75` is milliseconds (CLS unitless); `*_good/ni/poor` are the shares of page loads, 0..1.
 */
export const cruxWeekly = sqliteTable(
  'crux_weekly',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    path: text('path').notNull(),
    formFactor: text('form_factor').notNull(),
    periodTo: text('period_to'),
    lcpP75: real('lcp_p75'),
    lcpGood: real('lcp_good'),
    lcpNi: real('lcp_ni'),
    lcpPoor: real('lcp_poor'),
    inpP75: real('inp_p75'),
    inpGood: real('inp_good'),
    inpNi: real('inp_ni'),
    inpPoor: real('inp_poor'),
    clsP75: real('cls_p75'),
    clsGood: real('cls_good'),
    clsNi: real('cls_ni'),
    clsPoor: real('cls_poor'),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.date, t.path, t.formFactor] }),
    check('crux_weekly_form_factor', sql`${t.formFactor} in ('phone', 'desktop')`),
  ],
);

export const changes = sqliteTable(
  'changes',
  {
    id: id(),
    siteId: siteId(),
    date: text('date').notNull(),
    title: text('title').notNull(),
    note: text('note'),
    paths: json<string[]>('paths', '[]'),
    kind: text('kind').notNull().default('other'),
    source: text('source').notNull().default('manual'),
    commit: text('commit'),
    pr: integer('pr'),
    pending: integer('pending', { mode: 'boolean' }).notNull().default(false),
    createdBy: text('created_by'),
    idempotencyKey: text('idempotency_key').unique(),
    review: text('review'),
    reviewNote: text('review_note'),
    reviewedAt: text('reviewed_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('changes_site_date').on(t.siteId, t.date),
    check(
      'changes_source',
      sql`${t.source} in ('manual', 'agent', 'page_watch', 'import', 'deploy')`,
    ),
    check(
      'changes_kind',
      sql`${t.kind} in ('title', 'description', 'h1', 'content', 'internal_links', 'redirect', 'canonical', 'robots', 'schema', 'template', 'other')`,
    ),
    check(
      'changes_review',
      sql`${t.review} is null or ${t.review} in ('kept', 'reverted', 'iterated')`,
    ),
  ],
);

export const runners = sqliteTable('runners', {
  siteId: siteId().primaryKey(),
  url: text('url').notNull(),
  token: text('token'),
  lastDispatchAt: text('last_dispatch_at'),
  lastError: text('last_error'),
  createdAt: createdAt(),
});
// Sitemap pages of rivals (and of the own site, domain = sites.domain) with the live-page
// fingerprint taken the last time the page was fetched.
export const rivalPages = sqliteTable(
  'rival_pages',
  {
    siteId: siteId(),
    domain: text('domain').notNull(),
    url: text('url').notNull(),
    firstSeen: text('first_seen').notNull(),
    lastSeen: text('last_seen').notNull(),
    lastmod: text('lastmod'),
    title: text('title'),
    h1: text('h1'),
    textHash: text('text_hash'),
    fetchedAt: text('fetched_at'),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.domain, t.url] }),
    index('rival_pages_first_seen').on(t.siteId, t.firstSeen),
  ],
);

export const rivalSitemaps = sqliteTable(
  'rival_sitemaps',
  {
    siteId: siteId(),
    domain: text('domain').notNull(),
    checkedAt: text('checked_at'),
    pages: integer('pages').notNull().default(0),
    error: text('error'),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.domain] })],
);

export const rivalChanges = sqliteTable(
  'rival_changes',
  {
    id: id(),
    siteId: siteId(),
    domain: text('domain').notNull(),
    url: text('url').notNull(),
    date: text('date').notNull(),
    field: text('field').notNull(),
    before: text('before'),
    after: text('after'),
    source: text('source').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('rival_changes_unique').on(t.siteId, t.url, t.field, t.date),
    index('rival_changes_site_date').on(t.siteId, t.date),
    check('rival_changes_field', sql`${t.field} in ('new_page', 'title', 'h1', 'content')`),
    check('rival_changes_source', sql`${t.source} in ('sitemap', 'live', 'wayback')`),
  ],
);

export const rivalRanks = sqliteTable(
  'rival_ranks',
  {
    siteId: siteId(),
    date: text('date').notNull(),
    query: text('query').notNull(),
    domain: text('domain').notNull(),
    url: text('url').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.date, t.query, t.domain] }),
    check('rival_ranks_position', sql`${t.position} > 0`),
  ],
);

export const trackedQueries = sqliteTable(
  'tracked_queries',
  {
    siteId: siteId(),
    query: text('query').notNull(),
    path: text('path'),
    createdBy: text('created_by'),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.query] })],
);

/** Monthly search volume the agent brought from its own tools (Keyword Planner, Google Ads). */
export const keywordDemand = sqliteTable(
  'keyword_demand',
  {
    siteId: siteId(),
    query: text('query').notNull(),
    volume: integer('volume').notNull(),
    source: text('source').notNull(),
    recordedAt: text('recorded_at').notNull().default(now),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.query] }),
    check('keyword_demand_volume', sql`volume >= 0`),
  ],
);

export const aiPrompts = sqliteTable(
  'ai_prompts',
  {
    id: id(),
    siteId: siteId(),
    text: text('text').notNull(),
    intent: text('intent').notNull(),
    origin: text('origin').notNull(),
    source: text('source').notNull().default('context'),
    segment: text('segment'),
    locales: json<string[]>('locales', '[]'),
    query: text('query'),
    demand: integer('demand'),
    isBrand: integer('is_brand', { mode: 'boolean' }).notNull().default(false),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    unique('ai_prompts_site_text').on(t.siteId, t.text),
    check(
      'ai_prompts_intent',
      sql`${t.intent} in ('choose', 'compare', 'alternatives', 'how', 'brand')`,
    ),
    check('ai_prompts_origin', sql`${t.origin} in ('observed', 'generated')`),
    check(
      'ai_prompts_source',
      sql`${t.source} in ('gsc', 'context', 'sales', 'support', 'community', 'other')`,
    ),
    check('ai_prompts_text', sql`${t.text} <> ''`),
  ],
);

export const aiAnswers = sqliteTable(
  'ai_answers',
  {
    id: id(),
    siteId: siteId(),
    promptId: text('prompt_id')
      .notNull()
      .references(() => aiPrompts.id, { onDelete: 'cascade' }),
    engine: text('engine').notNull(),
    locale: text('locale').notNull(),
    model: text('model'),
    surface: text('surface').notNull(),
    collector: text('collector').notNull(),
    status: text('status').notNull(),
    answeredAt: text('answered_at').notNull(),
    hour: text('hour').notNull(),
    text: text('text').notNull().default(''),
    citations: json<{ url: string; title?: string | undefined }[]>('citations', '[]'),
    brands: json<{ name: string; position: number; recommended: boolean }[]>('brands', '[]'),
    claims: json<
      { text: string; fact_key: string; verdict: string; source_url?: string | undefined }[]
    >('claims', '[]'),
    mentioned: integer('mentioned', { mode: 'boolean' }).notNull().default(false),
    cited: integer('cited', { mode: 'boolean' }).notNull().default(false),
    competitors: json<string[]>('competitors', '[]'),
    recommended: integer('recommended', { mode: 'boolean' }),
    loggedIn: integer('logged_in', { mode: 'boolean' }),
    costUsd: real('cost_usd').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    unique('ai_answers_slot').on(t.promptId, t.engine, t.locale, t.collector, t.hour),
    index('ai_answers_site_at').on(t.siteId, t.answeredAt),
    check('ai_answers_surface', sql`${t.surface} in ('ui', 'api')`),
    check('ai_answers_collector', sql`${t.collector} in ('agent', 'provider')`),
    check('ai_answers_status', sql`${t.status} in ('ok', 'failed', 'timeout', 'signed_out')`),
    check('ai_answers_cost', sql`${t.costUsd} >= 0`),
  ],
);

export const aiProviderTasks = sqliteTable(
  'ai_provider_tasks',
  {
    id: id(),
    siteId: siteId(),
    promptId: text('prompt_id')
      .notNull()
      .references(() => aiPrompts.id, { onDelete: 'cascade' }),
    engine: text('engine').notNull(),
    locale: text('locale').notNull(),
    providerTaskId: text('provider_task_id').notNull(),
    estimateUsd: real('estimate_usd').notNull(),
    status: text('status').notNull().default('pending'),
    error: text('error'),
    createdAt: createdAt(),
  },
  (t) => [
    index('ai_provider_tasks_status').on(t.status, t.createdAt),
    check('ai_provider_tasks_status', sql`${t.status} in ('pending', 'done', 'failed')`),
  ],
);

export const aioChecks = sqliteTable(
  'aio_checks',
  {
    siteId: siteId(),
    query: text('query').notNull(),
    date: text('date').notNull(),
    hasAio: integer('has_aio', { mode: 'boolean' }).notNull(),
    cited: integer('cited', { mode: 'boolean' }).notNull(),
    ourUrl: text('our_url'),
    sources: json<{ url: string; title?: string | undefined }[]>('sources', '[]'),
    costUsd: real('cost_usd').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.query, t.date] })],
);

export const verdicts = sqliteTable(
  'verdicts',
  {
    id: id(),
    changeId: text('change_id')
      .notNull()
      .references(() => changes.id, { onDelete: 'cascade' }),
    metric: text('metric').notNull().default('clicks'),
    windowDays: integer('window_days').notNull().default(14),
    day: integer('day').notNull(),
    before: json<number[]>('before', '[]'),
    after: json<number[]>('after', '[]'),
    expected: json<number[]>('expected', '[]'),
    pct: real('pct').notNull(),
    z: real('z').notNull(),
    outcome: text('outcome').notNull(),
    decidedAt: text('decided_at'),
  },
  (t) => [
    unique('verdicts_change_metric').on(t.changeId, t.metric, t.windowDays),
    check('verdicts_day', sql`${t.day} between 0 and ${t.windowDays}`),
    check(
      'verdicts_outcome',
      sql`${t.outcome} in ('helped', 'hurt', 'no_effect', 'inconclusive', 'measuring')`,
    ),
  ],
);

export const tasks = sqliteTable(
  'tasks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    siteId: siteId(),
    title: text('title').notNull(),
    why: text('why').notNull(),
    status: text('status').notNull().default('new'),
    kind: text('kind').notNull(),
    createdBy: text('created_by').notNull(),
    assignee: text('assignee'),
    claimedBy: text('claimed_by'),
    claimedUntil: text('claimed_until'),
    action: text('action'),
    lever: text('lever'),
    hypothesis: text('hypothesis'),
    reason: text('reason'),
    until: text('until'),
    facts: json<{ label: string; value: string }[]>('facts', '[]'),
    evidence: json<unknown[]>('evidence', '[]'),
    pages: json<
      {
        path: string;
        impressions: number;
        position: number | null;
        anchor: string;
        paragraph: string | null;
        linked?: boolean;
      }[]
    >('pages', '[]'),
    changeId: text('change_id').references(() => changes.id, { onDelete: 'set null' }),
    outcome: text('outcome'),
    timeline: json<{ who: string; at: string; text: string }[]>('timeline', '[]'),
    key: text('key').unique(),
    gain: real('gain'),
    expect: text('expect', { mode: 'json' }).$type<{ metric: 'clicks' | 'ctr'; pct: number }>(),
    createdAt: createdAt(),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    index('tasks_status').on(t.status),
    index('tasks_site').on(t.siteId),
    index('tasks_change').on(t.changeId),
    check(
      'tasks_status',
      sql`${t.status} in ('new', 'agent', 'blocked', 'snoozed', 'measuring', 'done', 'dismissed')`,
    ),
    check(
      'tasks_kind',
      sql`${t.kind} in ('drop', 'opportunity', 'source', 'index', 'spend', 'change')`,
    ),
  ],
);

export const alerts = sqliteTable(
  'alerts',
  {
    id: id(),
    siteId: siteId(),
    key: text('key').notNull(),
    kind: text('kind').notNull(),
    metric: text('metric'),
    z: real('z'),
    detail: text('detail').notNull(),
    cause: text('cause'),
    sentAt: text('sent_at').notNull(),
  },
  (t) => [
    unique('alerts_site_key').on(t.siteId, t.key),
    check('alerts_kind', sql`${t.kind} in ('drop', 'spike', 'source_broken', 'index', 'other')`),
  ],
);

/** One row per thing worth telling the owner, once per object and week (E11-01). */
export const events = sqliteTable(
  'events',
  {
    id: id(),
    siteId: siteId(),
    kind: text('kind').notNull(),
    objectKey: text('object_key').notNull(),
    payload: json<{ title: string; detail: string }>('payload', '{}'),
    week: text('week').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('events_once').on(t.siteId, t.kind, t.objectKey, t.week),
    index('events_week').on(t.week),
    check(
      'events_kind',
      sql`${t.kind} in ('alert', 'verdict', 'source_broken', 'approval_needed', 'backfill_done')`,
    ),
  ],
);

export const notificationChannels = sqliteTable(
  'notification_channels',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    target: text('target'),
    settings: json<{
      off?: boolean;
      tz?: string;
      linkToken?: string;
      unsubscribe?: string;
      lastDigest?: string;
    }>('settings', '{}'),
    verifiedAt: text('verified_at'),
  },
  (t) => [
    unique('channels_user_kind').on(t.userId, t.kind),
    check('channels_kind', sql`${t.kind} in ('email', 'telegram', 'slack', 'webhook')`),
  ],
);

export const indexnowPushes = sqliteTable(
  'indexnow_pushes',
  {
    id: id(),
    siteId: siteId(),
    date: text('date').notNull(),
    urls: json<string[]>('urls', '[]'),
    held: text('held'),
    status: integer('status'),
    error: text('error'),
    createdAt: createdAt(),
  },
  (t) => [index('indexnow_pushes_site').on(t.siteId, t.date)],
);

/** Directories and lists that link to competitors, and where the own site stands on each. */
export const backlinks = sqliteTable(
  'backlinks',
  {
    id: id(),
    siteId: siteId(),
    host: text('host').notNull(),
    url: text('url'),
    rivals: json<string[]>('rivals', '[]'),
    status: text('status').notNull().default('proposed'),
    note: text('note'),
    linkUrl: text('link_url'),
    checkedAt: text('checked_at'),
    live: integer('live', { mode: 'boolean' }),
    createdAt: createdAt(),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    unique('backlinks_host').on(t.siteId, t.host),
    check(
      'backlinks_status',
      sql`${t.status} in ('proposed', 'submitted', 'live', 'skipped', 'rejected')`,
    ),
  ],
);

/** Competitor launches on Hacker News, Product Hunt and Google News, read daily. */
export const launchSignals = sqliteTable(
  'launch_signals',
  {
    id: id(),
    siteId: siteId(),
    rival: text('rival').notNull(),
    source: text('source').notNull(),
    title: text('title').notNull(),
    url: text('url').notNull(),
    date: text('date').notNull(),
    score: integer('score'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('launch_signals_url').on(t.siteId, t.url),
    check('launch_signals_source', sql`${t.source} in ('product_hunt', 'hacker_news', 'news')`),
  ],
);

export const searchUpdates = sqliteTable('search_updates', {
  id: text('id').primaryKey(),
  service: text('service').notNull(),
  title: text('title').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date'),
  impact: text('impact'),
});

/** API keys for agents without OAuth (E07-03): only the SHA-256 of the key is stored. */
export const apiKeys = sqliteTable('api_keys', {
  id: id(),
  name: text('name').notNull(),
  keyHash: text('key_hash').notNull().unique(),
  start: text('start').notNull(),
  sites: text('sites', { mode: 'json' }).$type<string[] | null>(),
  scopes: json<string[]>('scopes', '[]'),
  createdAt: createdAt(),
  lastUsedAt: text('last_used_at'),
  revokedAt: text('revoked_at'),
});

export const toolCalls = sqliteTable(
  'tool_calls',
  {
    id: id(),
    clientId: text('client_id').notNull(),
    tool: text('tool').notNull(),
    site: text('site'),
    summary: text('summary').notNull(),
    tokens: integer('tokens').notNull(),
    ms: integer('ms').notNull(),
    costUsd: real('cost_usd').notNull().default(0),
    error: text('error'),
    code: text('code'),
    at: text('at').notNull().default(now),
  },
  (t) => [index('tool_calls_at').on(t.at)],
);

/** Bugs and wishes agents send from their client (E07-06); the owner reads them in the app. */
export const feedback = sqliteTable('feedback', {
  id: id(),
  clientId: text('client_id').notNull(),
  message: text('message').notNull(),
  tool: text('tool'),
  callId: text('call_id'),
  at: text('at').notNull().default(now),
});

export const dashboards = sqliteTable('dashboards', {
  id: text('id').primaryKey(),
  siteId: text('site_id').references(() => sites.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  prompt: text('prompt'),
  widgets: json<unknown[]>('widgets', '[]'),
  createdBy: text('created_by').notNull(),
  createdAt: createdAt(),
  updatedAt: text('updated_at').notNull().default(now),
});

/** Read-only links to a dashboard, pinned to the site it had at creation; only the SHA-256 of the token is stored. */
export const dashboardShares = sqliteTable(
  'dashboard_shares',
  {
    id: id(),
    dashboardId: text('dashboard_id')
      .notNull()
      .references(() => dashboards.id, { onDelete: 'cascade' }),
    siteId: text('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: text('expires_at'),
    createdAt: createdAt(),
  },
  (t) => [index('dashboard_shares_dashboard').on(t.dashboardId)],
);

/** What each `ev_…` id in a tool response expands to, read back by get_evidence. */
export const evidence = sqliteTable(
  'evidence',
  {
    id: text('id').primaryKey(),
    site: text('site').notNull(),
    kind: text('kind').notNull(),
    params: json<Record<string, unknown>>('params', '{}'),
    createdAt: createdAt(),
  },
  (t) => [index('evidence_created').on(t.createdAt)],
);

/**
 * Agents connected over OAuth 2.1 (E07-01/02). The client holds the rights chosen on the consent
 * screen; the refresh token is stored as SHA-256 and rotated on every use.
 */
export const oauthClients = sqliteTable('oauth_clients', {
  id: id(),
  name: text('name').notNull(),
  redirectUris: json<string[]>('redirect_uris', '[]'),
  scopes: json<string[]>('scopes', '[]'),
  sites: text('sites', { mode: 'json' }).$type<string[] | null>(),
  refreshHash: text('refresh_hash').unique(),
  createdAt: createdAt(),
  approvedAt: text('approved_at'),
  revokedAt: text('revoked_at'),
});

export const oauthCodes = sqliteTable('oauth_codes', {
  codeHash: text('code_hash').primaryKey(),
  clientId: text('client_id')
    .notNull()
    .references(() => oauthClients.id, { onDelete: 'cascade' }),
  redirectUri: text('redirect_uri').notNull(),
  challenge: text('challenge').notNull(),
  expiresAt: text('expires_at').notNull(),
});

/** The ES256 key that signs agent access tokens, created on first use and published as JWKS. */
export const oauthKeys = sqliteTable('oauth_keys', {
  kid: text('kid').primaryKey(),
  privateJwk: json<Record<string, unknown>>('private_jwk', '{}'),
  publicJwk: json<Record<string, unknown>>('public_jwk', '{}'),
  createdAt: createdAt(),
});

/** Values the installation makes for itself on first use: the auth secret and the claimed owner. */
export const installSecrets = sqliteTable('install_secrets', {
  name: text('name').primaryKey(),
  value: text('value').notNull(),
  createdAt: createdAt(),
});

/** Keys and tokens the owner enters in the app; a Worker variable of the same name wins over them. */
export const settings = sqliteTable('settings', {
  name: text('name').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull().default(now),
});

/** Paid market answers kept for their TTL, so a repeated question costs nothing. */
export const marketCache = sqliteTable('market_cache', {
  key: text('key').primaryKey(),
  data: text('data').notNull(),
  costUsd: real('cost_usd').notNull(),
  fetchedAt: text('fetched_at').notNull().default(now),
});

// Owner sign-in (E03), in the shape better-auth's drizzle adapter expects. Unlike the rest of the
// schema these timestamps are epoch milliseconds: better-auth reads and writes Date objects.
const stamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
const stamps = () => ({
  createdAt: stamp('created_at')
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: stamp('updated_at')
    .notNull()
    .$defaultFn(() => new Date()),
});

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  appearance: text('appearance', { mode: 'json' }).$type<Record<string, string>>(),
  ...stamps(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  expiresAt: stamp('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  ...stamps(),
});

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: stamp('access_token_expires_at'),
  refreshTokenExpiresAt: stamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  ...stamps(),
});

export const verifications = sqliteTable('verifications', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: stamp('expires_at').notNull(),
  ...stamps(),
});
