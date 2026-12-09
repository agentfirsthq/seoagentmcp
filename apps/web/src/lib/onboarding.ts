import type { GscProperty } from '@seoagentmcp/contracts';

/** "https://a.com/, sc-domain:b.com, c.com" → "a.com, sc-domain:b.com +1 more". */
export const mergedNames = (m: string[]) =>
  m
    .slice(0, 2)
    .map((h) => h.replace(/^https?:\/\//, '').replace(/\/$/, ''))
    .join(', ') + (m.length > 2 ? ` +${m.length - 2} more` : '');

/** Search has not shown the site in 28 days: a new site with impressions but no clicks still counts. */
export const isDead = (p: GscProperty) => !p.added && p.impressions_28d === 0;

export const preselect = (props: GscProperty[]) =>
  new Set(props.filter((p) => !isDead(p)).map((p) => p.property));
