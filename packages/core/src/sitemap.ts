// Reads a sitemap set: sitemap.xml on the host, then on its www twin; an index is followed one level.
// note: tag scanning over XML, enough for sitemaps; switch to a streaming parser if one outgrows the byte cap.
import { readText } from './http-body.ts';
import { publicFetch } from './public-url.ts';
import { scanBlocks } from './tag-scan.ts';

export const SITEMAP_LIMITS = { bytes: 5_000_000, children: 20, pages: 5000, timeoutMs: 10_000 };
export const CRAWLER_UA = 'seoagentmcp competitor watch (+https://seoagentmcp.com/bot)';

export type SitemapPage = { loc: string; lastmod: string | null };
export type ParsedSitemap =
  | { kind: 'index'; locs: string[] }
  | { kind: 'urlset'; pages: SitemapPage[] };

const unwrap = (raw: string) => {
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(raw.trim());
  return (cdata ? (cdata[1] ?? '') : raw)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
};

const tag = (block: string, name: string, prefixed = true) => {
  const [b] = scanBlocks(block, name, 1, prefixed);
  return b ? unwrap(block.slice(b.innerStart, b.innerEnd)) || null : null;
};

const blocks = (xml: string, name: string) =>
  scanBlocks(xml, name).map((b) => xml.slice(b.start, b.end));

const SPACE = /[\s﻿]*/y;
const SUBSET_END = /\s*>/y;
const ROOT = /<(?:([\w-]+):)?(urlset|sitemapindex)(?![\w:-])/iy;
const DOCTYPE_CAP = 65_536;

function doctypeEnd(xml: string, from: number) {
  const limit = from + DOCTYPE_CAP;
  const gt = xml.indexOf('>', from);
  if (gt === -1 || gt > limit) return -1;
  const open = xml.slice(from, gt).indexOf('[');
  if (open === -1) return gt + 1;
  for (let close = xml.indexOf(']', from + open); close !== -1 && close <= limit; ) {
    SUBSET_END.lastIndex = close + 1;
    if (SUBSET_END.test(xml)) return SUBSET_END.lastIndex;
    close = xml.indexOf(']', close + 1);
  }
  return -1;
}

function prologEnd(xml: string) {
  let i = 0;
  let doctypes = 0;
  for (;;) {
    SPACE.lastIndex = i;
    SPACE.test(xml);
    i = SPACE.lastIndex;
    const end = xml.startsWith('<?', i)
      ? xml.indexOf('?>', i + 2) + 2
      : xml.startsWith('<!--', i)
        ? xml.indexOf('-->', i + 4) + 3
        : xml.slice(i, i + 9).toUpperCase() === '<!DOCTYPE'
          ? doctypes++ === 0
            ? doctypeEnd(xml, i + 9)
            : -1
          : null;
    if (end === null) return i;
    if (end <= 2) return -1;
    i = end;
  }
}

function sitemapRoot(xml: string) {
  const start = prologEnd(xml);
  if (start < 0) return null;
  ROOT.lastIndex = start;
  const m = ROOT.exec(xml);
  return m ? { kind: (m[2] ?? '').toLowerCase(), loc: m[1] ? `${m[1]}:loc` : 'loc' } : null;
}

export function parseSitemap(xml: string): ParsedSitemap {
  const root = sitemapRoot(xml);
  const locName = root?.loc ?? 'loc';
  if (root?.kind === 'sitemapindex')
    return {
      kind: 'index',
      locs: blocks(xml, 'sitemap').flatMap((b) => tag(b, locName, false) ?? []),
    };
  return {
    kind: 'urlset',
    pages: blocks(xml, 'url').flatMap((b) => {
      const loc = tag(b, locName, false);
      return loc ? [{ loc, lastmod: tag(b, 'lastmod') }] : [];
    }),
  };
}

export const lastmodDay = (lastmod: string | null) => {
  const day = lastmod?.slice(0, 10);
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
};

async function load(url: string, fetcher: typeof fetch): Promise<string | null> {
  try {
    const got = await publicFetch(
      url,
      {
        signal: AbortSignal.timeout(SITEMAP_LIMITS.timeoutMs),
        headers: { 'user-agent': CRAWLER_UA, accept: 'application/xml,text/xml,*/*' },
      },
      fetcher,
    );
    if (!got) return null;
    const body = await readText(got.res, SITEMAP_LIMITS.bytes, { gzip: true });
    return body !== null && sitemapRoot(body) ? body : null;
  } catch {
    return null;
  }
}

export function onDomain(url: string, domain: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.replace(/^www\./, '');
    const root = domain.replace(/^www\./, '');
    return host === root || host.endsWith(`.${root}`);
  } catch {
    return false;
  }
}

const hostsOf = (domain: string) =>
  domain.startsWith('www.') ? [domain, domain.slice(4)] : [domain, `www.${domain}`];

const ownPages = (pages: SitemapPage[], domain: string) =>
  pages.filter((p) => onDomain(p.loc, domain)).slice(0, SITEMAP_LIMITS.pages);

// A set with no page, or an index with an unreadable child, is a failed read: a partial set would
// make the missing pages look new on the next read.
export async function readSitemapSet(
  domain: string,
  fetcher: typeof fetch = fetch,
): Promise<{ host: string; pages: SitemapPage[] } | null> {
  for (const host of hostsOf(domain)) {
    const root = await load(`https://${host}/sitemap.xml`, fetcher);
    if (root === null) continue;
    const parsed = parseSitemap(root);
    if (parsed.kind === 'urlset') {
      const own = ownPages(parsed.pages, domain);
      if (own.length) return { host, pages: own };
      continue;
    }
    const pages: SitemapPage[] = [];
    let failed = false;
    for (const loc of parsed.locs
      .filter((l) => onDomain(l, domain))
      .slice(0, SITEMAP_LIMITS.children)) {
      const xml = await load(loc, fetcher);
      if (xml === null) {
        failed = true;
        break;
      }
      const child = parseSitemap(xml);
      if (child.kind === 'urlset') pages.push(...child.pages);
      if (pages.length >= SITEMAP_LIMITS.pages) break;
    }
    const own = ownPages(pages, domain);
    if (own.length && !failed) return { host, pages: own };
  }
  return null;
}
