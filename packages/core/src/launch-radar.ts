import { scanBlocks } from './tag-scan.ts';

// note: Product Hunt is read from its public front-page feed, so a launch is caught only on the day it
// is featured there; the Product Hunt API with a token would find every launch by name.
export const RADAR = {
  hn: 'https://hn.algolia.com/api/v1/search_by_date',
  productHunt: 'https://www.producthunt.com/feed',
  news: 'https://news.google.com/rss/search',
  days: 2,
  minBrand: 3,
};

export type LaunchSource = 'product_hunt' | 'hacker_news' | 'news';
export type LaunchSignal = {
  rival: string;
  source: LaunchSource;
  title: string;
  url: string;
  date: string;
  score: number | null;
};

/** The name people type for a rival domain: `get-kylon.ai` → `get kylon`. */
export const brandOf = (domain: string) => (domain.split('.')[0] ?? '').replace(/-/g, ' ');

const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
export const mentions = (text: string, brand: string) =>
  brand.length >= RADAR.minBrand && words(text).includes(words(brand));

type HnHit = {
  title?: string | null;
  url?: string | null;
  objectID: string;
  created_at: string;
  points?: number | null;
};

/** Hacker News stories that link the rival's site or name it in the title. */
export function hnSignals(json: { hits?: HnHit[] }, rival: string): LaunchSignal[] {
  return (json.hits ?? []).flatMap((h) => {
    const title = h.title ?? '';
    const host = h.url && URL.canParse(h.url) ? new URL(h.url).hostname.replace(/^www\./, '') : '';
    const onSite = host === rival || host.endsWith(`.${rival}`);
    if (!onSite && !mentions(title, brandOf(rival))) return [];
    return [
      {
        rival,
        source: 'hacker_news' as const,
        title,
        url: `https://news.ycombinator.com/item?id=${h.objectID}`,
        date: h.created_at.slice(0, 10),
        score: h.points ?? null,
      },
    ];
  });
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s
    .replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITY[e] ?? '')
    .trim();

/** Items of an RSS or Atom feed: title, link and day. */
export function feedItems(xml: string) {
  const blocks = [...scanBlocks(xml, 'item', 200, false), ...scanBlocks(xml, 'entry', 200, false)];
  return blocks.map((b) => {
    const body = xml.slice(b.innerStart, b.innerEnd);
    const inner = (tag: string) => {
      const [x] = scanBlocks(body, tag, 1, false);
      return x ? decode(body.slice(x.innerStart, x.innerEnd)) : '';
    };
    const href = /<link[^>]*\bhref="([^"]+)"/i.exec(body)?.[1];
    const when = inner('pubDate') || inner('published') || inner('updated');
    const day = Number.isNaN(Date.parse(when)) ? '' : new Date(when).toISOString().slice(0, 10);
    return { title: inner('title'), url: decode(href ?? inner('link')), date: day };
  });
}

export function feedSignals(
  xml: string,
  rival: string,
  source: LaunchSource,
  since: string,
): LaunchSignal[] {
  const brand = brandOf(rival);
  return feedItems(xml)
    .filter((i) => i.url && i.date >= since && mentions(i.title, brand))
    .map((i) => ({ rival, source, title: i.title, url: i.url, date: i.date, score: null }));
}
