import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, eachDay, isIsoDate } from './dates.ts';

describe('dates', () => {
  it('addDays crosses month and year boundaries', () => {
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });

  it('daysBetween is signed and ignores DST', () => {
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31);
    expect(daysBetween('2026-04-01', '2026-03-01')).toBe(-31);
  });

  it('eachDay is inclusive and empty for a reversed range', () => {
    expect(eachDay('2026-08-30', '2026-09-01')).toEqual(['2026-08-30', '2026-08-31', '2026-09-01']);
    expect(eachDay('2026-09-01', '2026-08-30')).toEqual([]);
  });

  it('isIsoDate rejects malformed and non-existent dates', () => {
    expect(isIsoDate('2026-09-02')).toBe(true);
    expect(isIsoDate('2026-13-02')).toBe(false);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('yesterday')).toBe(false);
  });
});
