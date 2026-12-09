import { describe, expect, it } from 'vitest';
import { findSpike, spikeAgainst } from './spike.ts';

const nov = (day: number, delta: number) => ({
  id: `2026-11-${String(day).padStart(2, '0')}`,
  delta,
});

describe('findSpike', () => {
  it('returns a spike when two days carry 80% of a rise', () => {
    const days = [...Array.from({ length: 12 }, (_, i) => nov(i + 1, 1)), nov(13, 30), nov(14, 18)];
    expect(findSpike(days)).toEqual({
      days: ['2026-11-13', '2026-11-14'],
      pages: [],
      share: 0.8,
    });
  });

  it('returns null for an even rise over 14 days', () => {
    const days = Array.from({ length: 14 }, (_, i) => nov(i + 1, 10));
    expect(findSpike(days)).toBeNull();
  });

  it('returns a spike when one page carries 70% of a drop', () => {
    const days = Array.from({ length: 14 }, (_, i) => nov(i + 1, -10));
    const pages = [
      { id: '/drop', delta: -70 },
      { id: '/a', delta: -12 },
      { id: '/b', delta: -10 },
      { id: '/c', delta: -8 },
    ];
    expect(findSpike(days, pages)).toEqual({
      days: [],
      pages: ['/drop', '/a'],
      share: 0.82,
    });
  });

  it('ignores days when fewer than 7 are given', () => {
    const days = [...Array.from({ length: 4 }, (_, i) => nov(i + 20, 5)), nov(25, 45), nov(26, 35)];
    expect(findSpike(days)).toBeNull();
  });

  it('keeps opposite-sign items out of the share', () => {
    const days = [
      ...Array.from({ length: 11 }, (_, i) => nov(i + 18, 0.5)),
      nov(29, 2),
      nov(30, -5),
      { id: '2026-12-01', delta: 8 },
    ];
    expect(findSpike(days)).toEqual({
      days: ['2026-11-29', '2026-12-01'],
      pages: [],
      share: 0.95,
    });
  });

  it('spikeAgainst needs a big enough change made of days, not of pages alone', () => {
    const week = (values: number[], start = 1) =>
      values.map((value, i) => ({ date: `2026-11-${String(start + i).padStart(2, '0')}`, value }));
    const flat = (v: number) => week(Array(7).fill(v), 23);
    const pages = [
      { id: '/', delta: 60 },
      { id: '/a', delta: 5 },
      { id: '/b', delta: 3 },
    ];
    expect(spikeAgainst('clicks', week([1, 1, 4, 5, 1, 1, 1]), flat(1))).toBeNull();
    expect(spikeAgainst('clicks', week(Array(7).fill(20)), flat(10), pages)).toBeNull();
    expect(spikeAgainst('clicks', week([10, 10, 50, 40, 10, 10, 10]), flat(10), pages)).toEqual({
      metric: 'clicks',
      days: ['2026-11-03', '2026-11-04'],
      pages: ['/', '/a'],
      share: 1,
    });
  });

  it('spikeAgainst reads a weekly rhythm that moved by 10% as no spike', () => {
    const rhythm = (scale: number, start: number) =>
      Array.from({ length: 7 }, (_, i) => {
        const date = `2026-11-${String(start + i).padStart(2, '0')}`;
        const weekend = [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
        return { date, value: (weekend ? 60 : 130) * scale };
      });
    expect(spikeAgainst('clicks', rhythm(0.9, 9), rhythm(1, 2))).toBeNull();
    expect(spikeAgainst('clicks', rhythm(1.1, 9), rhythm(1, 2))).toBeNull();
  });
});
