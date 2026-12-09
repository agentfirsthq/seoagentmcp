import { isBrandPrompt } from './ai-answers.ts';

export type QueryClicks = { query: string; clicks: number; impressions: number; prev: number };
export type BrandSide = { clicks: number; impressions: number; previous_clicks: number };
export type BrandSplit = { brand: BrandSide; non_brand: BrandSide; brand_share: number };

const side = (): BrandSide => ({ clicks: 0, impressions: 0, previous_clicks: 0 });

/** Query-grain clicks split by whether the query names the site; anonymized queries are in neither side. */
export function splitBrandQueries(rows: QueryClicks[], terms: string[]): BrandSplit {
  const brand = side();
  const nonBrand = side();
  for (const r of rows) {
    const s = isBrandPrompt(r.query, { terms }) ? brand : nonBrand;
    s.clicks += r.clicks;
    s.impressions += r.impressions;
    s.previous_clicks += r.prev;
  }
  const total = brand.clicks + nonBrand.clicks;
  return {
    brand,
    non_brand: nonBrand,
    brand_share: total ? Math.round((brand.clicks / total) * 1000) / 1000 : 0,
  };
}
