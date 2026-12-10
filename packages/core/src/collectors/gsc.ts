import { normalizePath } from '../normalize-path.ts';

export type GscDimension =
  | 'date'
  | 'hour'
  | 'page'
  | 'query'
  | 'country'
  | 'device'
  | 'searchAppearance';
export type GscSearchType = 'web' | 'image' | 'video' | 'news' | 'discover' | 'googleNews';
/** Discover and Google News report no position. */
export type GscApiRow = {
  keys?: string[];
  clicks: number;
  impressions: number;
  position?: number;
};
export type GscQueryOpts = { type?: GscSearchType; appearance?: string; scope?: 'generativeAi' };
export type GscQuery = (dimensions: GscDimension[], opts?: GscQueryOpts) => Promise<GscApiRow[]>;

/** retryable: network, 429 and 5xx; otherwise the source is revoked or misconfigured. */
export class SourceError extends Error {
  readonly status: number;
  readonly retryable: boolean;
  readonly retryAfterSec: number | undefined;
  constructor(message: string, status: number, retryable: boolean, retryAfterSec?: number) {
    super(message);
    this.status = status;
    this.retryable = retryable;
    this.retryAfterSec = retryAfterSec;
  }
}

const PAGE = 25_000;
export const GSC_API = 'https://searchconsole.googleapis.com/webmasters/v3/sites';

export async function gscFetch<T>(
  fetcher: typeof fetch,
  token: string,
  url: string,
  body?: object,
  api = 'GSC',
): Promise<T> {
  const res = await fetcher(url, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).catch((err: unknown) => {
    throw new SourceError(`${api} network: ${String(err)}`, 0, true);
  });
  if (!res.ok) {
    const text = await res.text();
    // Google answers a QPS or daily quota overrun with 403, not 429; the access itself is fine.
    const quota = res.status === 403 && /quota|rateLimitExceeded/i.test(text);
    const retryable = quota || res.status === 429 || res.status >= 500;
    const after = Number(res.headers.get('retry-after')) || undefined;
    throw new SourceError(
      `${api} ${res.status}: ${text.slice(0, 300)}`,
      res.status,
      retryable,
      after,
    );
  }
  return (await res.json()) as T;
}

export const queryUrl = (property: string) =>
  `${GSC_API}/${encodeURIComponent(property)}/searchAnalytics/query`;

export function searchAnalytics(
  token: string,
  property: string,
  day: string,
  opts: { to?: string; dataState?: 'final' | 'all' | 'hourly_all'; fetcher?: typeof fetch } = {},
): GscQuery {
  const fetcher = opts.fetcher ?? fetch;
  return async (dimensions, { type, appearance, scope } = {}) => {
    const rows: GscApiRow[] = [];
    for (let startRow = 0; ; startRow += PAGE) {
      const page =
        (
          await gscFetch<{ rows?: GscApiRow[] }>(fetcher, token, queryUrl(property), {
            startDate: day,
            endDate: opts.to ?? day,
            dimensions,
            rowLimit: PAGE,
            startRow,
            dataState: opts.dataState ?? 'final',
            ...(type ? { type } : {}),
            ...(scope ? { scope } : {}),
            ...(appearance
              ? {
                  dimensionFilterGroups: [
                    {
                      filters: [
                        {
                          dimension: 'searchAppearance',
                          operator: 'equals',
                          expression: appearance,
                        },
                      ],
                    },
                  ],
                }
              : {}),
          })
        ).rows ?? [];
      rows.push(...page);
      if (page.length < PAGE) return rows;
    }
  };
}

export type GscSiteEntry = { siteUrl: string; permissionLevel: string };

export const listGscSites = async (token: string, fetcher: typeof fetch = fetch) =>
  (await gscFetch<{ siteEntry?: GscSiteEntry[] }>(fetcher, token, GSC_API)).siteEntry ?? [];

export async function gscTotals(
  token: string,
  property: string,
  from: string,
  to: string,
  fetcher: typeof fetch = fetch,
) {
  const res = await gscFetch<{ rows?: GscApiRow[] }>(fetcher, token, queryUrl(property), {
    startDate: from,
    endDate: to,
  });
  const row = res.rows?.[0];
  return { clicks: Math.round(row?.clicks ?? 0), impressions: Math.round(row?.impressions ?? 0) };
}

