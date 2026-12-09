import { expect, it } from 'vitest';
import { gateBySite, siteStates } from './site-state.ts';

it('turns a site-wide drop or a deindexed site into one site task that holds back page tasks', () => {
  const volume = (site: string, recent: number, earlier: number) => ({
    site,
    recent,
    earlier,
    recentDays: 7,
    earlierDays: 21,
  });
  const states = siteStates(
    [volume('a.example', 70, 2100), volume('b.example', 600, 2100), volume('c.example', 0, 210)],
    [
      { site: 'b.example', inspected: 40, indexed: 4 },
      { site: 'c.example', inspected: 3, indexed: 0 },
    ],
  );
  expect(states.map((s) => `${s.site} ${s.kind}`)).toEqual([
    'a.example site_drop',
    'b.example site_index',
  ]);

  const found = [
    { site: 'a.example', type: 'snippet' },
    { site: 'a.example', type: 'site_drop' },
    { site: 'c.example', type: 'snippet' },
  ];
  expect(gateBySite(found, states)).toEqual([found[1], found[2]]);
});
