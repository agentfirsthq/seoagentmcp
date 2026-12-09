import { describe, expect, it } from 'vitest';
import { expectedCtr } from './ctr.ts';
import { boardTasks, contentGain, moveError, rankTasks, snippetGain } from './tasks.ts';

describe('rankTasks', () => {
  it('skips a page with a recent change and keeps the other', () => {
    const tasks = rankTasks(
      [
        { site: 'a.com', path: '/edited', gain: 50 },
        { site: 'a.com', path: '/other', gain: 10 },
      ],
      [{ site: 'a.com', path: '/edited', date: '2026-09-10' }],
      '2026-09-20',
    );
    expect(tasks.map((t) => t.path)).toEqual(['/other']);
  });

  it('orders by gain and keeps one task per page', () => {
    const big = snippetGain(300 * 28, 0.01, expectedCtr(4), 28);
    const small = snippetGain(100 * 28, 0.01, expectedCtr(4), 28);
    const tasks = rankTasks(
      [
        { site: 'a.com', path: '/small', gain: small },
        { site: 'a.com', path: '/big', gain: big },
        { site: 'a.com', path: '/big', gain: contentGain(300 * 28, 84, 28) },
      ],
      [],
      '2026-09-20',
    );
    expect(tasks.map((t) => [t.path, t.gain])).toEqual([
      ['/big', big],
      ['/small', small],
    ]);
  });
});

describe('boardTasks', () => {
  it('keeps a cannibal task when page tasks fill the site cap and one is on its leading page', () => {
    const pages = [89, 88, 58, 39, 26].map((gain, i) => ({
      site: 'a.example',
      path: `/p${i}`,
      gain,
      type: 'snippet',
    }));
    const cannibal = { site: 'a.example', path: '/p0', gain: 8, type: 'cannibal' };
    const tasks = boardTasks([...pages, cannibal], [], '2026-12-09', () => 5);
    expect(tasks.map((t) => t.type)).toEqual([...pages.map(() => 'snippet'), 'cannibal']);
  });

  it('gives language versions one task and drops a snippet lever tried twice without a win', () => {
    const found = [
      { site: 'a.example', path: '/guides/sizes', gain: 16, type: 'content' },
      { site: 'a.example', path: '/us/guides/sizes', gain: 10, type: 'content' },
      { site: 'a.example', path: '/en-gb/guides/sizes', gain: 8, type: 'snippet' },
      { site: 'a.example', path: '/guides/closet', gain: 59, type: 'snippet' },
      { site: 'a.example', path: '/guides/symbols', gain: 27, type: 'snippet' },
    ];
    const changes = [
      { site: 'a.example', path: '/us/guides/closet', date: '2026-11-07', title: 'title rewrite' },
      { site: 'a.example', path: '/guides/closet', date: '2026-10-29', title: 'auto: description' },
      {
        site: 'a.example',
        path: '/guides/symbols',
        date: '2026-09-01',
        title: 'title',
        verdict: 'helped',
      },
      { site: 'a.example', path: '/guides/symbols', date: '2026-10-01', title: 'meta description' },
    ];
    const tasks = boardTasks(found, changes, '2026-12-09', () => 5);
    expect(tasks.map((t) => t.path)).toEqual(['/guides/symbols', '/guides/sizes']);
  });
});

describe('moveError', () => {
  it('lets a run extend its own claim', () => {
    expect(moveError('agent', { to: 'agent' }, '2026-12-09')).toBeNull();
  });
});