/**
 * One entry per site: a domain property absorbs the URL-prefix properties of its hosts, and
 * URL-prefix properties of the same host (http/https, www) collapse into the https one.
 */
export function groupGscSites(entries: GscSiteEntry[]) {
  const verified = entries.filter((e) => e.permissionLevel !== 'siteUnverifiedUser');
  const domains = verified.flatMap((e) =>
    e.siteUrl.startsWith('sc-domain:') ? [e.siteUrl.slice('sc-domain:'.length)] : [],
  );
  const groups = new Map<string, string[]>();
  for (const d of domains) groups.set(d, [`sc-domain:${d}`]);
  const prefixes = verified
    .filter((e) => !e.siteUrl.startsWith('sc-domain:'))
    .map((e) => e.siteUrl)
    .sort((a, b) => Number(b.startsWith('https:')) - Number(a.startsWith('https:')));
  for (const url of prefixes) {
    const host = new URL(url).hostname;
    const domain =
      domains.find((d) => host === d || host.endsWith(`.${d}`)) ?? host.replace(/^www\./, '');
    groups.set(domain, [...(groups.get(domain) ?? []), url]);
  }
  return [...groups].map(([domain, [property = '', ...merged]]) => ({ domain, property, merged }));
}

type Agg = { clicks: number; impressions: number; posw: number };
const add = (m: Map<string, Agg>, key: string, r: GscApiRow) => {
  const a = m.get(key) ?? { clicks: 0, impressions: 0, posw: 0 };
  a.clicks += r.clicks;
  a.impressions += r.impressions;
  a.posw += (r.position ?? 0) * r.impressions;
  m.set(key, a);
};
const metrics = (a: Agg) => ({
  clicks: Math.round(a.clicks),
  impressions: Math.round(a.impressions),
  position: a.impressions ? a.posw / a.impressions : 0,
});

/**
 * GSC rows → the three grains of one day. URLs that normalize to one path (http/https, trailing
 * slash, case) are merged with an impression-weighted position, as the snapshot importer did.
 * GSC answers a day without impressions with a zero row, position 0; those rows are dropped.
 */
export function gscDayRows(site: GscApiRow[], pages: GscApiRow[], pageQueries: GscApiRow[]) {
  const byPage = new Map<string, Agg>();
  for (const r of pages) add(byPage, normalizePath(r.keys?.[0] ?? '/'), r);
  const byQuery = new Map<string, Agg>();
  for (const r of pageQueries) {
    const [url = '/', query = ''] = r.keys ?? [];
    if (query) add(byQuery, `${normalizePath(url)}\n${query}`, r);
  }
  const total = { clicks: 0, impressions: 0, posw: 0 };
  for (const r of site) {
    total.clicks += r.clicks;
    total.impressions += r.impressions;
    total.posw += (r.position ?? 0) * r.impressions;
  }
  const shown = ([, a]: [string, Agg]) => a.impressions > 0;
  return {
    site: total.impressions > 0 ? metrics(total) : null,
    pages: [...byPage].filter(shown).map(([path, a]) => ({ path, ...metrics(a) })),
    queries: [...byQuery].filter(shown).map(([k, a]) => {
      const [path = '/', query = ''] = k.split('\n');
      return { path, query, ...metrics(a) };
    }),
  };
}

const TYPES = ['image', 'video', 'news', 'discover', 'googleNews'] as const;

export type GscSlice = {
  key: string;
  clicks: number;
  impressions: number;
  position: number | null;
};
const slice = (key: string, r: GscApiRow): GscSlice => ({
  key,
  clicks: Math.round(r.clicks),
  impressions: Math.round(r.impressions),
  position: r.position && r.impressions ? r.position : null,
});
const sliceBy = (rows: GscApiRow[], keyOf: (keys: string[]) => string) => {
  const m = new Map<string, Agg>();
  for (const r of rows) add(m, keyOf(r.keys ?? []), r);
  return [...m].map(([key, a]) => slice(key, { ...a, position: a.posw / (a.impressions || 1) }));
};
const lower = (keys: string[]) => (keys[0] ?? '').toLowerCase();

