import { normalizePath } from '../normalize-path.ts';
import { SourceError } from './gsc.ts';

// note: a crawler is recognised by its user agent, so a scraper posing as GPTBot counts as GPTBot;
// filter on Cloudflare's verified-bot flag once Bot Management is on the plan.
export const AI_CRAWLERS = [
  { bot: 'ChatGPT-User', category: 'user' },
  { bot: 'OAI-SearchBot', category: 'index' },
  { bot: 'GPTBot', category: 'training' },
  { bot: 'Claude-User', category: 'user' },
  { bot: 'Claude-SearchBot', category: 'index' },
  { bot: 'ClaudeBot', category: 'training' },
  { bot: 'Perplexity-User', category: 'user' },
  { bot: 'PerplexityBot', category: 'index' },
  { bot: 'MistralAI-User', category: 'user' },
  { bot: 'DuckAssistBot', category: 'user' },
  { bot: 'Gemini-Deep-Research', category: 'user' },
  { bot: 'Meta-ExternalFetcher', category: 'user' },
  { bot: 'Meta-ExternalAgent', category: 'training' },
  { bot: 'Amazonbot', category: 'index' },
  { bot: 'CCBot', category: 'training' },
  { bot: 'Bytespider', category: 'training' },
] as const;

export type CrawlerCategory = (typeof AI_CRAWLERS)[number]['category'];
export type CrawlerRow = { path: string; bot: string; category: CrawlerCategory; requests: number };
export type CloudflareClient = ReturnType<typeof cloudflareClient>;

const API = 'https://api.cloudflare.com/client/v4';
const LIMIT = 10_000;

export const crawlerOf = (userAgent: string) => AI_CRAWLERS.find((c) => userAgent.includes(c.bot));

export function cloudflareToken(env: Record<string, unknown>): string {
  const token = env.CF_ANALYTICS_TOKEN;
  if (typeof token === 'string' && token) return token;
  throw new SourceError(
    'Cloudflare is not configured: add an API token (Zone Analytics Read, Zone Read) in Settings → Connections',
    401,
    false,
  );
}

/** Requests per path and AI crawler, summed over user agents and query strings. */
export function crawlerRows(groups: { count: number; path: string; userAgent: string }[]) {
  const out = new Map<string, CrawlerRow>();
  for (const g of groups) {
    const c = crawlerOf(g.userAgent);
    if (!c) continue;
    const path = normalizePath(g.path);
    const key = `${path} ${c.bot}`;
    const row = out.get(key) ?? { path, bot: c.bot, category: c.category, requests: 0 };
    row.requests += g.count;
    out.set(key, row);
  }
  return [...out.values()];
}

export function cloudflareClient(token: string, fetcher: typeof fetch = fetch) {
  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await fetcher(`${API}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    }).catch((err: unknown) => {
      throw new SourceError(`Cloudflare network: ${String(err)}`, 0, true);
    });
    if (!res.ok)
      throw new SourceError(
        `Cloudflare ${res.status}: ${(await res.text()).slice(0, 300)}`,
        res.status,
        res.status === 429 || res.status >= 500,
        Number(res.headers.get('retry-after')) || undefined,
      );
    return (await res.json()) as T;
  };

  return {
    async zones() {
      const out: { id: string; domain: string }[] = [];
      for (let page = 1; ; page++) {
        const r = await call<{
          result: { id: string; name: string }[];
          result_info: { total_pages: number };
        }>(`/zones?per_page=50&page=${page}`);
        out.push(...r.result.map((z) => ({ id: z.id, domain: z.name })));
        if (page >= r.result_info.total_pages) return out;
      }
    },

    // note: one query keeps the LIMIT busiest path and agent pairs of the day; page by path once
    // a zone's crawler traffic outgrows that.
    async crawlerDay(zoneId: string, day: string): Promise<CrawlerRow[]> {
      const from = `${day}T00:00:00Z`;
      const to = new Date(Date.parse(from) + 86_400_000).toISOString().replace('.000', '');
      const r = await call<{
        data: {
          viewer: {
            zones: {
              groups: { count: number; dimensions: { path: string; userAgent: string } }[];
            }[];
          };
        } | null;
        errors: { message: string }[] | null;
      }>('/graphql', {
        method: 'POST',
        body: JSON.stringify({
          query: `query ($zone: string!, $filter: ZoneHttpRequestsAdaptiveGroupsFilter_InputObject!) {
            viewer { zones(filter: { zoneTag: $zone }) {
              groups: httpRequestsAdaptiveGroups(limit: ${LIMIT}, filter: $filter, orderBy: [count_DESC]) {
                count dimensions { path: clientRequestPath userAgent }
              }
            } }
          }`,
          variables: {
            zone: zoneId,
            filter: {
              datetime_geq: from,
              datetime_lt: to,
              OR: AI_CRAWLERS.map((c) => ({ userAgent_like: `%${c.bot}%` })),
            },
          },
        }),
      });
      const error = r.errors?.[0]?.message;
      if (error) {
        const auth = /auth|permission|not authorized|access/i.test(error);
        throw new SourceError(`Cloudflare GraphQL: ${error}`, auth ? 403 : 500, !auth);
      }
      const groups = r.data?.viewer.zones[0]?.groups ?? [];
      return crawlerRows(groups.map((g) => ({ count: g.count, ...g.dimensions })));
    },
  };
}
