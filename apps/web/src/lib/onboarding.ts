import type { GscProperty } from '@seoagentmcp/contracts';

/** "https://a.com/, sc-domain:b.com, c.com" → "a.com, sc-domain:b.com +1 more". */
export const mergedNames = (m: string[]) =>
  m
    .slice(0, 2)
    .map((h) => h.replace(/^https?:\/\//, '').replace(/\/$/, ''))
    .join(', ') + (m.length > 2 ? ` +${m.length - 2} more` : '');

/** Preselect sites already added and every site with clicks in the last 28 days. */
export const preselect = (props: GscProperty[]) =>
  new Set(props.filter((p) => p.added || p.clicks_28d > 0).map((p) => p.property));
