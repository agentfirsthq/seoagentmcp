import { readPage } from './page-watch.ts';
import type { SitemapPage } from './sitemap.ts';

export const MAX_COMPETITORS = 50;

export function parseCompetitors(value: string | null | undefined, own?: string): string[] {
  const out = new Set<string>();
  for (const raw of (value ?? '').split(/[\n,;\s]+/)) {
    const host = raw
      .trim()
      .toLowerCase()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
      .replace(/[/?#].*$/, '')
      .replace(/^www\./, '');
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) && host !== own) out.add(host);
  }
  return [...out].slice(0, MAX_COMPETITORS);
}

export type RivalFingerprint = { title: string | null; h1: string | null; textHash: string | null };
export type RivalDiff = {
  field: 'title' | 'h1' | 'content';
  before: string | null;
  after: string | null;
};

// cyrb53: 53 bits, synchronous, enough to tell two versions of a page apart.
function hash(s: string) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

const CHROME = ['script', 'style', 'noscript', 'svg', 'nav', 'header', 'footer', 'aside', 'form'];
const MAIN = ['main', 'article'];
const BLOCK_OPEN = new RegExp(`<(?:[\\w-]+:)?(${[...CHROME, ...MAIN].join('|')})(?![\\w:-])`, 'iy');

/** Text of the main content, so a changed menu or banner does not read as an edited page. */
export function mainText(html: string): string {
  const dead = new Set<string>();
  const closers = new Map<string, RegExp>();
  const closer = (name: string) => {
    const known = closers.get(name);
    if (known) return known;
    const re = new RegExp(`</(?:[\\w-]+:)?${name}\\s*>`, 'iy');
    closers.set(name, re);
    return re;
  };
  const closeOf = (name: string, from: number) => {
    const re = closer(name);
    for (let at = html.indexOf('</', from); at >= 0; at = html.indexOf('</', at + 2)) {
      re.lastIndex = at;
      const m = re.exec(html);
      if (m) return { at, end: at + m[0].length };
    }
    return null;
  };
  let out = '';
  let at = 0;
  let main = { name: '', from: -1, to: -1 };
  let noCommentEnd = false;
  for (let lt = html.indexOf('<'); lt >= 0; lt = html.indexOf('<', at)) {
    if (!noCommentEnd && html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      if (end >= 0) {
        out += `${html.slice(at, lt)} `;
        at = end + 3;
        continue;
      }
      noCommentEnd = true;
    }
    const gt = html.indexOf('>', lt);
    if (gt < 0) break;
    BLOCK_OPEN.lastIndex = lt;
    const name = BLOCK_OPEN.exec(html)?.[1]?.toLowerCase();
    if (name && CHROME.includes(name) && !dead.has(name)) {
      const close = closeOf(name, gt + 1);
      if (close) {
        out += `${html.slice(at, lt)} `;
        at = close.end;
        continue;
      }
      dead.add(name);
    }
    out += html.slice(at, lt);
    if (main.name && main.to < 0 && html.startsWith('</', lt)) {
      const closing = closer(main.name);
      closing.lastIndex = lt;
      if (closing.test(html)) main.to = out.length;
    }
    out += ' ';
    at = gt + 1;
    if (name && MAIN.includes(name) && !main.name) main = { name, from: out.length, to: -1 };
  }
  out += html.slice(at);
  const text = main.from >= 0 && main.to > main.from ? out.slice(main.from, main.to) : out;
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function fingerprintOf(html: string): RivalFingerprint {
  const { title, h1 } = readPage(html);
  const text = mainText(html);
  return { title, h1, textHash: text.length >= 50 ? hash(text) : null };
}

export function diffFingerprint(prev: RivalFingerprint, cur: RivalFingerprint): RivalDiff[] {
  const out: RivalDiff[] = [];
  if (prev.title !== cur.title) out.push({ field: 'title', before: prev.title, after: cur.title });
  if (prev.h1 !== cur.h1) out.push({ field: 'h1', before: prev.h1, after: cur.h1 });
  if (prev.textHash && cur.textHash && prev.textHash !== cur.textHash)
    out.push({ field: 'content', before: null, after: null });
  return out;
}

export function diffSitemap(known: Map<string, string | null>, pages: SitemapPage[]) {
  const added: SitemapPage[] = [];
  const moved: SitemapPage[] = [];
  for (const p of pages) {
    if (!known.has(p.loc)) added.push(p);
    else if (p.lastmod && p.lastmod !== known.get(p.loc)) moved.push(p);
  }
  return { added, moved };
}

const STOP = new Set([
  'the',
  'a',
  'an',
  'of',
  'for',
  'and',
  'to',
  'in',
  'on',
  'is',
  'how',
  'what',
  'best',
  'vs',
]);
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !STOP.has(w));

/** Share of the query's words found in the page's title, H1 and URL: 0 to 1. */
export function topicalMatch(
  query: string,
  page: { url: string; title: string | null; h1: string | null },
) {
  const q = words(query);
  if (!q.length) return 0;
  let url = page.url;
  try {
    url = decodeURIComponent(url);
  } catch {}
  const hay = new Set(words(`${page.title ?? ''} ${page.h1 ?? ''} ${url}`));
  return q.filter((w) => hay.has(w)).length / q.length;
}
