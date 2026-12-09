import { describe, expect, it } from 'vitest';
import { SourceError } from './gsc.ts';
import { umamiClient, umamiDay } from './umami.ts';

const DAY = '2026-11-20';
type Row = { name: string; pageviews: number; visitors: string | number; visits: number };
const row = (name: string, visits: number): Row => ({
  name,
  pageviews: visits * 2,
  visitors: String(visits),
  visits,
});

/** A v3 Umami that answers per metric type and filter, like the real one for one day. */
function fakeUmami(answers: Record<string, Row[]>, opts: { v2?: boolean } = {}) {
  const calls: string[] = [];
  const fetcher = (async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/auth/login')) return Response.json({ token: 't' });
    const p = url.searchParams;
    const ref = p.get('referrer');
    const utm = p.get('utmSource');
    const key = [p.get('type'), ref && `r:${ref}`, utm && `u:${utm}`].filter(Boolean).join(' ');
    calls.push(key);
    if (url.pathname.endsWith('/expanded') && opts.v2) return new Response('', { status: 404 });
    if (p.get('limit') === '1') return Response.json([]);
    const rows = answers[key] ?? [];
    return Response.json(opts.v2 ? rows.map((r) => ({ x: r.name, y: r.visitors })) : rows);
  }) as typeof fetch;
  const client = umamiClient({ url: 'https://u.test', username: 'a', password: 'b' }, fetcher);
  return { client, calls };
}

describe('umamiDay', () => {
  it('stores entry pages per search or AI referrer and AI-tagged visits no referrer counted', async () => {
    const { client, calls } = fakeUmami({
      path: [row('/A/', 5), row('/a?x=1', 1), row('/b', 3)],
      referrer: [row('google.com', 4), row('news.ycombinator.com', 9), row('chatgpt.com', 2)],
      'path r:eq.google.com': [row('/a', 4)],
      'path r:eq.chatgpt.com': [row('/b', 2)],
      utmSource: [row('chatgpt.com', 3), row('newsletter', 7)],
      'path u:eq.chatgpt.com': [row('/b', 3)],
      'referrer u:eq.chatgpt.com': [row('chatgpt.com', 2)],
      'path r:eq.chatgpt.com u:eq.chatgpt.com': [row('/b', 2)],
    });
    const got = await umamiDay(client, 'w', DAY);
    expect(got.pages).toEqual([
      { path: '/a', users: 6, sessions: 6, views: 12 },
      { path: '/b', users: 3, sessions: 3, views: 6 },
    ]);
    expect(got.refs).toEqual([
      {
        path: '/a',
        referrer: 'google.com',
        referrerGroup: 'google',
        aiAssistant: null,
        sessions: 4,
      },
      {
        path: '/b',
        referrer: 'chatgpt.com',
        referrerGroup: 'ai',
        aiAssistant: 'ChatGPT',
        sessions: 2,
      },
      {
        path: '/b',
        referrer: 'utm_source=chatgpt.com',
        referrerGroup: 'ai',
        aiAssistant: 'ChatGPT',
        sessions: 1,
      },
    ]);
    expect(calls).not.toContain('path r:eq.news.ycombinator.com');
    expect(calls).not.toContain('path u:eq.newsletter');
  });

  it('reads v2 as visitors per url and skips UTM, which v2 cannot filter', async () => {
    const { client } = fakeUmami(
      { url: [row('/a', 4)], referrer: [row('bing.com', 2)], 'url r:eq.bing.com': [row('/a', 2)] },
      { v2: true },
    );
    const got = await umamiDay(client, 'w', DAY);
    expect(got.pages).toEqual([{ path: '/a', users: 4, sessions: null, views: null }]);
    expect(got.refs).toEqual([
      { path: '/a', referrer: 'bing.com', referrerGroup: 'bing', aiAssistant: null, sessions: 2 },
    ]);
  });

  it('marks a rejected login as fatal and a server error as retryable', async () => {
    const answer = (status: number) =>
      umamiClient(
        { url: 'https://u.test', apiKey: 'k' },
        (async () => new Response('no', { status })) as unknown as typeof fetch,
      ).websites();
    await expect(answer(401)).rejects.toMatchObject({ status: 401, retryable: false });
    await expect(answer(503)).rejects.toBeInstanceOf(SourceError);
    await expect(answer(503)).rejects.toMatchObject({ retryable: true });
  });
});
