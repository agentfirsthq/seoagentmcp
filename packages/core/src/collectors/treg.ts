// note: prices are treg.to catalog values checked 2026-11-24; every call also sends max_cost as
// X-Treg-Route-Max-Cost, so a stale price can only make treg refuse a call, never overspend.
export const MARKET = {
  keyword_metrics: {
    path: '/dataforseo_labs/google/keyword_overview/live',
    ttlDays: 30,
    usd: (body: { keywords?: string[] }) => 0.025 + 0.0001 * (body.keywords?.length ?? 0),
  },
  serp_snapshot: {
    path: '/serp/google/organic/live/advanced',
    ttlDays: 1,
    usd: (body: { depth?: number }) => 0.004 * Math.ceil((body.depth ?? 10) / 10),
  },
} as const;
export type MarketTool = keyof typeof MARKET;

/** The price of one call, rounded up to a tenth of a cent. */
export const estimateCost = (tool: MarketTool, body: object) =>
  Math.ceil(Math.round(MARKET[tool].usd(body) * 1e6) / 1000) / 1000;

export type MarketCode =
  | 'cost_estimate'
  | 'held_for_approval'
  | 'insufficient_balance'
  | 'rate_limited'
  | 'source_broken';

export class MarketError extends Error {
  readonly code: MarketCode;
  readonly costUsd: number;
  constructor(code: MarketCode, message: string, costUsd = 0) {
    super(message);
    this.code = code;
    this.costUsd = costUsd;
  }
}

const CREATED_CODE = 20100;
const HANDED_CODE = 40601;
const QUEUED_CODE = 40602;

const usd = (n: number) => `$${n.toFixed(3)}`;

/** Why a paid call may not run, checked before any network request; null when it may. */
export function spendCheck(s: {
  estimate: number;
  maxCost: number | undefined;
  perCall: number;
  perDay: number;
  spentToday: number;
}): { code: MarketCode; message: string } | null {
  if (s.maxCost === undefined || s.maxCost < s.estimate)
    return {
      code: 'cost_estimate',
      message: `This call costs about ${usd(s.estimate)}. Call again with max_cost ≥ ${s.estimate}; nothing was spent.`,
    };
  if (s.estimate > s.perCall)
    return {
      code: 'held_for_approval',
      message: `${usd(s.estimate)} is over the owner's limit of ${usd(s.perCall)} per call.`,
    };
  if (s.spentToday + s.estimate > s.perDay)
    return {
      code: 'held_for_approval',
      message: `${usd(s.spentToday)} spent today; ${usd(s.estimate)} more passes the owner's daily limit of ${usd(s.perDay)}.`,
    };
  return null;
}

/** `body` null makes a GET. `pending` is a queued task whose result is not ready yet; `id` is the task id. */
export type Market = (
  path: string,
  body: object | null,
  maxCostUsd: number,
) => Promise<{ result: unknown; costUsd: number; id?: string; pending?: boolean }>;

const codeOf = (status: number, error: unknown): MarketCode =>
  status === 402
    ? error === 'insufficient_balance'
      ? 'insufficient_balance'
      : 'cost_estimate'
    : status === 429
      ? 'rate_limited'
      : 'source_broken';

/** DataForSEO endpoints called through treg.to: one token, the charge read from the response. */
export function tregClient(token: string, fetcher: typeof fetch = fetch): Market {
  return async (path, body, maxCostUsd) => {
    const res = await fetcher(`https://treg.to/call/dataforseo${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        'content-type': 'application/json',
        'X-Treg-Token': token,
        'X-Treg-Route-Max-Cost': String(maxCostUsd),
      },
      ...(body ? { body: JSON.stringify([body]) } : {}),
    });
    const costUsd = Number(res.headers.get('x-treg-cost-micro') ?? 0) / 1e6;
    const json = (await res.json().catch(() => null)) as {
      error?: string;
      message?: string;
      tasks?: {
        id?: string;
        status_code?: number;
        status_message?: string;
        result?: unknown[] | null;
      }[];
    } | null;
    if (!res.ok) {
      const why = json?.message ?? json?.error ?? res.statusText;
      const message =
        res.status === 401 || res.status === 403
          ? 'treg.to rejected the token: check it in Settings → Connections'
          : `treg.to: ${why}`;
      throw new MarketError(codeOf(res.status, json?.error), message, costUsd);
    }
    const task = json?.tasks?.[0];
    if (task?.status_code === QUEUED_CODE || task?.status_code === HANDED_CODE)
      return { result: null, costUsd, pending: true, ...(task.id ? { id: task.id } : {}) };
    if (task?.status_code !== 20000 && task?.status_code !== CREATED_CODE)
      throw new MarketError(
        'source_broken',
        `DataForSEO: ${task?.status_message ?? 'no answer'}`,
        costUsd,
      );
    return { result: task.result?.[0] ?? null, costUsd, ...(task.id ? { id: task.id } : {}) };
  };
}

type KeywordItem = {
  keyword?: string;
  keyword_info?: {
    search_volume?: number | null;
    cpc?: number | null;
    competition?: number | null;
    monthly_searches?: { search_volume?: number | null }[] | null;
  };
  keyword_properties?: { keyword_difficulty?: number | null };
  search_intent_info?: { main_intent?: string | null };
};

export const keywordRows = (result: unknown) =>
  ((result as { items?: KeywordItem[] | null } | null)?.items ?? []).map((i) => ({
    keyword: i.keyword ?? '',
    volume: i.keyword_info?.search_volume ?? null,
    cpc: i.keyword_info?.cpc ?? null,
    competition: i.keyword_info?.competition ?? null,
    difficulty: i.keyword_properties?.keyword_difficulty ?? null,
    intent: i.search_intent_info?.main_intent ?? null,
    trend: (i.keyword_info?.monthly_searches ?? [])
      .slice(0, 12)
      .map((m) => m.search_volume ?? 0)
      .reverse(),
  }));

type SerpItem = {
  type?: string;
  rank_group?: number;
  url?: string;
  domain?: string;
  title?: string;
  references?: { url?: string; domain?: string; title?: string }[] | null;
};

export function serpOf(result: unknown, domain: string) {
  const items = (result as { items?: SerpItem[] | null } | null)?.items ?? [];
  const organic = items
    .filter((i) => i.type === 'organic')
    .map((i) => ({
      position: i.rank_group ?? 0,
      url: i.url ?? '',
      domain: i.domain ?? '',
      title: i.title ?? '',
    }));
  const host = (d: string) => d.replace(/^www\./, '');
  const isOurs = (d: string) => host(d) === domain || host(d).endsWith(`.${domain}`);
  const ours = organic.find((o) => isOurs(o.domain));
  const overview = items.find((i) => i.type === 'ai_overview');
  const sources = (overview?.references ?? []).flatMap((r) =>
    r.url ? [{ url: r.url, domain: r.domain ?? '', ...(r.title ? { title: r.title } : {}) }] : [],
  );
  const citedAs = sources.find((s) => isOurs(s.domain));
  const features = [
    ...new Set(items.flatMap((i) => (i.type && i.type !== 'organic' ? i.type : []))),
  ];
  return {
    position: ours?.position ?? null,
    url: ours?.url ?? null,
    features,
    results: organic,
    ai_overview: overview ? { cited: !!citedAs, url: citedAs?.url ?? null, sources } : null,
  };
}
