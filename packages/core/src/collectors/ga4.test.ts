import { describe, expect, it } from 'vitest';
import { ga4Day, ga4Properties } from './ga4.ts';

const json = (body: object) => new Response(JSON.stringify(body));
const row = (dims: string[], values: number[]) => ({
  dimensionValues: dims.map((value) => ({ value })),
  metricValues: values.map((v) => ({ value: String(v) })),
});

describe('ga4Day', () => {
  it('sums paths that normalize alike and keeps only unpaid search and AI sources', async () => {
    const fetcher = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { dimensions: { name: string }[] };
      if (body.dimensions[0]?.name === 'pagePath')
        return json({
          rows: [
            row(['/a'], [3, 4, 2, 9, 1]),
            row(['/a/'], [1, 1, 1, 2, 0]),
            row(['(not set)'], [5, 5, 5, 5, 5]),
          ],
          rowCount: 3,
        });
      return json({
        rows: [
          row(['/a', 'google', 'organic'], [5]),
          row(['/a/', 'google', 'organic'], [2]),
          row(['/a', 'google', 'cpc'], [6]),
          row(['/a', 'chatgpt.com', 'referral'], [3]),
          row(['/a', '(direct)', '(none)'], [8]),
          row(['/a', 'news.example', 'referral'], [4]),
        ],
        rowCount: 6,
      });
    }) as typeof fetch;
    const got = await ga4Day('t', '123', '2026-11-01', fetcher);
    expect(got.pages).toEqual([
      { path: '/a', users: 4, sessions: 5, engagedSessions: 3, views: 11, conversions: 1 },
    ]);
    expect(got.refs).toEqual([
      { path: '/a', referrer: 'google', referrerGroup: 'google', aiAssistant: null, sessions: 7 },
      {
        path: '/a',
        referrer: 'chatgpt.com',
        referrerGroup: 'ai',
        aiAssistant: 'ChatGPT',
        sessions: 3,
      },
    ]);
  });
});

describe('ga4Properties', () => {
  it('maps web streams to their host and skips app streams', async () => {
    const fetcher = (async (url: string) =>
      url.includes('accountSummaries')
        ? json({ accountSummaries: [{ propertySummaries: [{ property: 'properties/9' }] }] })
        : json({
            dataStreams: [
              {
                type: 'WEB_DATA_STREAM',
                webStreamData: { defaultUri: 'https://www.shop.example' },
              },
              { type: 'ANDROID_APP_DATA_STREAM' },
            ],
          })) as typeof fetch;
    expect(await ga4Properties('t', fetcher)).toEqual([
      { externalId: '9', domain: 'shop.example' },
    ]);
  });
});
