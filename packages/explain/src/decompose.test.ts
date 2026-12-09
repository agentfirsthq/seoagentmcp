import { describe, expect, it } from 'vitest';
import { decompose, positionMix } from './decompose.ts';
import { clickDemand } from './rules/demand-drop.ts';

const side = (clicks: number, impressions: number, position: number) => ({
  clicks,
  impressions,
  posw: position * impressions,
});

describe('decompose', () => {
  it('splits the clicks change into parts that add up to it', () => {
    const p = decompose({ before: side(120, 4000, 4.2), after: side(45, 2600, 7.9) });
    expect(p.impressions + p.position + p.ctr).toBeCloseTo(p.total, 10);
    expect(p.total).toBeCloseTo(Math.log(46 / 121), 10);
  });

  it('tells a query-mix shift from a ranking loss', () => {
    const queries = [
      { query: 'main', before: side(60, 515, 3.0), after: side(4, 34, 3.9) },
      { query: 'tail', before: side(1, 100, 40), after: side(1, 400, 33) },
      { query: 'gone', before: side(0, 20, 50), after: null },
    ];
    const target = { before: side(61, 635, 6.9), after: side(5, 434, 27.9) };
    const m = positionMix(target, queries);
    expect(m.fixed).toBeCloseTo((515 * 0.9 + 100 * -7) / 615, 6);
    expect(m.mix).toBeCloseTo(21 - (m.fixed ?? 0), 6);
    expect(m.noData).toEqual(['gone']);
  });

  it('weights query demand by the clicks each query brought, skipping no_data', () => {
    const queries = [
      { query: 'brand', before: side(30, 40, 1), after: side(10, 10, 1) },
      { query: 'junk', before: side(0, 10, 50), after: side(0, 200, 40) },
      { query: 'lost', before: side(10, 30, 5), after: null },
    ];
    expect(clickDemand(queries)).toBeCloseTo(-0.75, 6);
  });
});
