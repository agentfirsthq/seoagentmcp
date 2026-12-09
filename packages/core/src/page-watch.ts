// note: tag scanning over served HTML, a page rendered in the browser shows empty fields; switch to HTMLRewriter if that bites.
import { normalizePath } from './normalize-path.ts';
import { hostOf } from './referrer.ts';
import { scanBlocks, scanTags, withoutTags } from './tag-scan.ts';

export const ROBOTS_PATH = '/robots.txt';

export type WatchField =
  | 'status'
  | 'redirect'
  | 'noindex'
  | 'canonical'
  | 'title'
  | 'meta_description'
  | 'h1'
  | 'robots';

export interface WatchSnapshot {
  path: string;
  status: number;
  redirectedTo: string | null;
  title: string | null;
  metaDescription: string | null;
  h1: string | null;
  canonical: string | null;
  noindex: boolean;
  body: string | null;
  textLength?: number | null;
}

export interface DetectedChange {
  path: string;
  field: WatchField;
  before: string | null;
  after: string | null;
  severity: 'critical' | 'info';
}

export type PageFields = {
  title: string | null;
  metaDescription: string | null;
  h1: string | null;
  canonical: string | null;
  noindex: boolean;
};

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e] ?? e);

const text = (raw: string | null): string | null => {
  if (raw === null) return null;
  const v = decode(raw).replace(/\s+/g, ' ').trim();
  return v.length > 0 ? v : null;
};

export const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? null) : null;
};

const HEAD_TAGS = 500;

export function readPage(html: string): PageFields {
  const metas = scanTags(html, 'meta', HEAD_TAGS);
  const nameOf = (tag: string) => (attr(tag, 'name') ?? '').toLowerCase();
  const inner = (name: string) => {
    const [b] = scanBlocks(html, name, 1);
    return b ? html.slice(b.innerStart, b.innerEnd) : null;
  };

  const title = text(inner('title'));
  const h1Raw = inner('h1');
  const h1 = text(h1Raw === null ? null : withoutTags(h1Raw, ''));

  const descriptionTag = metas.find((t) => nameOf(t) === 'description');
  const metaDescription = descriptionTag ? text(attr(descriptionTag, 'content')) : null;

  const canonicalTag = scanTags(html, 'link', HEAD_TAGS).find(
    (t) => (attr(t, 'rel') ?? '').toLowerCase() === 'canonical',
  );
  const canonical = canonicalTag ? text(attr(canonicalTag, 'href')) : null;

  const noindex = metas.some(
    (t) =>
      (nameOf(t) === 'robots' || nameOf(t) === 'googlebot') &&
      /\b(?:noindex|none)\b/i.test(attr(t, 'content') ?? ''),
  );

  return { title, metaDescription, h1, canonical, noindex };
}

export const visibleTextLength = (html: string): number =>
  html
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim().length;

/** Whether the group of `agent` (else `*`) forbids `path` with no longer allow rule over it. */
export function robotsBlocks(body: string, agent: string, path: string): boolean {
  const g = robotsGroups(body);
  const rules = g.get(agent) ?? g.get('*') ?? [];
  const longest = (kind: string) =>
    Math.max(
      -1,
      ...rules
        .filter((r) => r.startsWith(`${kind}: `))
        .map((r) => r.slice(kind.length + 2).trim())
        .filter((v) => v !== '' && path.startsWith(v))
        .map((v) => v.length),
    );
  return longest('disallow') > longest('allow');
}

function canonicalOf(c: string | null, url: string): string | null {
  if (!c) return null;
  return hostOf(c) === hostOf(url) ? normalizePath(c) : c;
}

export function snapshotOf(
  path: string,
  url: string,
  res: { status: number; redirectedTo: string | null; html: string | null },
): WatchSnapshot {
  const f = res.html !== null ? readPage(res.html) : null;
  return {
    path,
    status: res.status,
    redirectedTo: res.redirectedTo,
    title: f?.title ?? null,
    metaDescription: f?.metaDescription ?? null,
    h1: f?.h1 ?? null,
    canonical: canonicalOf(f?.canonical ?? null, url),
    noindex: f?.noindex ?? false,
    body: null,
    textLength: res.html !== null ? visibleTextLength(res.html) : null,
  };
}

export function robotsDirectives(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean)
    .map((l) => l.replace(/^([A-Za-z-]+)\s*:\s*/, (_, k: string) => `${k.toLowerCase()}: `));
}

export const broken = (s: number) => s === 0 || s >= 400;

export const recovered = (prev: WatchSnapshot, cur: WatchSnapshot) =>
  broken(prev.status) && !broken(cur.status);

export type TrackedLink = { url: string; expect: string | null };

/** `site_context.tracked_links`: one URL per line (short link or paid landing), optionally `-> expected final URL`. */
export function parseTrackedLinks(value: string): TrackedLink[] {
  return value.split('\n').flatMap((line) => {
    const [url = '', expect = ''] = line.split('->').map((p) => p.trim());
    if (!URL.canParse(url)) return [];
    return [{ url, expect: URL.canParse(expect) ? expect : null }];
  });
}

