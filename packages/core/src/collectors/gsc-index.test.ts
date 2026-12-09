import { describe, expect, it } from 'vitest';
import { indexDrop, inspectionUrl, parseInspect, pickPages } from './gsc-index.ts';

const inspect = (coverageState: string, verdict: string, googleCanonical = 'https://a.com/x') =>
  parseInspect({
    inspectionResult: {
      indexStatusResult: {
        verdict,
        coverageState,
        googleCanonical,
        userCanonical: 'https://a.com/x/',
        lastCrawlTime: '2026-11-20T04:00:00Z',
      },
      richResultsResult: {
        verdict: 'PASS',
        detectedItems: [
          {
            richResultType: 'Breadcrumbs',
            items: [{ issues: [{ issueMessage: 'Missing item' }] }],
          },
          { richResultType: 'FAQ', items: [{}, { issues: [{ issueMessage: 'Missing item' }] }] },
        ],
      },
    },
  });

describe('parseInspect', () => {
  it('flattens index and rich results, deduplicating types and issues', () => {
    expect(inspect('Submitted and indexed', 'PASS')).toEqual({
      verdict: 'PASS',
      coverageState: 'Submitted and indexed',
      indexingState: null,
      robotsTxtState: null,
      pageFetchState: null,
      lastCrawlTime: '2026-11-20T04:00:00Z',
      googleCanonical: 'https://a.com/x',
      userCanonical: 'https://a.com/x/',
      richVerdict: 'PASS',
      richTypes: 'Breadcrumbs, FAQ',
      richIssues: 'Missing item',
    });
    expect(parseInspect({}).verdict).toBeNull();
  });
});

describe('indexDrop', () => {
  const indexed = inspect('Submitted and indexed', 'PASS');
  it('fires when an indexed page becomes crawled but not indexed', () => {
    expect(indexDrop(indexed, inspect('Crawled - currently not indexed', 'NEUTRAL'))).toBe(
      "left Google's index: Crawled - currently not indexed",
    );
  });
  it('fires when Google moves the canonical to another URL, ignoring a trailing slash', () => {
    expect(indexDrop(indexed, inspect('Submitted and indexed', 'PASS'))).toBeNull();
    expect(indexDrop(indexed, inspect('Duplicate', 'PASS', 'https://a.com/other'))).toBe(
      'Google picked another canonical: https://a.com/other',
    );
  });
  it('stays quiet on a first inspection and on a page that was never indexed', () => {
    expect(indexDrop(null, inspect('Crawled - currently not indexed', 'NEUTRAL'))).toBeNull();
    const out = inspect('Discovered - currently not indexed', 'NEUTRAL');
    expect(indexDrop(out, inspect('Crawled - currently not indexed', 'NEUTRAL'))).toBeNull();
  });
});

describe('pickPages', () => {
  it('keeps group order and one entry per path, oldest check first, skipping today', () => {
    const p = (path: string) => ({ path, url: `https://a.com${path}` });
    const checked = new Map([
      ['/a', '2026-11-20'],
      ['/b', '2026-11-22'],
      ['/c', '2026-11-10'],
    ]);
    const got = pickPages(
      [
        [p('/a'), p('/new')],
        [p('/b'), p('/a')],
        [p('/c'), p('/d')],
      ],
      checked,
      '2026-11-22',
      3,
    );
    expect(got.map((x) => x.path)).toEqual(['/new', '/d', '/c']);
  });
});

describe('inspectionUrl', () => {
  it("follows the site's trailing-slash convention for paths Search Console has not shown", () => {
    const slashed = new Map([
      ['/', 'https://a.com/'],
      ['/guides/a', 'https://a.com/guides/A/'],
      ['/b', 'https://a.com/b/'],
    ]);
    expect(inspectionUrl(slashed, 'https://a.com', '/guides/a')).toBe('https://a.com/guides/A/');
    expect(inspectionUrl(slashed, 'https://a.com', '/guides/new')).toBe(
      'https://a.com/guides/new/',
    );
    expect(inspectionUrl(new Map(), 'https://a.com', '/guides/new')).toBe(
      'https://a.com/guides/new',
    );
    expect(inspectionUrl(new Map(), 'https://a.com', '/')).toBe('https://a.com/');
  });
});
