import { attr } from './page-watch.ts';
import { hostOf } from './referrer.ts';
import { scanTags } from './tag-scan.ts';

export const BACKLINKS = { checkEveryDays: 7, perRun: 30, pageBytes: 1_500_000 };

/** How the page links the site: `follow` wins over `nofollow`; null when it does not link it at all. */
export function linkTo(html: string, base: string, domain: string): 'follow' | 'nofollow' | null {
  let found: 'follow' | 'nofollow' | null = null;
  for (const tag of scanTags(html, 'a', 5000)) {
    const href = attr(tag, 'href')?.trim();
    if (!href || !URL.canParse(href, base)) continue;
    const host = hostOf(new URL(href, base).href);
    if (host !== domain && !host.endsWith(`.${domain}`)) continue;
    if (!/\b(nofollow|ugc|sponsored)\b/i.test(attr(tag, 'rel') ?? '')) return 'follow';
    found = 'nofollow';
  }
  return found;
}