const utm = (u: URL) => [...u.searchParams].filter(([k]) => k.startsWith('utm_'));

/** What went wrong with a tracked link after following its redirects; empty when it lands as expected. */
export function trackedLinkIssues(link: TrackedLink, final: { url: string; status: number }) {
  if (broken(final.status)) return [`answers ${final.status || 'nothing'}`];
  const landed = new URL(final.url);
  const issues: string[] = [];
  if (link.expect) {
    const want = new URL(link.expect);
    if (
      hostOf(want.hostname) !== hostOf(landed.hostname) ||
      normalizePath(want.pathname) !== normalizePath(landed.pathname)
    )
      issues.push(
        `lands on ${landed.origin}${landed.pathname}, not ${want.origin}${want.pathname}`,
      );
  }
  const wanted = [...utm(new URL(link.url)), ...(link.expect ? utm(new URL(link.expect)) : [])];
  const lost = wanted.filter(([k, v]) => landed.searchParams.get(k) !== v).map(([k]) => k);
  if (lost.length) issues.push(`drops ${[...new Set(lost)].join(', ')}`);
  return issues;
}

const SEARCH_AGENTS = [
  '*',
  'googlebot',
  'bingbot',
  'yandex',
  'oai-searchbot',
  'chatgpt-user',
  'perplexitybot',
];

export function robotsGroups(text: string): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  let agents: string[] = [];
  let inRules = false;
  for (const line of robotsDirectives(text)) {
    const [key = '', ...rest] = line.split(': ');
    const value = rest.join(': ').trim();
    if (key === 'user-agent') {
      if (inRules) agents = [];
      inRules = false;
      const agent = value.toLowerCase();
      agents.push(agent);
      if (!groups.has(agent)) groups.set(agent, []);
    } else if (key === 'allow' || key === 'disallow') {
      inRules = true;
      for (const a of agents) groups.get(a)?.push(`${key}: ${value}`);
    }
  }
  return groups;
}

export function robotsTightened(before: string, after: string): boolean {
  const was = robotsGroups(before);
  const now = robotsGroups(after);
  const rules = (g: Map<string, string[]>, agent: string) =>
    new Set(g.get(agent) ?? g.get('*') ?? []);
  for (const agent of SEARCH_AGENTS) {
    const b = rules(was, agent);
    const a = rules(now, agent);
    for (const r of a)
      if (r.startsWith('disallow: ') && r !== 'disallow: ' && !b.has(r)) return true;
    for (const r of b) if (r.startsWith('allow: ') && !a.has(r)) return true;
  }
  const sitemaps = (t: string) => robotsDirectives(t).filter((l) => l.startsWith('sitemap: '));
  const kept = new Set(sitemaps(after));
  return sitemaps(before).some((s) => !kept.has(s));
}

export function diffSnapshots(prev: WatchSnapshot, cur: WatchSnapshot): DetectedChange[] {
  const out: DetectedChange[] = [];
  const add = (
    field: WatchField,
    before: string | number | boolean | null,
    after: string | number | boolean | null,
    severity: DetectedChange['severity'],
  ) =>
    out.push({
      path: cur.path,
      field,
      before: before === null ? null : String(before),
      after: after === null ? null : String(after),
      severity,
    });

  if (cur.path === ROBOTS_PATH) {
    const was = new Set(robotsDirectives(prev.body ?? ''));
    const now = new Set(robotsDirectives(cur.body ?? ''));
    const removed = [...was].filter((l) => !now.has(l));
    const added = [...now].filter((l) => !was.has(l));
    if (removed.length || added.length)
      add(
        'robots',
        removed.join('\n') || null,
        added.join('\n') || null,
        robotsTightened(prev.body ?? '', cur.body ?? '') ? 'critical' : 'info',
      );
    else if (broken(cur.status) !== broken(prev.status))
      add('status', prev.status, cur.status, 'critical');
    return out;
  }

  if (cur.status !== prev.status)
    add('status', prev.status, cur.status, broken(cur.status) ? 'critical' : 'info');
  if (broken(cur.status) || broken(prev.status)) return out;
  if (cur.redirectedTo !== prev.redirectedTo)
    add('redirect', prev.redirectedTo, cur.redirectedTo, 'info');
  if (cur.noindex !== prev.noindex)
    add('noindex', prev.noindex, cur.noindex, cur.noindex ? 'critical' : 'info');
  if (cur.canonical !== prev.canonical) {
    const away = cur.canonical !== null && cur.canonical !== cur.path;
    add('canonical', prev.canonical, cur.canonical, away ? 'critical' : 'info');
  }
  if (cur.title !== prev.title) add('title', prev.title, cur.title, 'info');
  if (cur.metaDescription !== prev.metaDescription)
    add('meta_description', prev.metaDescription, cur.metaDescription, 'info');
  if (cur.h1 !== prev.h1) add('h1', prev.h1, cur.h1, 'info');
  return out;
}
