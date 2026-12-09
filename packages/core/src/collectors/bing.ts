import { normalizePath } from '../normalize-path.ts';
import { SourceError } from './gsc.ts';

const API = 'https://ssl.bing.com/webmaster/api.svc/json';

export type BingDay = { date: string; clicks: number; impressions: number };
export type BingPageRow = BingDay & { path: string; position: number | null };
export type BingQueryRow = BingDay & { query: string; position: number | null };
export type BingCrawlRow = {
  date: string;
  inIndex: number;
  inLinks: number;
  crawledPages: number;
  crawlErrors: number;
  code2xx: number;
  code301: number;
  code302: number;
  code4xx: number;
  code5xx: number;
  blockedByRobots: number;
  dnsFailures: number;
  connectionTimeout: number;
  otherCodes: number;
  containsMalware: number;
};
export type BingStats = { site: BingDay[]; pages: BingPageRow[]; queries: BingQueryRow[] };
export type BingClient = ReturnType<typeof bingClient>;

type RawStat = {
  Query?: string;
  Clicks?: number;
  Impressions?: number;
  AvgImpressionPosition?: number;
  AvgClickPosition?: number;
  Date?: string;
};
type RawCrawl = Partial<
  Record<
    | 'InIndex'
    | 'InLinks'
    | 'CrawledPages'
    | 'CrawlErrors'
    | 'Code2xx'
    | 'Code301'
    | 'Code302'
    | 'Code4xx'
    | 'Code5xx'
    | 'BlockedByRobotsTxt'
    | 'DnsFailures'
    | 'ConnectionTimeout'
    | 'AllOtherCodes'
    | 'ContainsMalware',
    number
  >
> & { Date?: string };

export function bingKey(env: Record<string, unknown>): string {
  const key = env.BING_WEBMASTER_API_KEY;
  if (typeof key === 'string' && key) return key;
  throw new SourceError(
    'Bing Webmaster is not configured: add the API key (Bing Webmaster Tools → Settings → API access) in Settings → Connections',
    401,
    false,
  );
}

/** Bing dates are `/Date(ms±hhmm)/` at midnight in the site's time zone: apply the offset, keep the day. */
export function parseWcfDate(s: string | undefined): string | null {
  const m = /\/Date\((-?\d+)(?:([+-])(\d{2})(\d{2}))?\)\//.exec(s ?? '');
  if (!m?.[1]) return null;
  const offset = m[2] ? (m[2] === '-' ? -1 : 1) * (Number(m[3]) * 60 + Number(m[4])) * 60_000 : 0;
  return new Date(Number(m[1]) + offset).toISOString().slice(0, 10);
}

export function positionOf(r: Pick<RawStat, 'AvgImpressionPosition' | 'AvgClickPosition'>) {
  for (const v of [r.AvgImpressionPosition, r.AvgClickPosition])
    if (typeof v === 'number' && v > 0) return v;
  return null;
}

type Merged = BingDay & { key: string; position: number | null };

/** One row per key and date: Bing can report two keys that normalise alike, e.g. `/a` and `/a/`. */
function merge(rows: RawStat[], keyOf: (r: RawStat) => string): Merged[] {
  const out = new Map<string, Merged & { weight: number; weighted: number }>();
  for (const r of rows) {
    const date = parseWcfDate(r.Date);
    const key = keyOf(r);
    if (!date || !key) continue;
    const id = `${date} ${key}`;
    const acc = out.get(id) ?? {
      key,
      date,
      clicks: 0,
      impressions: 0,
      position: null,
      weight: 0,
      weighted: 0,
    };
    const position = positionOf(r);
    const weight = Math.max(r.Impressions ?? 0, 1);
    acc.clicks += r.Clicks ?? 0;
    acc.impressions += r.Impressions ?? 0;
    if (position) {
      acc.weight += weight;
      acc.weighted += position * weight;
    }
    out.set(id, acc);
  }
  return [...out.values()].map(({ weight, weighted, ...r }) => ({
    ...r,
    position: weight ? weighted / weight : null,
  }));
}

