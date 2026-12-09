// GA4 over plain fetch: Admin API for properties and their web streams, Data API runReport per day.
// sessionSource already carries utm_source, so ChatGPT links tagged utm_source=chatgpt.com arrive as
// the source chatgpt.com and need no separate pass, unlike Umami.
import { normalizePath } from '../normalize-path.ts';
import { aiAssistant, hostOf, referrerGroup } from '../referrer.ts';
import { gscFetch } from './gsc.ts';
import type { PathCount, ReferrerRow } from './umami.ts';

const ADMIN = 'https://analyticsadmin.googleapis.com/v1beta';
const DATA = 'https://analyticsdata.googleapis.com/v1beta';
const LIMIT = 100_000;

type Report = {
  rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[];
  rowCount?: number;
};

const ga4 = <T>(fetcher: typeof fetch, token: string, url: string, body?: object) =>
  gscFetch<T>(fetcher, token, url, body, 'GA4');

async function pages<T>(
  next: (pageToken?: string) => Promise<{ list: T[]; token: string | undefined }>,
) {
  const out: T[] = [];
  let token: string | undefined;
  do {
    const r = await next(token);
    out.push(...r.list);
    token = r.token;
  } while (token);
  return out;
}

export async function ga4Properties(token: string, fetcher: typeof fetch = fetch) {
  type Summaries = {
    accountSummaries?: { propertySummaries?: { property: string }[] }[];
    nextPageToken?: string;
  };
  type Streams = {
    dataStreams?: { type: string; webStreamData?: { defaultUri?: string } }[];
    nextPageToken?: string;
  };
  const properties = await pages(async (pageToken) => {
    const r = await ga4<Summaries>(
      fetcher,
      token,
      `${ADMIN}/accountSummaries?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`,
    );
    return {
      list: (r.accountSummaries ?? []).flatMap((a) => a.propertySummaries ?? []),
      token: r.nextPageToken,
    };
  });
  const found: { externalId: string; domain: string }[] = [];
  for (const { property } of properties) {
    const streams = await pages(async (pageToken) => {
      const r = await ga4<Streams>(
        fetcher,
        token,
        `${ADMIN}/${property}/dataStreams?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`,
      );
      return { list: r.dataStreams ?? [], token: r.nextPageToken };
    });
    for (const s of streams) {
      const uri = s.webStreamData?.defaultUri;
      if (s.type === 'WEB_DATA_STREAM' && uri)
        found.push({ externalId: property.replace('properties/', ''), domain: hostOf(uri) });
    }
  }
  return found;
}

async function report(
  fetcher: typeof fetch,
  token: string,
  propertyId: string,
  day: string,
  dimensions: string[],
  metrics: string[],
) {
  const rows: { dims: string[]; values: number[] }[] = [];
  for (let offset = 0; ; offset += LIMIT) {
    const r = await ga4<Report>(fetcher, token, `${DATA}/properties/${propertyId}:runReport`, {
      dateRanges: [{ startDate: day, endDate: day }],
      dimensions: dimensions.map((name) => ({ name })),
      metrics: metrics.map((name) => ({ name })),
      limit: LIMIT,
      offset,
    });
    for (const row of r.rows ?? [])
      rows.push({
        dims: row.dimensionValues.map((d) => d.value),
        values: row.metricValues.map((m) => Number(m.value) || 0),
      });
    if (!r.rows?.length || offset + r.rows.length >= (r.rowCount ?? 0)) return rows;
  }
}

// GA4's own default channel grouping treats these mediums as paid traffic.
const PAID_MEDIUM = /^(.*cp.*|ppc|retargeting|paid.*)$/i;

/**
 * One day of a GA4 property: pages, and landing pages per search-engine or AI source, ads left out. Paths that
 * normalize to the same page are summed; `(not set)` and other non-paths are dropped.
 */
export async function ga4Day(
  token: string,
  propertyId: string,
  day: string,
  fetcher: typeof fetch = fetch,
): Promise<{ pages: PathCount[]; refs: ReferrerRow[] }> {
  const [pageRows, sourceRows] = await Promise.all([
    report(
      fetcher,
      token,
      propertyId,
      day,
      ['pagePath'],
      ['activeUsers', 'sessions', 'engagedSessions', 'screenPageViews', 'keyEvents'],
    ),
    report(
      fetcher,
      token,
      propertyId,
      day,
      ['landingPage', 'sessionSource', 'sessionMedium'],
      ['sessions'],
    ),
  ]);
  const byPath = new Map<string, PathCount>();
  for (const { dims, values } of pageRows) {
    if (!dims[0]?.startsWith('/')) continue;
    const path = normalizePath(dims[0]);
    const [users = 0, sessions = 0, engaged = 0, views = 0, conversions = 0] = values;
    const p = byPath.get(path);
    byPath.set(path, {
      path,
      users: (p?.users ?? 0) + users,
      sessions: (p?.sessions ?? 0) + sessions,
      engagedSessions: (p?.engagedSessions ?? 0) + engaged,
      views: (p?.views ?? 0) + views,
      conversions: (p?.conversions ?? 0) + conversions,
    });
  }
  const refs = new Map<string, ReferrerRow>();
  for (const { dims, values } of sourceRows) {
    const [landing, source = '', medium = ''] = dims;
    const group = referrerGroup(source);
    if (!landing?.startsWith('/') || group === 'other' || group === 'direct') continue;
    if (PAID_MEDIUM.test(medium)) continue;
    const path = normalizePath(landing);
    const key = `${path} ${source}`;
    const sessions = (refs.get(key)?.sessions ?? 0) + (values[0] ?? 0);
    refs.set(key, {
      path,
      referrer: source,
      referrerGroup: group,
      aiAssistant: group === 'ai' ? aiAssistant(source) : null,
      sessions,
    });
  }
  return { pages: [...byPath.values()], refs: [...refs.values()] };
}
