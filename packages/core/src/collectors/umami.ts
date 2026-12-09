import { normalizePath } from '../normalize-path.ts';
import {
  aiAssistant,
  type ReferrerGroup,
  referrerGroup,
  UTM_REFERRER_PREFIX,
} from '../referrer.ts';
import { SourceError } from './gsc.ts';

/**
 * Umami API, checked against umami-software/umami v2.20 and v3.3:
 * - self-hosted signs in with `POST /api/auth/login` and a Bearer token that does not expire;
 *   Umami Cloud (`https://api.umami.is/v1`) takes `x-umami-api-key` instead. 2FA blocks login.
 * - v3 answers `metrics/expanded` with pageviews, visitors and visits per row; v2 has only
 *   `metrics` with `{x, y}`, y being visitors. Numbers may arrive as strings (Postgres bigint).
 * - a filter like `referrer=t.co` reads `t` as an operator and fails, so values go as `eq.<value>`.
 * - a referrer filter applies to the pageview, so it returns entry pages from that referrer.
 */
export type UmamiConfig = {
  url: string;
  username?: string | undefined;
  password?: string | undefined;
  apiKey?: string | undefined;
};
export type UmamiFilter = { referrer?: string; utmSource?: string };
export type PathCount = {
  path: string;
  users: number;
  sessions: number | null;
  views: number | null;
  engagedSessions?: number | null;
  conversions?: number | null;
};
export type UmamiClient = ReturnType<typeof umamiClient>;

const LIMIT = 500;

const dayBounds = (day: string) => {
  const startAt = Date.parse(`${day}T00:00:00Z`);
  return { startAt, endAt: startAt + 86_400_000 - 1 };
};

const filterParams = (f: UmamiFilter) => ({
  ...(f.referrer !== undefined && { referrer: `eq.${f.referrer}` }),
  ...(f.utmSource !== undefined && { utmSource: `eq.${f.utmSource}` }),
});

/** `UMAMI_URL`, or `UMAMI_URL_HOME` for a website id stored as `home:<uuid>`. */
export function umamiConfig(env: Record<string, unknown>, instance: string | null): UmamiConfig {
  const at = (key: string) => {
    const v = env[instance ? `${key}_${instance.toUpperCase()}` : key];
    return typeof v === 'string' && v ? v : undefined;
  };
  const url = at('UMAMI_URL');
  const apiKey = at('UMAMI_API_KEY');
  const username = at('UMAMI_USERNAME');
  const password = at('UMAMI_PASSWORD');
  if (!url || !(apiKey || (username && password)))
    throw new SourceError(
      instance
        ? `Umami is not configured: set UMAMI_URL_${instance.toUpperCase()} with its key or login on the Worker`
        : 'Umami is not configured: add its URL and API key or login in Settings → Connections',
      401,
      false,
    );
  return { url: url.replace(/\/$/, ''), apiKey, username, password };
}

export function parseWebsiteId(externalId: string) {
  const m = /^(\w+):(.+)$/.exec(externalId);
  return m
    ? { instance: m[1] ?? null, websiteId: m[2] ?? '' }
    : { instance: null, websiteId: externalId };
}

export function umamiClient(cfg: UmamiConfig, fetcher: typeof fetch = fetch) {
  const api = cfg.apiKey ? cfg.url : `${cfg.url}/api`;
  let token: string | undefined;
  const versions = new Map<string, 'v2' | 'v3'>();

  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await fetcher(`${api}${path}`, init).catch((err: unknown) => {
      throw new SourceError(`Umami network: ${String(err)}`, 0, true);
    });
    if (!res.ok)
      throw new SourceError(
        `Umami ${res.status}: ${(await res.text()).slice(0, 300)}`,
        res.status,
        res.status === 429 || res.status >= 500,
        Number(res.headers.get('retry-after')) || undefined,
      );
    return (await res.json()) as T;
  };

  const headers = async (): Promise<Record<string, string>> => {
    if (cfg.apiKey) return { 'x-umami-api-key': cfg.apiKey };
    if (!token) {
      const res = await call<{ token?: string }>('/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: cfg.username, password: cfg.password }),
      });
      if (!res.token)
        throw new SourceError('Umami login returned no token: use a user without 2FA', 401, false);
      token = res.token;
    }
    return { authorization: `Bearer ${token}` };
  };

  const get = async <T>(path: string, params: Record<string, string | number>) =>
    call<T>(
      `${path}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`,
      { headers: await headers() },
    );

  const version = async (websiteId: string) => {
    const known = versions.get(websiteId);
    if (known) return known;
    let v: 'v2' | 'v3' = 'v3';
    try {
      await get(`/websites/${websiteId}/metrics/expanded`, {
        type: 'path',
        ...dayBounds('2026-01-01'),
        limit: 1,
      });
    } catch (err) {
      if (!(err instanceof SourceError && (err.status === 404 || err.status === 400))) throw err;
      v = 'v2';
    }
    versions.set(websiteId, v);
    return v;
  };

  const paged = async <T>(page: (offset: number) => Promise<T[]>) => {
    const out: T[] = [];
    for (let offset = 0; ; offset += LIMIT) {
      const rows = await page(offset);
      out.push(...rows);
      if (rows.length < LIMIT) return out;
    }
  };

  type V3Row = {
    name: string;
    pageviews?: number | string;
    visitors: number | string;
    visits?: number | string;
  };
  const metric = async (websiteId: string, day: string, type: string, filter: UmamiFilter = {}) => {
    const v3 = (await version(websiteId)) === 'v3';
    return paged(async (offset) => {
      const params = { type, ...dayBounds(day), limit: LIMIT, offset, ...filterParams(filter) };
      if (v3) return get<V3Row[]>(`/websites/${websiteId}/metrics/expanded`, params);
      const rows = await get<{ x: string; y: number | string }[]>(
        `/websites/${websiteId}/metrics`,
        {
          ...params,
          type: type === 'path' ? 'url' : type,
        },
      );
      return rows.map((r): V3Row => ({ name: r.x, visitors: r.y }));
    });
  };
  const num = (v: number | string | undefined) => (v === undefined ? null : Number(v) || 0);

  return {
    async websites() {
      const all: { id: string; domain: string }[] = [];
      for (let page = 1; ; page++) {
        const res = await get<{ data: { id: string; domain: string }[]; count: number }>(
          '/websites',
          { page, pageSize: 100 },
        );
        all.push(...res.data.map((w) => ({ id: w.id, domain: w.domain })));
        if (res.data.length === 0 || all.length >= res.count) return all;
      }
    },
    async paths(websiteId: string, day: string, filter: UmamiFilter = {}): Promise<PathCount[]> {
      return (await metric(websiteId, day, 'path', filter)).map((r) => ({
        path: r.name,
        users: num(r.visitors) ?? 0,
        sessions: num(r.visits),
        views: num(r.pageviews),
      }));
    },
    async referrers(websiteId: string, day: string, filter: UmamiFilter = {}) {
      return (await metric(websiteId, day, 'referrer', filter)).map((r) => r.name);
    },
    async utmSources(websiteId: string, day: string) {
      if ((await version(websiteId)) === 'v2') return [];
      return (await metric(websiteId, day, 'utmSource')).map((r) => r.name);
    },
  };
}

