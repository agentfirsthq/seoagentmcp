import type { SitemapPage } from './sitemap.ts';

export const INDEXNOW = {
  endpoint: 'https://api.indexnow.org/indexnow',
  maxUrls: 10_000,
  lossHold: 0.3,
  buildLastmod: 0.9,
  minPages: 20,
};

export type IndexNowPlan = {
  added: string[];
  changed: string[];
  removed: string[];
  held: 'url_loss' | 'build_lastmod' | null;
};

/**
 * URLs to push after a sitemap read against the previous one. A read that loses 30% of the URLs is
 * held whole (a broken sitemap, not a cleanup); when nearly every lastmod moved at once the build
 * stamps lastmod, so only added and removed URLs go out.
 */
export function planIndexNow(
  previous: Map<string, string | null>,
  pages: SitemapPage[],
): IndexNowPlan {
  const now = new Set(pages.map((p) => p.loc));
  const added = pages.filter((p) => !previous.has(p.loc)).map((p) => p.loc);
  const changed = pages
    .filter((p) => previous.has(p.loc) && p.lastmod && p.lastmod !== previous.get(p.loc))
    .map((p) => p.loc);
  const removed = [...previous.keys()].filter((u) => !now.has(u));
  if (previous.size >= INDEXNOW.minPages && removed.length / previous.size >= INDEXNOW.lossHold)
    return { added: [], changed: [], removed: [], held: 'url_loss' };
  const kept = pages.length - added.length;
  if (kept >= INDEXNOW.minPages && changed.length / kept >= INDEXNOW.buildLastmod)
    return { added, changed: [], removed, held: 'build_lastmod' };
  return { added, changed, removed, held: null };
}

export const indexNowUrls = (p: IndexNowPlan) =>
  [...p.added, ...p.changed, ...p.removed].slice(0, INDEXNOW.maxUrls);

export const validIndexNowKey = (key: string) => /^[a-zA-Z0-9-]{8,128}$/.test(key);
