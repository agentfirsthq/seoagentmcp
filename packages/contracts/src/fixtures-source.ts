import agents from '../fixtures/agents.json' with { type: 'json' };
import aiAnswers from '../fixtures/ai-answers.json' with { type: 'json' };
import aiPromptRuns from '../fixtures/ai-prompt-runs.json' with { type: 'json' };
import alerts from '../fixtures/alerts.json' with { type: 'json' };
import budget from '../fixtures/budget.json' with { type: 'json' };
import changes from '../fixtures/changes.json' with { type: 'json' };
import dashboards from '../fixtures/dashboards.json' with { type: 'json' };
import gscProperties from '../fixtures/gsc-properties.json' with { type: 'json' };
import opportunities from '../fixtures/opportunities.json' with { type: 'json' };
import pageAi from '../fixtures/page-ai.json' with { type: 'json' };
import pages from '../fixtures/pages.json' with { type: 'json' };
import queries from '../fixtures/queries.json' with { type: 'json' };
import rivalPages from '../fixtures/rival-pages.json' with { type: 'json' };
import rivalReads from '../fixtures/rival-reads.json' with { type: 'json' };
import series from '../fixtures/series.json' with { type: 'json' };
import sites from '../fixtures/sites.json' with { type: 'json' };
import summaries from '../fixtures/summaries.json' with { type: 'json' };
import tasks from '../fixtures/tasks.json' with { type: 'json' };
import toolCalls from '../fixtures/tool-calls.json' with { type: 'json' };
import verdicts from '../fixtures/verdicts.json' with { type: 'json' };
import type { DataSource } from './datasource.ts';
import {
  AgentClient,
  AiAnswers,
  AiPromptRuns,
  Alert,
  Budget,
  Change,
  Dashboard,
  GscProperty,
  MetricSeries,
  Opportunity,
  PageDetail,
  PageRow,
  QueryRow,
  RivalPage,
  RivalRead,
  Site,
  Summary,
  Task,
  ToolCall,
  Verdict,
} from './index.ts';

// Parse once so a stale fixture fails loudly instead of rendering garbage.
const data = {
  sites: Site.array().parse(sites),
  summaries: Summary.array().parse(summaries),
  series: MetricSeries.array().parse(series),
  pages: PageRow.array().parse(pages),
  pageAi: PageDetail.pick({ site: true, path: true, ai_referrals: true, ai_crawlers: true })
    .extend({ google_ai: PageDetail.shape.google_ai.optional() })
    .array()
    .parse(pageAi),
  aiAnswers: AiAnswers.array().parse(aiAnswers),
  aiPromptRuns: AiPromptRuns.array().parse(aiPromptRuns),
  queries: QueryRow.array().parse(queries),
  changes: Change.array().parse(changes),
  rivalPages: RivalPage.array().parse(rivalPages),
  rivalReads: RivalRead.array().parse(rivalReads),
  verdicts: Verdict.array().parse(verdicts),
  tasks: Task.array().parse(tasks),
  alerts: Alert.array().parse(alerts),
  opportunities: Opportunity.array().parse(opportunities),
  agents: AgentClient.array().parse(agents),
  toolCalls: ToolCall.array().parse(toolCalls),
  budget: Budget.parse(budget),
  gscProperties: GscProperty.array().parse(gscProperties),
  dashboards: Dashboard.array().parse(dashboards),
};

export const fixtureData = data;

const bySite = <T extends { site: string }>(rows: T[], domain?: string) =>
  domain ? rows.filter((r) => r.site === domain) : rows;

// A page without its own AI rows reads as zero on a site with the source, null on one without.
function pageDetail(domain: string, path: string): PageDetail | null {
  const page = data.pages.find((p) => p.site === domain && p.path === path);
  const summary = data.summaries.find((s) => s.site === domain);
  if (!page || !summary) return null;
  const kinds = new Set(data.sites.find((s) => s.domain === domain)?.sources.map((s) => s.kind));
  const own = data.pageAi.find((a) => a.site === domain && a.path === path);
  return {
    ...page,
    period: summary.period,
    bing: null,
    core_web_vitals: null,
    ai_referrals:
      own?.ai_referrals ??
      (kinds.has('umami') || kinds.has('ga4')
        ? { sessions: 0, sessions_delta: null, by_assistant: [] }
        : null),
    ai_crawlers:
      own?.ai_crawlers ??
      (kinds.has('cloudflare')
        ? { requests: 0, for_users: 0, for_search: 0, for_training: 0, by_bot: [] }
        : null),
    google_ai: own?.google_ai ?? null,
  };
}

export const fixtures: DataSource = {
  listSites: async () => data.sites,
  getSite: async (domain) => data.sites.find((s) => s.domain === domain) ?? null,
  listSummaries: async () => data.summaries,
  getSummary: async (domain) => {
    const s = data.summaries.find((x) => x.site === domain);
    return s ? { ...s, bing: null, core_web_vitals: null } : null;
  },
  getSeries: async (domain, metric) =>
    data.series.find((s) => s.site === domain && s.metric === metric) ?? null,
  listPages: async (domain) => bySite(data.pages, domain),
  getPage: async (domain, path) => pageDetail(domain, path),
  getAiAnswers: async (domain) => data.aiAnswers.find((a) => a.site === domain) ?? null,
  getAiPromptRuns: async (domain, id) =>
    data.aiPromptRuns.find((r) => r.site === domain && r.prompt.id === id) ?? null,
  listQueries: async (domain) => bySite(data.queries, domain),
  listChanges: async (domain) => bySite(data.changes, domain),
  listRivalPages: async (domain) => bySite(data.rivalPages, domain),
  listRivalReads: async (domain) => bySite(data.rivalReads, domain),
  listVerdicts: async (domain) => bySite(data.verdicts, domain),
  listTasks: async (domain) => bySite(data.tasks, domain),
  getTask: async (id) => data.tasks.find((t) => t.id === id) ?? null,
  listAlerts: async (domain) => bySite(data.alerts, domain),
  listOpportunities: async (domain) => bySite(data.opportunities, domain),
  listAgents: async () => data.agents,
  listToolCalls: async () => data.toolCalls,
  getBudget: async () => data.budget,
  listGscProperties: async () => data.gscProperties,
  listDashboards: async () => data.dashboards,
  getDashboard: async (id) => data.dashboards.find((d) => d.id === id) ?? null,
};
