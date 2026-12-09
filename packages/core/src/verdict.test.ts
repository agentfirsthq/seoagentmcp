import { describe, expect, it } from 'vitest';
import {
  afterSpike,
  corridor,
  direction,
  groupChanges,
  judgeChange,
  judgeClicks,
  outcomeOf,
} from './verdict.ts';

const side = (clicks: number, impressions = 1400, position: number | null = 5) => ({
  clicks,
  impressions,
  position,
});

describe('judgeChange', () => {
  it('title: CTR halves at the same position — worse', () => {
    const j = judgeChange(['auto: title «a» → «b»'], { before: side(56), after: side(28) });
    expect(j?.metric).toBe('ctr');
    expect(j && direction(j)).toBe('worse');
  });

  it('expected clicks on a title change judges clicks, not CTR', () => {
    const j = judgeChange(
      ['auto: title «a» → «b»'],
      { before: side(56), after: side(28) },
      undefined,
      'clicks',
    );
    expect(j?.metric).toBe('clicks');
  });

  it('content: clicks corrected for the rest of the site — flat', () => {
    const j = judgeChange(
      ['added FAQ'],
      { before: side(84), after: side(42) },
      { before: 140, after: 70 },
    );
    expect(j).toMatchObject({ metric: 'clicks', baseline: 0.5, ratio: 1 });
    expect(j && direction(j)).toBe('flat');
  });

  it('rest of the site moved more than 2x — no verdict', () => {
    expect(judgeClicks({ before: 28, after: 84, restBefore: 28, restAfter: 224 })).toBeNull();
  });

  it('−25% within Poisson noise is flat, not worse', () => {
    const j = judgeClicks({ before: 28, after: 21, restBefore: 140, restAfter: 140 });
    expect(j?.ratio).toBeLessThan(0.8);
    expect(j && direction(j)).toBe('flat');
  });

  it('too few clicks — no verdict', () => {
    expect(judgeClicks({ before: 8, after: 6 })).toBeNull();
  });

  it('zero baseline is inconclusive, not "no effect"', () => {
    expect(outcomeOf(judgeClicks({ before: 0, after: 30 }))).toBe('inconclusive');
    expect(outcomeOf(judgeChange(['title'], { before: side(0), after: side(30) }))).toBe(
      'inconclusive',
    );
  });
});

describe('groupChanges', () => {
  it('a manual entry absorbs auto entries of its page for the next days, and leads the group', () => {
    const groups = groupChanges([
      { id: 'b', date: '2026-09-02', path: '/p', auto: true },
      { id: 'a', date: '2026-09-01', path: '/p', auto: false },
      { id: 'c', date: '2026-09-02', path: '/p', auto: true },
      { id: 'd', date: '2026-09-02', path: '/q', auto: true },
      { id: 'e', date: '2026-09-09', path: '/p', auto: true },
    ]);
    expect(groups.map((g) => g.map((c) => c.id))).toEqual([['a', 'b', 'c'], ['d'], ['e']]);
  });
});

describe('corridor', () => {
  it('is mean ± 2 sample sd', () => {
    expect(corridor([2, 4, 4, 4, 5, 5, 7, 9])).toMatchObject({
      mean: 5,
      lo: 5 - 2 * Math.sqrt(32 / 7),
    });
  });
});

describe('afterSpike', () => {
  const dates = Array.from({ length: 14 }, (_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`);

  it('two days carrying most of the after-window gap → spike with those dates', () => {
    const expected = dates.map(() => 100);
    const after = expected.map((c, i) => c + (i === 3 || i === 10 ? 50 : 1));
    const spike = afterSpike(dates, after, expected);
    expect(spike).not.toBeNull();
    expect(spike?.days).toHaveLength(2);
    expect(spike?.days).toEqual(expect.arrayContaining(['2026-01-04', '2026-01-11']));
  });

  it('even gap across 14 days → null', () => {
    const expected = dates.map(() => 100);
    const after = dates.map(() => 120);
    expect(afterSpike(dates, after, expected)).toBeNull();
  });
});
