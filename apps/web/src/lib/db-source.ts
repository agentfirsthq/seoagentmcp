import {
  AgentClient,
  AiAnswers,
  AiPromptRuns,
  Alert,
  Budget,
  Change,
  Dashboard,
  type DataSource,
  GscProperty,
  MetricSeries,
  Opportunity,
  PageDetail,
  PageRow,
  QueryRow,
  type Range,
  RivalPage,
  RivalRead,
  Site,
  Summary,
  SummaryDetail,
  Task,
  ToolCall,
  Verdict,
} from '@seoagentmcp/contracts';
import { z } from 'zod';

export const dbSource = (forward: (path: string) => Promise<Response>): DataSource => {
  const get = async <T extends z.ZodType>(schema: T, path: string): Promise<z.infer<T> | null> => {
    const res = await forward(path);
    if (res.status === 404) return null;
    if (res.status === 409) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(body.message ?? 'Search Console is not available');
    }
    if (!res.ok) throw new Error(`GET /api${path}: ${res.status}`);
    return schema.parse(await res.json());
  };
  const query = (domain?: string, range?: Range) => {
    const q = new URLSearchParams();
    if (domain) q.set('site', domain);
    if (range && 'days' in range) q.set('days', String(range.days));
    else if (range) {
      q.set('from', range.from);
      q.set('to', range.to);
    }
    return q.size ? `?${q}` : '';
  };
  const list =
    <T extends z.ZodType>(schema: T, name: string) =>
    async (domain?: string, range?: Range) =>
      (await get(z.array(schema), `/${name}${query(domain, range)}`)) ?? [];
  const site = (domain: string) => `/sites/${encodeURIComponent(domain)}`;
  return {
    listSites: () => list(Site, 'sites')(),
    getSite: (domain) => get(Site, site(domain)),
    listSummaries: (range) => list(Summary, 'summaries')(undefined, range),
    getSummary: (domain) => get(SummaryDetail, `${site(domain)}/summary`),
    getSeries: (domain, metric, range) =>
      get(MetricSeries, `${site(domain)}/series/${metric}${query(undefined, range)}`),
    listPages: list(PageRow, 'pages'),
    getPage: (domain, path) =>
      get(PageDetail, `${site(domain)}/page?path=${encodeURIComponent(path)}`),
    getAiAnswers: (domain) => get(AiAnswers, `${site(domain)}/ai-answers`),
    getAiPromptRuns: (domain, id) =>
      get(AiPromptRuns, `${site(domain)}/ai-answers/${encodeURIComponent(id)}`),
    listQueries: list(QueryRow, 'queries'),
    listChanges: list(Change, 'changes'),
    listRivalPages: list(RivalPage, 'rival-pages'),
    listRivalReads: list(RivalRead, 'rival-reads'),
    listVerdicts: list(Verdict, 'verdicts'),
    listTasks: list(Task, 'tasks'),
    getTask: (id) => get(Task, `/tasks/${encodeURIComponent(id)}`),
    listAlerts: list(Alert, 'alerts'),
    listOpportunities: list(Opportunity, 'opportunities'),
    listAgents: () => list(AgentClient, 'agents')(),
    listToolCalls: () => list(ToolCall, 'tool-calls')(),
    listGscProperties: () => list(GscProperty, 'gsc/properties')(),
    getBudget: async () => {
      const budget = await get(Budget, '/budget');
      if (!budget) throw new Error('GET /api/budget: not found');
      return budget;
    },
    listDashboards: () => list(Dashboard, 'dashboards')(),
    getDashboard: (id) => get(Dashboard, `/dashboards/${encodeURIComponent(id)}`),
  };
};
