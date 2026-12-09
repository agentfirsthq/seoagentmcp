import { describe, expect, it } from 'vitest';
import { brandProfile } from './ai-answers.ts';
import { splitBrandQueries } from './brand-split.ts';

const { terms } = brandProfile('seoagent.example', 'SEO Agent', '', 'sagent');

describe('splitBrandQueries', () => {
  it('splits clicks by brand terms on word boundaries and keeps previous clicks per side', () => {
    const out = splitBrandQueries(
      [
        { query: 'seo agent pricing', clicks: 30, impressions: 100, prev: 20 },
        { query: 'seoagent login', clicks: 10, impressions: 20, prev: 10 },
        { query: 'sagent mcp', clicks: 0, impressions: 5, prev: 0 },
        { query: 'seoagentic tools', clicks: 15, impressions: 300, prev: 5 },
        { query: 'gsc drop alerts', clicks: 45, impressions: 900, prev: 60 },
      ],
      terms,
    );
    expect(out.brand).toEqual({ clicks: 40, impressions: 125, previous_clicks: 30 });
    expect(out.non_brand).toEqual({ clicks: 60, impressions: 1200, previous_clicks: 65 });
    expect(out.brand_share).toBe(0.4);
  });
});
