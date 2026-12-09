import { describe, expect, it } from 'vitest';
import { indexNowUrls, planIndexNow } from './indexnow.ts';

const url = (i: number) => `https://a.example/p${i}`;
const known = (n: number, lastmod = '2026-12-01') =>
  new Map(Array.from({ length: n }, (_, i) => [url(i), lastmod] as const));
const pages = (n: number, lastmod = '2026-12-01') =>
  Array.from({ length: n }, (_, i) => ({ loc: url(i), lastmod }));

describe('planIndexNow', () => {
  it('pushes added, lastmod-moved and removed URLs', () => {
    const now = [...pages(24), { loc: url(99), lastmod: null }];
    now[3] = { loc: url(3), lastmod: '2026-12-08' };
    const plan = planIndexNow(known(25), now);
    expect(plan).toEqual({ added: [url(99)], changed: [url(3)], removed: [url(24)], held: null });
    expect(indexNowUrls(plan)).toEqual([url(99), url(3), url(24)]);
  });

  it('holds everything when 30% of known URLs vanish', () => {
    expect(planIndexNow(known(30), pages(21)).held).toBe('url_loss');
    expect(indexNowUrls(planIndexNow(known(30), pages(21)))).toEqual([]);
  });

  it('drops lastmod moves when the build stamped every page', () => {
    const plan = planIndexNow(known(30), [
      ...pages(30, '2026-12-08'),
      { loc: url(50), lastmod: null },
    ]);
    expect(plan.held).toBe('build_lastmod');
    expect(indexNowUrls(plan)).toEqual([url(50)]);
  });
});
