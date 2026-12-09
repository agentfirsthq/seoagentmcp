import { stem, words } from './missing-page.ts';
import { normalizePath } from './normalize-path.ts';

// note: links and paragraphs are read with regexes over the served HTML, so a page that renders
// its body in the browser shows no links; switch to HTMLRewriter or the crawl (E12-05) if that bites.
export const LINK_NEW_PAGE = { donors: 5, minLinks: 3, fetches: 10, recheckDays: 1, snippet: 240 };

export type DonorRow = { path: string; query: string; impressions: number; posw: number };
export type Candidate = {
  path: string;
  impressions: number;
  position: number | null;
  anchor: string;
};
export type Donor = Candidate & { paragraph: string | null; linked?: boolean };

const hits = (text: string, topic: Set<string>) =>
  words(text).filter((w) => topic.has(stem(w))).length;

/**
 * Pages with impressions for queries sharing two of the topic's words (one alone is often the
 * site's own niche word), best first, as many as one task may fetch.
 */
export function donorCandidates(rows: DonorRow[], topic: string[], newPath: string): Candidate[] {
  const want = new Set(topic.map(stem));
  const enough = Math.min(2, want.size);
  const byPath = new Map<
    string,
    { path: string; impressions: number; posw: number; anchor: string; hit: number; top: number }
  >();
  for (const r of rows) {
    const hit = hits(r.query, want);
    if (hit < enough || r.path === newPath) continue;
    const d = byPath.get(r.path) ?? {
      path: r.path,
      impressions: 0,
      posw: 0,
      anchor: r.query,
      hit: 0,
      top: 0,
    };
    d.impressions += r.impressions;
    d.posw += r.posw;
    if (hit > d.hit || (hit === d.hit && r.impressions > d.top))
      Object.assign(d, { anchor: r.query, hit, top: r.impressions });
    byPath.set(r.path, d);
  }
  return [...byPath.values()]
    .filter((d) => d.impressions > 0)
    .sort((a, b) => b.impressions - a.impressions || a.path.localeCompare(b.path))
    .slice(0, LINK_NEW_PAGE.fetches - 1)
    .map((d) => ({
      path: d.path,
      impressions: d.impressions,
      position: Math.round((d.posw / d.impressions) * 10) / 10,
      anchor: d.anchor,
    }));
}

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, '');

export function linksTo(html: string, pageUrl: string, path: string): boolean {
  const host = bareHost(new URL(pageUrl).hostname);
  for (const [, href] of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["']/gi)) {
    try {
      const u = new URL(href ?? '', pageUrl);
      if (bareHost(u.hostname) === host && normalizePath(u.pathname) === path) return true;
    } catch {}
  }
  return false;
}

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

function bestParagraph(html: string, topic: string[]): string | null {
  const want = new Set(topic.map(stem));
  const body = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  let best: string | null = null;
  let score = 0;
  for (const [, inner] of body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const text = plain(inner ?? '');
    const s = hits(text, want);
    if (s > score) [best, score] = [text, s];
  }
  const max = LINK_NEW_PAGE.snippet;
  return best && best.length > max ? `${best.slice(0, max - 1)}…` : best;
}

export function pickDonors(
  candidates: Candidate[],
  html: Map<string, string | null>,
  origin: string,
  newPath: string,
  topic: string[],
): Donor[] {
  const out: Donor[] = [];
  for (const c of candidates) {
    const page = html.get(c.path);
    if (!page || linksTo(page, `${origin}${c.path}`, newPath)) continue;
    out.push({ ...c, paragraph: bestParagraph(page, topic) });
    if (out.length === LINK_NEW_PAGE.donors) break;
  }
  return out;
}
