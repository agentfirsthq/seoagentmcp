import { describe, expect, it } from 'vitest';
import { bingClient, bingSiteLinks, parseWcfDate, positionOf } from './bing.ts';
import { SourceError } from './gsc.ts';

const wcf = (ms: number, offset = '') => `/Date(${ms}${offset})/`;
const PT_MIDNIGHT = Date.UTC(2026, 10, 20, 8);

/** Answers like Bing's JSON API: `{d: ...}` per method, or an error status with a body. */
function fakeBing(answers: Record<string, unknown>, fail?: { status: number; body: unknown }) {
  const seen: URL[] = [];
  const fetcher = (async (url: string) => {
    const u = new URL(url);
    seen.push(u);
    if (fail) return new Response(JSON.stringify(fail.body), { status: fail.status });
    return Response.json({ d: answers[u.pathname.split('/').pop() ?? ''] ?? [] });
  }) as typeof fetch;
  return { client: bingClient('fake-key', fetcher), seen };
}

describe('bing dates and positions', () => {
  it('keeps the calendar day of the site time zone', () => {
    expect(parseWcfDate(wcf(PT_MIDNIGHT, '-0800'))).toBe('2026-11-20');
    expect(parseWcfDate(wcf(Date.UTC(2026, 10, 19, 21), '+0300'))).toBe('2026-11-20');
    expect(parseWcfDate(wcf(Date.UTC(2026, 10, 20)))).toBe('2026-11-20');
    expect(parseWcfDate('2026-11-20')).toBeNull();
  });

  it('prefers the impression position and reads -1 as no data', () => {
    expect(positionOf({ AvgImpressionPosition: 4.2, AvgClickPosition: 2 })).toBe(4.2);
    expect(positionOf({ AvgImpressionPosition: -1, AvgClickPosition: 2 })).toBe(2);
    expect(positionOf({ AvgImpressionPosition: -1, AvgClickPosition: -1 })).toBeNull();
  });
});

describe('bing stats', () => {
  it('maps site days, merges pages that normalise alike and weights position by impressions', async () => {
    const date = wcf(PT_MIDNIGHT, '-0800');
    const { client, seen } = fakeBing({
      GetRankAndTrafficStats: [{ Date: date, Clicks: 3, Impressions: 40 }],
      GetPageStats: [
        {
          Query: 'https://x.test/Pricing/',
          Date: date,
          Clicks: 1,
          Impressions: 10,
          AvgImpressionPosition: 2,
        },
        {
          Query: 'https://x.test/pricing?a=1',
          Date: date,
          Clicks: 2,
          Impressions: 30,
          AvgImpressionPosition: 6,
        },
        {
          Query: 'https://x.test/blank',
          Date: date,
          Clicks: 0,
          Impressions: 5,
          AvgImpressionPosition: -1,
        },
      ],
      GetQueryStats: [
        { Query: '  Best CRM ', Date: date, Clicks: 2, Impressions: 20, AvgClickPosition: 3 },
        { Query: '', Date: date, Clicks: 9, Impressions: 9 },
      ],
    });
    const stats = await client.stats('https://x.test/');
    expect(stats.site).toEqual([{ date: '2026-11-20', clicks: 3, impressions: 40 }]);
    expect(stats.pages).toEqual([
      { date: '2026-11-20', path: '/pricing', clicks: 3, impressions: 40, position: 5 },
      { date: '2026-11-20', path: '/blank', clicks: 0, impressions: 5, position: null },
    ]);
    expect(stats.queries).toEqual([
      { date: '2026-11-20', query: 'best crm', clicks: 2, impressions: 20, position: 3 },
    ]);
    expect(seen[0]?.searchParams.get('siteUrl')).toBe('https://x.test/');
    expect(seen[0]?.searchParams.get('apikey')).toBe('fake-key');
  });

  it('maps crawl counters and fills a missing one with 0', async () => {
    const { client } = fakeBing({
      GetCrawlStats: [
        {
          Date: wcf(PT_MIDNIGHT, '-0800'),
          CrawledPages: 120,
          CrawlErrors: 4,
          Code4xx: 3,
          InIndex: 900,
        },
      ],
    });
    expect(await client.crawl('https://x.test/')).toMatchObject([
      {
        date: '2026-11-20',
        crawledPages: 120,
        crawlErrors: 4,
        code4xx: 3,
        inIndex: 900,
        code5xx: 0,
      },
    ]);
  });
});

describe('bing sites', () => {
  it('keeps verified sites once per host, www ignored, and prefers https', () => {
    expect(
      bingSiteLinks([
        { Url: 'http://x.test/', IsVerified: true },
        { Url: 'https://www.x.test/', IsVerified: true },
        { Url: 'https://draft.test/', IsVerified: false },
        { Url: 'not a url', IsVerified: true },
      ]),
    ).toEqual([{ externalId: 'https://www.x.test/', domain: 'x.test' }]);
  });
});

describe('bing errors', () => {
  const failure = async (status: number, body: unknown) => {
    const { client } = fakeBing({}, { status, body });
    return client.sites().catch((e: unknown) => e as SourceError);
  };

  it('reads InvalidApiKey as a fatal 401 that names the key', async () => {
    const err = await failure(400, { ErrorCode: 3, Message: 'InvalidApiKey' });
    expect(err).toBeInstanceOf(SourceError);
    expect(err).toMatchObject({ status: 401, retryable: false });
    expect((err as Error).message).toContain('rejected the API key');
  });

  it('retries throttling and server errors, not other rejections', async () => {
    expect(await failure(400, { ErrorCode: 4, Message: 'ThrottleUser' })).toMatchObject({
      status: 429,
      retryable: true,
    });
    expect(await failure(503, {})).toMatchObject({ status: 503, retryable: true });
    expect(await failure(400, { ErrorCode: 2, Message: 'NotAuthorized' })).toMatchObject({
      status: 400,
      retryable: false,
    });
  });
});