const add = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);

/** Sums rows whose paths normalize to the same page. */
export function mergePaths(list: PathCount[]): PathCount[] {
  const by = new Map<string, PathCount>();
  for (const r of list) {
    const path = normalizePath(r.path);
    const prev = by.get(path);
    by.set(
      path,
      prev
        ? {
            path,
            users: prev.users + r.users,
            sessions: add(prev.sessions, r.sessions),
            views: add(prev.views, r.views),
          }
        : { ...r, path },
    );
  }
  return [...by.values()];
}

/** `a − b` per raw path; paths with nothing left drop out. */
export function subtractCounts(a: PathCount[], b: PathCount[]): PathCount[] {
  const minus = (x: PathCount, k: 'users' | 'sessions' | 'views') => {
    const v = x[k];
    if (v === null) return null;
    const taken = b.filter((y) => y.path === x.path).reduce((s, y) => s + (y[k] ?? 0), 0);
    return Math.max(0, v - taken);
  };
  return a
    .map((x) => ({
      path: x.path,
      users: minus(x, 'users') ?? 0,
      sessions: minus(x, 'sessions'),
      views: minus(x, 'views'),
    }))
    .filter((x) => x.users > 0 || (x.sessions ?? 0) > 0);
}

export type ReferrerRow = {
  path: string;
  referrer: string;
  referrerGroup: ReferrerGroup;
  aiAssistant: string | null;
  sessions: number;
};

const referrerRows = (referrer: string, group: ReferrerGroup, paths: PathCount[]) =>
  mergePaths(paths).map(
    (p): ReferrerRow => ({
      path: p.path,
      referrer,
      referrerGroup: group,
      aiAssistant: group === 'ai' ? aiAssistant(referrer.replace(UTM_REFERRER_PREFIX, '')) : null,
      sessions: p.sessions ?? p.users,
    }),
  );

/**
 * One UTC day of a website: pages, and entry pages per search-engine or AI referrer. ChatGPT often
 * sends no referrer but tags `utm_source=chatgpt.com`; those visits go under `utm_source=<value>`,
 * minus the ones a stored referrer already counted.
 */
export async function umamiDay(client: UmamiClient, websiteId: string, day: string) {
  // note: one request per referrer, so 'other' referrers (often hundreds a day) are not stored;
  // keep them with a site-level row if a report ever needs the full referrer mix.
  const wanted = (r: string) => !['other', 'direct'].includes(referrerGroup(r));
  const pages = mergePaths(await client.paths(websiteId, day));
  const refs: ReferrerRow[] = [];
  for (const r of (await client.referrers(websiteId, day)).filter(wanted))
    refs.push(
      ...referrerRows(r, referrerGroup(r), await client.paths(websiteId, day, { referrer: r })),
    );
  for (const source of (await client.utmSources(websiteId, day)).filter((s) => aiAssistant(s))) {
    const tagged = await client.paths(websiteId, day, { utmSource: source });
    const seen: PathCount[] = [];
    for (const r of (await client.referrers(websiteId, day, { utmSource: source })).filter(wanted))
      seen.push(...(await client.paths(websiteId, day, { utmSource: source, referrer: r })));
    refs.push(
      ...referrerRows(`${UTM_REFERRER_PREFIX}${source}`, 'ai', subtractCounts(tagged, seen)),
    );
  }
  return { pages, refs };
}
