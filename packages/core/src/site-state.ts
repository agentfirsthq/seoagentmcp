// A site-wide problem (a filter, a deindexed site) makes page-level fixes pointless until it is
// solved, so it becomes one site task and the site's page tasks wait behind it.
export const SITE_LIMITS = {
  dropRatio: 0.4,
  minDailyImpressions: 20,
  minInspected: 5,
  indexedShare: 0.2,
};

export type SiteVolume = {
  site: string;
  recent: number;
  earlier: number;
  recentDays: number;
  earlierDays: number;
};
export type SiteIndex = { site: string; inspected: number; indexed: number };
export type SiteState =
  | { site: string; kind: 'site_drop'; recentPerDay: number; earlierPerDay: number }
  | { site: string; kind: 'site_index'; inspected: number; indexed: number };

export function siteStates(
  volumes: SiteVolume[],
  index: SiteIndex[],
  limits = SITE_LIMITS,
): SiteState[] {
  const out: SiteState[] = [];
  for (const v of volumes) {
    const recentPerDay = v.recent / v.recentDays;
    const earlierPerDay = v.earlier / v.earlierDays;
    if (
      earlierPerDay >= limits.minDailyImpressions &&
      recentPerDay < earlierPerDay * limits.dropRatio
    )
      out.push({ site: v.site, kind: 'site_drop', recentPerDay, earlierPerDay });
  }
  for (const i of index)
    if (i.inspected >= limits.minInspected && i.indexed <= i.inspected * limits.indexedShare)
      out.push({ site: i.site, kind: 'site_index', inspected: i.inspected, indexed: i.indexed });
  return out;
}

export function gateBySite<T extends { site: string; type: string }>(
  found: T[],
  states: SiteState[],
): T[] {
  const blocked = new Set(states.map((s) => s.site));
  return found.filter((f) => f.type.startsWith('site_') || !blocked.has(f.site));
}
