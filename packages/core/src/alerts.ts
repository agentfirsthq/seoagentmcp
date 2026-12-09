// Position and index alerts, plus a weekly-drop test: the last 7 days against
// the 28 before them, z on the standard error of a 7-day mean.
export const ALERT_LIMITS = {
  positionDrop: 3,
  clicksRatio: 0.5,
  minClicks: 10,
  minImpressions: 20,
  domainClicksRatio: 0.5,
  domainMinClicks: 20,
  dropZ: -2,
  dropMinMean: 5,
};

export interface QueryWindow {
  clicks: number;
  impressions: number;
  position: number | null;
}

export interface Fired {
  metric: 'clicks' | 'position';
  before: number;
  now: number;
}

const ratio = (now: number, before: number) => (before > 0 ? now / before : 1);

export function domainAlert(before: number, now: number, limits = ALERT_LIMITS): Fired | null {
  return before >= limits.domainMinClicks && ratio(now, before) <= limits.domainClicksRatio
    ? { metric: 'clicks', before, now }
    : null;
}

export function queryAlerts(before: QueryWindow, now: QueryWindow, limits = ALERT_LIMITS): Fired[] {
  const out: Fired[] = [];
  if (
    before.position !== null &&
    now.position !== null &&
    Math.min(before.impressions, now.impressions) >= limits.minImpressions &&
    now.position - before.position >= limits.positionDrop
  )
    out.push({ metric: 'position', before: before.position, now: now.position });
  if (before.clicks >= limits.minClicks && ratio(now.clicks, before.clicks) <= limits.clicksRatio)
    out.push({ metric: 'clicks', before: before.clicks, now: now.clicks });
  return out;
}

export function weeklyDrop(
  daily: number[],
  limits = ALERT_LIMITS,
): { z: number; pct: number; week: number; normal: number } | null {
  if (daily.length < 35) return null;
  const week = daily.slice(-7);
  const prior = daily.slice(-35, -7);
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const m = mean(prior);
  if (m < limits.dropMinMean) return null;
  const sd = Math.sqrt(prior.reduce((s, v) => s + (v - m) ** 2, 0) / prior.length) || 1;
  const w = mean(week);
  const z = (w - m) / (sd / Math.sqrt(7));
  return z <= limits.dropZ ? { z, pct: (w - m) / m, week: w, normal: m } : null;
}
