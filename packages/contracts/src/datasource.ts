import type {
  AgentClient,
  AiAnswers,
  AiPromptRuns,
  Alert,
  Budget,
  Change,
  Dashboard,
  GscProperty,
  Metric,
  MetricSeries,
  Opportunity,
  PageDetail,
  PageRow,
  QueryRow,
  Range,
  RivalPage,
  RivalRead,
  Site,
  Summary,
  SummaryDetail,
  Task,
  ToolCall,
  Verdict,
} from './index.ts';

/**
 * Everything the screens read. `fixtures` serves JSON from packages/contracts/fixtures;
 * the `db` implementation over /api/* replaces it screen by screen.
 * Unknown domains resolve to null / [] so screens can show their empty state.
 */
export interface DataSource {
  listSites(): Promise<Site[]>;
  getSite(domain: string): Promise<Site | null>;
  listSummaries(range?: Range): Promise<Summary[]>;
  getSummary(domain: string): Promise<SummaryDetail | null>;
  getSeries(domain: string, metric: Metric, range?: Range): Promise<MetricSeries | null>;
  listPages(domain?: string, range?: Range): Promise<PageRow[]>;
  getPage(domain: string, path: string): Promise<PageDetail | null>;
  getAiAnswers(domain: string): Promise<AiAnswers | null>;
  getAiPromptRuns(domain: string, promptId: string): Promise<AiPromptRuns | null>;
  listQueries(domain?: string, range?: Range): Promise<QueryRow[]>;
  listChanges(domain?: string): Promise<Change[]>;
  listRivalPages(domain?: string): Promise<RivalPage[]>;
  listRivalReads(domain?: string): Promise<RivalRead[]>;
  listVerdicts(domain?: string): Promise<Verdict[]>;
  listTasks(domain?: string): Promise<Task[]>;
  getTask(id: string): Promise<Task | null>;
  listAlerts(domain?: string): Promise<Alert[]>;
  listOpportunities(domain?: string): Promise<Opportunity[]>;
  listAgents(): Promise<AgentClient[]>;
  listToolCalls(): Promise<ToolCall[]>;
  getBudget(): Promise<Budget>;
  listGscProperties(): Promise<GscProperty[]>;
  listDashboards(): Promise<Dashboard[]>;
  getDashboard(id: string): Promise<Dashboard | null>;
}
