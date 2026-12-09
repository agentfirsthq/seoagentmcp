import { describe, expect, it } from 'vitest';
import { DEFAULT_GROUPS, groupOf, parsePageGroups, scoreboard } from './page-groups.ts';

describe('parsePageGroups', () => {
  it('reads owner groups and falls back to the defaults', () => {
    expect(parsePageGroups('Money: /pricing, /signup\nbroken line\n')).toEqual([
      { name: 'money', patterns: ['/pricing', '/signup'] },
    ]);
    expect(parsePageGroups('')).toBe(DEFAULT_GROUPS);
  });
  it('puts a path in the first matching group', () => {
    expect(groupOf('/blog/notion-vs-coda', DEFAULT_GROUPS)).toBe('comparison');
    expect(groupOf('/pricing', DEFAULT_GROUPS)).toBe('other');
  });
});

describe('scoreboard', () => {
  it('sums clicks per group, weights position by impressions and counts striking queries', () => {
    const rows = scoreboard(
      [
        { path: '/vs/a', clicks: 10, prev: 5, impressions: 100, posw: 300 },
        { path: '/alternatives/b', clicks: 0, prev: 2, impressions: 300, posw: 3000 },
        { path: '/pricing', clicks: 7, prev: 7, impressions: 0, posw: 0 },
      ],
      [
        { path: '/vs/a', impressions: 40, position: 4 },
        { path: '/vs/a', impressions: 50, position: 3.9 },
        { path: '/alternatives/b', impressions: 60, position: 15 },
      ],
      DEFAULT_GROUPS,
    );
    expect(rows).toEqual([
      {
        group: 'comparison',
        pages: 2,
        clicks: 10,
        previous_clicks: 7,
        impressions: 400,
        position: 8.3,
        striking_queries: 2,
        striking_impressions: 100,
      },
      {
        group: 'other',
        pages: 1,
        clicks: 7,
        previous_clicks: 7,
        impressions: 0,
        position: null,
        striking_queries: 0,
        striking_impressions: 0,
      },
    ]);
  });
});
