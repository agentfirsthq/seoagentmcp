import { describe, expect, it } from 'vitest';
import { cloudflareClient } from './cloudflare.ts';
import { SourceError } from './gsc.ts';

const UA = {
  chatgpt:
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
  gptbot:
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot',
  claudeSearch: 'Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +Claude-SearchBot@anthropic.com)',
  googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
};

/** A GraphQL endpoint that answers like Cloudflare's for one zone and day. */
function fakeCloudflare(body: unknown) {
  const sent: { variables: { zone: string; filter: Record<string, unknown> } }[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return Response.json(body);
  }) as typeof fetch;
  return { client: cloudflareClient('token', fetcher), sent };
}

const group = (count: number, path: string, userAgent: string) => ({
  count,
  dimensions: { path, userAgent },
});

describe('cloudflare crawlerDay', () => {
  it('sums requests per path and AI crawler with its category, other agents dropped', async () => {
    const { client, sent } = fakeCloudflare({
      data: {
        viewer: {
          zones: [
            {
              groups: [
                group(5, '/Pricing/', UA.chatgpt),
                group(2, '/pricing?utm=x', UA.chatgpt),
                group(7, '/pricing', UA.gptbot),
                group(3, '/robots.txt', UA.claudeSearch),
                group(40, '/pricing', UA.googlebot),
              ],
            },
          ],
        },
      },
      errors: null,
    });
    const rows = await client.crawlerDay('zone1', '2026-11-20');
    expect(rows).toEqual([
      { path: '/pricing', bot: 'ChatGPT-User', category: 'user', requests: 7 },
      { path: '/pricing', bot: 'GPTBot', category: 'training', requests: 7 },
      { path: '/robots.txt', bot: 'Claude-SearchBot', category: 'index', requests: 3 },
    ]);
    expect(sent[0]?.variables).toMatchObject({
      zone: 'zone1',
      filter: { datetime_geq: '2026-11-20T00:00:00Z', datetime_lt: '2026-11-21T00:00:00Z' },
    });
  });

  it('turns a GraphQL auth error into a fatal source error', async () => {
    const { client } = fakeCloudflare({
      data: null,
      errors: [{ message: 'not authorized for that account' }],
    });
    const err = await client.crawlerDay('zone1', '2026-11-20').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SourceError);
    expect(err).toMatchObject({ status: 403, retryable: false });
  });
});
