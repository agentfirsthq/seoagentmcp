import type { Period, Totals } from '@seoagentmcp/contracts';
import { addDays, type BrandSplit, daysBetween } from '@seoagentmcp/core';

export const num = (n: number) => n.toLocaleString('en-US');
export const round2 = (n: number) => Math.round(n * 100) / 100;
export const pct = (d: number | null) =>
  d === null ? 'n/a' : `${d >= 0 ? '+' : ''}${Math.round(d * 1000) / 10}%`;
export const change = (cur: number, prev: number) => (prev > 0 ? cur / prev - 1 : null);

export const totalsLine = (c: Totals, p: Totals | null) =>
  `${num(c.clicks)} clicks (${pct(change(c.clicks, p?.clicks ?? 0))}), ${num(c.impressions)} impressions ` +
  `(${pct(change(c.impressions, p?.impressions ?? 0))}), CTR ${Math.round(c.ctr * 1000) / 10}%, ` +
  `avg position ${c.position ?? 'n/a'}`;

export const brandLine = (b: BrandSplit | null) =>
  b && b.brand.clicks + b.non_brand.clicks > 0
    ? ` Non-brand ${num(b.non_brand.clicks)} clicks (${pct(change(b.non_brand.clicks, b.non_brand.previous_clicks))}), brand ${num(b.brand.clicks)} (${pct(change(b.brand.clicks, b.brand.previous_clicks))}).`
    : '';

export const beforeData = (p: Period, dataFrom: string | null | undefined) =>
  dataFrom && p.from < dataFrom ? `${p.from}..${p.to} starts before data (${dataFrom}).` : null;

export const hiddenLine = (h: { share: number }) =>
  h.share >= 0.005
    ? ` ${pct(h.share).slice(1)} of clicks are missing from query rows (anonymized or past the API row cap): get_queries understates them, get_pages does not.`
    : '';

export const priorWindow = (p: Period): Period => {
  const days = daysBetween(p.from, p.to) + 1;
  return { from: addDays(p.from, -days), to: addDays(p.from, -1) };
};
