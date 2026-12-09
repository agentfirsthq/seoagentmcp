import { describe, expect, it } from 'vitest';
import { ctr, day, num, pct, plural, pos, range, rel, short, usd, when } from './format';

describe('format', () => {
  it('formats numbers, rates and positions', () => {
    expect(num(1234.4)).toBe('1,234');
    expect(num(null)).toBe('—');
    expect(ctr(0.0345)).toBe('3.5%');
    expect(pos(null)).toBe('—');
    expect(pos(8.26)).toBe('8.3');
  });

  it('signs percent deltas with a true minus', () => {
    expect(pct(0.06)).toBe('+6%');
    expect(pct(-0.18)).toBe('−18%');
    expect(pct(0)).toBe('0%');
  });

  it('takes the sign from the rounded value', () => {
    expect(pct(-0.004)).toBe('0%');
    expect(pct(0.004)).toBe('0%');
    expect(pct(-0.006)).toBe('−1%');
  });

  it('computes a relative change and refuses a missing or zero base', () => {
    expect(rel(110, 100)).toBeCloseTo(0.1);
    expect(rel(null, 100)).toBeNull();
    expect(rel(5, undefined)).toBeNull();
    expect(rel(5, 0)).toBeNull();
  });

  it('formats money, compact counts and plurals', () => {
    expect(usd(1.5)).toBe('$1.50');
    expect(short(999)).toBe('999');
    expect(short(1250)).toBe('1.3k');
    expect(plural(1, 'site')).toBe('1 site');
    expect(plural(0, 'site')).toBe('0 sites');
    expect(plural(2, 'query', 'queries')).toBe('2 queries');
  });

  it('formats dates in UTC', () => {
    expect(day('2026-11-03')).toBe('Nov 3');
    expect(when('2026-11-03T14:02:00Z')).toBe('Nov 3, 14:02');
    expect(range({ from: '2026-10-07', to: '2026-11-03' })).toBe('Oct 7 – Nov 3');
  });
});
