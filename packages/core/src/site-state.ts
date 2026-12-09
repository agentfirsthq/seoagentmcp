// A site-wide problem (a filter, a deindexed site) makes page-level fixes pointless until it is
// solved, so it becomes one site task and the site's page tasks wait behind it.
const SITE_LIMITS = {
  dropRatio: 0.4,
  minDailyImpressions: 20,
  minInspected: 5,
  indexedShare: 0.2,
  minKnown: 5,
  minSearchDays: 7,
};

export type SiteVolume = {
  site: string;
  recent: number;
  earlier: number;
  recentDays: number;
  earlierDays: number;
};
export type SiteIndex = { site: string; inspected: number; indexed: number };
/** Pages the site is known to have (sitemap or journal) against pages Google showed at all. */
export type SiteReach = { site: string; known: number; shown: number; searchDays: number };
export type SiteState =
  | { site: string; kind: 'site_drop'; recentPerDay: number; earlierPerDay: number }
  | { site: string; kind: 'site_index'; inspected: number; indexed: number }
  | { site: string; kind: 'site_index'; known: number; shown: number };

export function siteStates(
  volumes: SiteVolume[],
  index: SiteIndex[],
  reach: SiteReach[] = [],
): SiteState[] {
  const out: SiteState[] = [];
  for (const v of volumes) {
    const recentPerDay = v.recent / v.recentDays;
    const earlierPerDay = v.earlier / v.earlierDays;
    if (
      earlierPerDay >= SITE_LIMITS.minDailyImpressions &&
      recentPerDay < earlierPerDay * SITE_LIMITS.dropRatio
    )
      out.push({ site: v.site, kind: 'site_drop', recentPerDay, earlierPerDay });
  }
  for (const i of index)
    if (
      i.inspected >= SITE_LIMITS.minInspected &&
      i.indexed <= i.inspected * SITE_LIMITS.indexedShare
    )
      out.push({ site: i.site, kind: 'site_index', inspected: i.inspected, indexed: i.indexed });
  for (const r of reach)
    if (
      !out.some((o) => o.site === r.site && o.kind === 'site_index') &&
      r.known >= SITE_LIMITS.minKnown &&
      r.searchDays >= SITE_LIMITS.minSearchDays &&
      r.shown <= r.known * SITE_LIMITS.indexedShare
    )
      out.push({ site: r.site, kind: 'site_index', known: r.known, shown: r.shown });
  return out;
}

export function gateBySite<T extends { site: string; type: string }>(
  found: T[],
  states: SiteState[],
  waits: (f: T) => boolean = (f) => !f.type.startsWith('site_'),
): T[] {
  const blocked = new Set(states.map((s) => s.site));
  return found.filter((f) => !waits(f) || !blocked.has(f.site));
}
