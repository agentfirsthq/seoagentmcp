import { describe, expect, it } from 'vitest';
import { brandOf, feedSignals, hnSignals, mentions } from './launch-radar.ts';

describe('launch radar', () => {
  it('matches a brand as whole words only', () => {
    expect(brandOf('get-kylon.ai')).toBe('get kylon');
    expect(mentions('Show HN: Kylon, an SEO agent', 'kylon')).toBe(true);
    expect(mentions('Pylons for everyone', 'pylon')).toBe(false);
    expect(mentions('An ai tool', 'ai')).toBe(false);
  });

  it('keeps Hacker News stories that link the rival or name it', () => {
    const hits = [
      {
        title: 'Show HN: We built an agent',
        url: 'https://www.kylon.ai/launch',
        objectID: '1',
        created_at: '2026-12-08T10:00:00Z',
        points: 42,
      },
      {
        title: 'Kylon raises a seed round',
        url: 'https://news.example.com/x',
        objectID: '2',
        created_at: '2026-12-08T11:00:00Z',
      },
      {
        title: 'Unrelated',
        url: 'https://other.com',
        objectID: '3',
        created_at: '2026-12-08T12:00:00Z',
      },
    ];
    expect(hnSignals({ hits }, 'kylon.ai').map((s) => [s.url, s.score])).toEqual([
      ['https://news.ycombinator.com/item?id=1', 42],
      ['https://news.ycombinator.com/item?id=2', null],
    ]);
  });

  it('reads RSS and Atom items newer than the cut-off', () => {
    const rss = `<rss><channel>
      <item><title><![CDATA[Kylon 2.0 &amp; agents]]></title><link>https://ph.example.com/kylon</link><pubDate>Tue, 08 Dec 2026 08:00:00 GMT</pubDate></item>
      <item><title>Kylon old news</title><link>https://ph.example.com/old</link><pubDate>Mon, 01 Dec 2026 08:00:00 GMT</pubDate></item>
    </channel></rss>`;
    const atom = `<feed><entry><title>Meet Kylon</title><link rel="alternate" href="https://ph.example.com/meet"/><published>2026-12-09T01:00:00Z</published></entry></feed>`;
    expect(feedSignals(rss + atom, 'kylon.ai', 'product_hunt', '2026-12-07')).toEqual([
      {
        rival: 'kylon.ai',
        source: 'product_hunt',
        title: 'Kylon 2.0 & agents',
        url: 'https://ph.example.com/kylon',
        date: '2026-12-08',
        score: null,
      },
      {
        rival: 'kylon.ai',
        source: 'product_hunt',
        title: 'Meet Kylon',
        url: 'https://ph.example.com/meet',
        date: '2026-12-09',
        score: null,
      },
    ]);
  });
});
