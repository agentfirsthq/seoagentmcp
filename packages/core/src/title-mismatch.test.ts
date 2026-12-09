import { describe, expect, it } from 'vitest';
import { findTitleMismatches, type PageText, type QueryPage } from './title-mismatch.ts';

const row = (
  path: string,
  query: string,
  impressions: number,
  clicks = 0,
  posw = impressions * 8,
): QueryPage => ({ path, query, clicks, impressions, posw });

describe('findTitleMismatches', () => {
  it('flags a page whose top query is missing from title and H1', () => {
    const found = findTitleMismatches(
      [
        row('/bulking', 'whey protein price comparison', 906, 0, 6885.6),
        row('/bulking', 'bulking diet', 94),
      ],
      new Map([['/bulking', { title: 'Bulking diet guide', h1: 'How to bulk' }]]),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      path: '/bulking',
      query: 'whey protein price comparison',
      share: 0.906,
      position: 7.6,
    });
    expect(found[0]?.gain).toBeGreaterThan(0);
    expect(found[0]?.proposedPx).toBeLessThanOrEqual(580);
  });

  it('skips a page whose title carries the query words', () => {
    const found = findTitleMismatches(
      [row('/whey', 'whey protein price', 200)],
      new Map([['/whey', { title: 'Whey Protein Price Guide', h1: null }]]),
    );
    expect(found).toEqual([]);
  });

  it('skips a page with no snapshot yet', () => {
    const found = findTitleMismatches(
      [row('/bulking', 'whey protein price comparison', 906, 0, 6885.6)],
      new Map<string, PageText>(),
    );
    expect(found).toEqual([]);
  });
});