/**
 * Pages in AI Overviews and AI Mode, stored as one more appearance. Search Console reports them from
 * GOOGLE_AI_FROM on, without a position; earlier days come back empty.
 */
export const GOOGLE_AI = 'generative_ai';
export const GOOGLE_AI_FROM = '2026-05-18';

export function gscAiDays(rows: GscApiRow[]) {
  const days = new Map<string, GscApiRow[]>();
  for (const r of rows) {
    const [date = '', page = '/'] = r.keys ?? [];
    days.set(date, [...(days.get(date) ?? []), { ...r, keys: [page] }]);
  }
  return [...days].map(([date, list]) => ({ date, pages: aiPages(list) }));
}
const aiPages = (rows: GscApiRow[]) =>
  sliceBy(rows, (k) => normalizePath(k[0] ?? '/'))
    .filter((r) => r.impressions > 0)
    .map(({ key, ...m }) => ({ appearance: GOOGLE_AI, path: key, ...m, position: null }));

/**
 * Slices of one final day, about 15 requests: site totals by country, device, search type and
 * search appearance; pages by device, by appearance and in generative AI; image and video results
 * by page × query.
 * searchAppearance cannot be grouped with page, so each appearance is a page query filtered to it.
 */
export async function gscDaySlices(query: GscQuery, site: GscApiRow[], day: string) {
  const [country, device, appearance, pageDevice, image, video, googleAi, ...types] =
    await Promise.all([
      query(['country']),
      query(['device']),
      query(['searchAppearance']),
      query(['page', 'device']),
      query(['page', 'query'], { type: 'image' }),
      query(['page', 'query'], { type: 'video' }),
      day >= GOOGLE_AI_FROM ? query(['page'], { scope: 'generativeAi' }) : [],
      ...TYPES.map((type) => query([], { type })),
    ]);
  const byAppearance = await Promise.all(
    appearance.map(async (r) => {
      const name = r.keys?.[0] ?? '';
      const pages = await query(['page'], { appearance: name });
      return sliceBy(pages, (k) => normalizePath(k[0] ?? '/')).map(({ key, ...m }) => ({
        appearance: name.toLowerCase(),
        path: key,
        ...m,
      }));
    }),
  );
  const pageQuery = (rows: GscApiRow[]) =>
    sliceBy(
      rows.filter((r) => r.keys?.[1]),
      (k) => `${normalizePath(k[0] ?? '/')}\n${k[1]}`,
    ).map(({ key, ...m }) => {
      const [path = '/', q = ''] = key.split('\n');
      return { path, query: q, ...m };
    });
  const typeTotals = [
    ...sliceBy(site, () => 'web'),
    ...TYPES.flatMap((type, i) => sliceBy(types[i] ?? [], () => type)),
  ].filter((r) => r.impressions > 0);
  return {
    breakdown: [
      ...sliceBy(country, lower).map((r) => ({ dimension: 'country', ...r })),
      ...sliceBy(device, lower).map((r) => ({ dimension: 'device', ...r })),
      ...typeTotals.map((r) => ({ dimension: 'type', ...r })),
      ...sliceBy(appearance, lower).map((r) => ({ dimension: 'appearance', ...r })),
    ],
    devices: sliceBy(pageDevice, (k) => `${normalizePath(k[0] ?? '/')}\n${lower(k.slice(1))}`).map(
      ({ key, ...m }) => {
        const [path = '/', d = ''] = key.split('\n');
        return { path, device: d, ...m };
      },
    ),
    types: [
      ...pageQuery(image).map((r) => ({ type: 'image', ...r })),
      ...pageQuery(video).map((r) => ({ type: 'video', ...r })),
    ],
    appearances: [...byAppearance.flat(), ...aiPages(googleAi)],
  };
}

/** Hourly rows keyed by UTC hour; GSC returns hours in Pacific time with an offset. */
export const gscHours = (rows: GscApiRow[]) =>
  rows.map((r) => {
    const { key, ...m } = slice(new Date(r.keys?.[0] ?? '').toISOString(), r);
    return { hour: key, ...m };
  });
