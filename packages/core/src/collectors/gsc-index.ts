import { normalizePath } from '../normalize-path.ts';
import { GSC_API, type GscApiRow, gscFetch, queryUrl } from './gsc.ts';

// Google allows 2,000 inspections a day per property; `perDay` stays far below it, and pages
// checked longest ago go first, so a site with more important pages rotates through them.
export const INDEX_LIMITS = { top: 100, perDay: 200, changeDays: 28 };

const INSPECT = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';

type RawInspect = {
  inspectionResult?: {
    indexStatusResult?: Partial<
      Record<
        | 'verdict'
        | 'coverageState'
        | 'indexingState'
        | 'robotsTxtState'
        | 'pageFetchState'
        | 'lastCrawlTime'
        | 'googleCanonical'
        | 'userCanonical',
        string
      >
    >;
    richResultsResult?: {
      verdict?: string;
      detectedItems?: {
        richResultType?: string;
        items?: { issues?: { issueMessage?: string }[] }[];
      }[];
    };
  };
};

export type Inspection = {
  verdict: string | null;
  coverageState: string | null;
  indexingState: string | null;
  robotsTxtState: string | null;
  pageFetchState: string | null;
  lastCrawlTime: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  richVerdict: string | null;
  richTypes: string | null;
  richIssues: string | null;
};

const joined = (list: (string | undefined)[]) =>
  [...new Set(list.filter((s): s is string => !!s))].join(', ') || null;

export function parseInspect(raw: RawInspect): Inspection {
  const i = raw.inspectionResult?.indexStatusResult ?? {};
  const rich = raw.inspectionResult?.richResultsResult;
  const items = rich?.detectedItems ?? [];
  return {
    verdict: i.verdict ?? null,
    coverageState: i.coverageState ?? null,
    indexingState: i.indexingState ?? null,
    robotsTxtState: i.robotsTxtState ?? null,
    pageFetchState: i.pageFetchState ?? null,
    lastCrawlTime: i.lastCrawlTime ?? null,
    googleCanonical: i.googleCanonical ?? null,
    userCanonical: i.userCanonical ?? null,
    richVerdict: rich?.verdict ?? null,
    richTypes: joined(items.map((d) => d.richResultType)),
    richIssues: joined(
      items.flatMap((d) =>
        (d.items ?? []).flatMap((x) => (x.issues ?? []).map((s) => s.issueMessage)),
      ),
    ),
  };
}

export const inspectUrl = async (
  token: string,
  property: string,
  url: string,
  fetcher: typeof fetch = fetch,
) =>
  parseInspect(
    await gscFetch<RawInspect>(fetcher, token, INSPECT, { inspectionUrl: url, siteUrl: property }),
  );

type RawSitemap = {
  path: string;
  lastSubmitted?: string;
  lastDownloaded?: string;
  isPending?: boolean;
  isSitemapsIndex?: boolean;
  errors?: string;
  warnings?: string;
  contents?: { submitted?: string; indexed?: string }[];
};

const sum = (list: (string | undefined)[]) =>
  list.length ? list.reduce((n, v) => n + Number(v ?? 0), 0) : null;

export async function listSitemaps(token: string, property: string, fetcher: typeof fetch = fetch) {
  const { sitemap = [] } = await gscFetch<{ sitemap?: RawSitemap[] }>(
    fetcher,
    token,
    `${GSC_API}/${encodeURIComponent(property)}/sitemaps`,
  );
  return sitemap.map((s) => ({
    url: s.path,
    lastSubmitted: s.lastSubmitted ?? null,
    lastDownloaded: s.lastDownloaded ?? null,
    isPending: s.isPending ?? false,
    isIndex: s.isSitemapsIndex ?? false,
    errors: Number(s.errors ?? 0),
    warnings: Number(s.warnings ?? 0),
    submitted: sum((s.contents ?? []).map((c) => c.submitted)),
    indexed: sum((s.contents ?? []).map((c) => c.indexed)),
  }));
}

/** Search Console's own URL for every page with clicks, best first, keyed by normalized path. */
export async function pageUrls(
  token: string,
  property: string,
  from: string,
  to: string,
  fetcher: typeof fetch = fetch,
) {
  const { rows = [] } = await gscFetch<{ rows?: GscApiRow[] }>(fetcher, token, queryUrl(property), {
    startDate: from,
    endDate: to,
    dimensions: ['page'],
    rowLimit: 1000,
    dataState: 'all',
  });
  const urls = new Map<string, string>();
  for (const r of rows) {
    const url = r.keys?.[0];
    if (url && r.clicks > 0 && !urls.has(normalizePath(url))) urls.set(normalizePath(url), url);
  }
  return urls;
}

export const propertyOrigin = (property: string) =>
  property.startsWith('sc-domain:')
    ? `https://${property.slice('sc-domain:'.length)}`
    : property.replace(/\/$/, '');

/**
 * The URL to inspect for a stored path. Stored paths are lowercased without a trailing slash, and
 * Google knows a page only by its exact URL, so a path Search Console has not shown us follows the
 * site's own slash convention.
 */
export function inspectionUrl(urls: Map<string, string>, origin: string, path: string) {
  const known = urls.get(normalizePath(path));
  if (known) return known;
  const all = [...urls.values()].filter((u) => new URL(u).pathname !== '/');
  const slashed = all.filter((u) => u.endsWith('/')).length * 2 > all.length;
  return `${origin}${path.replace(/\/$/, '')}${slashed || path === '/' ? '/' : ''}`.replace(
    /\/\/$/,
    '/',
  );
}

export function pickPages(
  groups: { path: string; url: string }[][],
  lastChecked: Map<string, string>,
  today: string,
  limit = INDEX_LIMITS.perDay,
) {
  const seen = new Set<string>();
  return groups
    .flat()
    .filter((p) => !seen.has(p.path) && seen.add(p.path) && lastChecked.get(p.path) !== today)
    .sort((a, b) => (lastChecked.get(a.path) ?? '').localeCompare(lastChecked.get(b.path) ?? ''))
    .slice(0, limit);
}

const sameUrl = (a: string, b: string) =>
  a.toLowerCase().replace(/\/$/, '') === b.toLowerCase().replace(/\/$/, '');

export const foreignCanonical = (i: Pick<Inspection, 'googleCanonical' | 'userCanonical'>) =>
  !!i.googleCanonical && !!i.userCanonical && !sameUrl(i.googleCanonical, i.userCanonical);

/** Why a page got worse since its previous inspection, or null; a first inspection never alerts. */
export function indexDrop(
  prev: Pick<Inspection, 'verdict' | 'googleCanonical' | 'userCanonical'> | null,
  now: Inspection,
) {
  if (!prev) return null;
  if (prev.verdict === 'PASS' && now.verdict !== 'PASS')
    return `left Google's index: ${now.coverageState ?? now.verdict ?? 'unknown state'}`;
  if (foreignCanonical(now) && !foreignCanonical(prev))
    return `Google picked another canonical: ${now.googleCanonical}`;
  return null;
}
