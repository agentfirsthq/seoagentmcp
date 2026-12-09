import { expect, it } from 'vitest';
import { expectedCtr } from './ctr.ts';
import { expectedPageCtr, type QueryRow } from './query-class.ts';

const row = (query: string, impressions: number, clicks = 0, position = 2): QueryRow => ({
  query,
  impressions,
  clicks,
  position,
});

it('lowers the expected CTR for homonym and definition queries, keeps the curve for hidden ones', () => {
  const page = { impressions: 1000, position: 2 };
  const generic = expectedPageCtr(page, [row('trip log app', 1000, 100)], ['miletrack']);
  expect(generic).toBeCloseTo(expectedCtr(2));
  expect(expectedPageCtr(page, [], ['miletrack'])).toBeCloseTo(expectedCtr(2));

  const definition = expectedPageCtr(page, [row('what is a trip log', 1000)], ['miletrack']);
  expect(definition).toBeCloseTo(expectedCtr(2) / 2);

  const homonym = expectedPageCtr(
    page,
    [row('miletrack', 500, 1), row('trip log app', 500)],
    ['miletrack'],
  );
  expect(homonym).toBeCloseTo(expectedCtr(2) / 2);

  const brand = expectedPageCtr(page, [row('miletrack', 500, 200)], ['miletrack']);
  expect(brand).toBeGreaterThan(generic);
});

it('treats a brand word ranking on page one with no clicks as a homonym, not as brand demand', () => {
  const page = { impressions: 1200, position: 7 };
  const frostline = [row('frostline', 1000, 0, 6.9), row('frost line', 200, 0, 9.1)];
  expect(expectedPageCtr(page, frostline, ['frostline'])).toBeCloseTo(
    (200 * expectedCtr(9.1)) / 1200,
  );
});