export function bingStats(site: RawStat[], pages: RawStat[], queries: RawStat[]): BingStats {
  return {
    site: merge(site, () => 'site').map(({ date, clicks, impressions }) => ({
      date,
      clicks,
      impressions,
    })),
    pages: merge(pages, (r) => (r.Query ? normalizePath(r.Query) : '')).map(({ key, ...r }) => ({
      ...r,
      path: key,
    })),
    queries: merge(queries, (r) => (r.Query ?? '').trim().toLowerCase()).map(({ key, ...r }) => ({
      ...r,
      query: key,
    })),
  };
}

export function bingCrawl(rows: RawCrawl[]): BingCrawlRow[] {
  return rows.flatMap((r) => {
    const date = parseWcfDate(r.Date);
    return date
      ? [
          {
            date,
            inIndex: r.InIndex ?? 0,
            inLinks: r.InLinks ?? 0,
            crawledPages: r.CrawledPages ?? 0,
            crawlErrors: r.CrawlErrors ?? 0,
            code2xx: r.Code2xx ?? 0,
            code301: r.Code301 ?? 0,
            code302: r.Code302 ?? 0,
            code4xx: r.Code4xx ?? 0,
            code5xx: r.Code5xx ?? 0,
            blockedByRobots: r.BlockedByRobotsTxt ?? 0,
            dnsFailures: r.DnsFailures ?? 0,
            connectionTimeout: r.ConnectionTimeout ?? 0,
            otherCodes: r.AllOtherCodes ?? 0,
            containsMalware: r.ContainsMalware ?? 0,
          },
        ]
      : [];
  });
}

export function bingSiteLinks(sites: { Url?: string; IsVerified?: boolean }[]) {
  const byHost = new Map<string, { externalId: string; domain: string }>();
  for (const s of sites) {
    if (!s.IsVerified || !s.Url) continue;
    const url = URL.canParse(s.Url) ? new URL(s.Url) : null;
    if (!url) continue;
    const domain = url.hostname.replace(/^www\./, '');
    const seen = byHost.get(domain);
    if (!seen || (url.protocol === 'https:' && !seen.externalId.startsWith('https:')))
      byHost.set(domain, { externalId: s.Url, domain });
  }
  return [...byHost.values()];
}

const BING_ERRORS: Record<number, [status: number, retryable: boolean]> = {
  3: [401, false],
  4: [429, true],
  5: [429, true],
};

export function bingClient(apiKey: string, fetcher: typeof fetch = fetch) {
  const call = async <T>(method: string, params: Record<string, string> = {}): Promise<T> => {
    const url = `${API}/${method}?${new URLSearchParams({ apikey: apiKey, ...params })}`;
    const res = await fetcher(url, { headers: { accept: 'application/json' } }).catch(
      (err: unknown) => {
        throw new SourceError(`Bing network: ${String(err)}`, 0, true);
      },
    );
    if (res.ok) return ((await res.json()) as { d: T }).d;
    const text = (await res.text()).slice(0, 300);
    const body = res.status === 400 ? errorBody(text) : null;
    const known = body?.ErrorCode === undefined ? undefined : BING_ERRORS[body.ErrorCode];
    const retryable = known ? known[1] : res.status === 429 || res.status >= 500;
    throw new SourceError(
      `Bing ${body?.ErrorCode === 3 ? 'rejected the API key' : res.status}: ${body?.Message ?? text}`,
      known ? known[0] : res.status,
      retryable,
      Number(res.headers.get('retry-after')) || (retryable ? 60 : undefined),
    );
  };

  return {
    sites: async () =>
      bingSiteLinks((await call<Parameters<typeof bingSiteLinks>[0]>('GetUserSites')) ?? []),

    async stats(siteUrl: string): Promise<BingStats> {
      const get = (method: string) => call<RawStat[]>(method, { siteUrl }).then((r) => r ?? []);
      const site = await get('GetRankAndTrafficStats');
      const pages = await get('GetPageStats');
      return bingStats(site, pages, await get('GetQueryStats'));
    },

    async crawl(siteUrl: string): Promise<BingCrawlRow[]> {
      return bingCrawl((await call<RawCrawl[]>('GetCrawlStats', { siteUrl })) ?? []);
    },
  };
}

function errorBody(text: string): { ErrorCode?: number; Message?: string } | null {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' ? (v as { ErrorCode?: number; Message?: string }) : null;
  } catch {
    return null;
  }
}
