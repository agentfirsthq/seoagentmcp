import { describe, expect, it } from 'vitest';
import { analyze, runRules } from '../engine.ts';
import type { Data, RivalData } from '../types.ts';
import { RULES } from './index.ts';

const side = (clicks: number, impressions = 2000, position = 3) => ({
  clicks,
  impressions,
  posw: position * impressions,
});
const target = { before: side(100), after: side(50) };
const data = (rivals?: RivalData): Data => ({
  signal: {
    site: 'trailgear.example',
    path: '/mileage-log',
    before: { from: '2026-10-01', to: '2026-10-14' },
    after: { from: '2026-10-15', to: '2026-10-28' },
  },
  target,
  pages: [],
  queries: [
    { query: 'mileage log app', before: side(40), after: side(10) },
    { query: 'trip tracker', before: side(30), after: side(25) },
  ],
  changes: [],
  updates: [],
  index: { before: null, after: null },
  yearAgo: null,
  ...(rivals ? { rivals } : {}),
});
const run = (d: Data) => runRules(analyze(d), RULES);
const rise = (over: Partial<RivalData['rises'][number]> = {}) => ({
  query: 'mileage log app',
  domain: 'logbook-rival.example',
  url: 'https://logbook-rival.example/mileage-log',
  before: 7,
  after: 2,
  changes: [],
  ...over,
});
const cause = (d: Data) => run(d).causes.find((c) => c.id === 'competitor_rise');

describe('competitor_rise', () => {
  it('stays silent without rival data, and does not count as ruled out', () => {
    expect(cause(data())).toBeUndefined();
    expect(run(data()).ruled_out).not.toContain('competitor_rise');
  });

  it('fires when a rival rose on a query that lost clicks, and weighs the clicks lost on it', () => {
    const c = cause(data({ rises: [rise()] }));
    expect(c?.title).toContain('logbook-rival.example gained on 1 of your queries');
    expect(c?.title).toContain('#7 → #2');
    expect(c?.confidence).toBe(0.55);
    expect(c?.impact_share).toBeCloseTo(30 / 50);
  });

  it('is stronger when the rival edited the page, weaker when only a page change matches by topic', () => {
    const edited = rise({ changes: [{ date: '2026-10-10', field: 'title' }] });
    expect(cause(data({ rises: [edited] }))?.confidence).toBeCloseTo(0.75);
    expect(cause(data({ rises: [edited] }))?.title).toContain(
      'its page changed (title) on 2026-10-10',
    );
    const topical = rise({
      before: null,
      after: null,
      changes: [{ date: '2026-10-10', field: 'new_page' }],
    });
    expect(cause(data({ rises: [topical] }))?.confidence).toBe(0.35);
  });

  it('counts one query once when a rival has two pages on it', () => {
    const twin = rise({ url: 'https://logbook-rival.example/trip-log', before: 9, after: 4 });
    const c = cause(data({ rises: [rise(), twin] }));
    expect(c?.title).toContain('gained on 1 of your queries');
    expect(c?.impact_share).toBeCloseTo(30 / 50);
  });

  it('ignores a rise on a query that did not lose clicks and names the rival with the larger loss', () => {
    const other = rise({ query: 'trip tracker', domain: 'tripnote-rival.example' });
    expect(cause(data({ rises: [other, rise()] }))?.title).toContain('logbook-rival.example');
    expect(cause(data({ rises: [rise({ query: 'unrelated query' })] }))).toBeUndefined();
  });
});
