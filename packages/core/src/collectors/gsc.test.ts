import { describe, expect, it } from 'vitest';
import { groupGscSites, gscAiDays, gscDayRows, gscFetch, type SourceError } from './gsc.ts';
import { backfillPlan, dailyDays } from './gsc-plan.ts';

describe('gscDayRows', () => {
  it('drops the zero rows GSC returns for a day without impressions', () => {
    const zero = { clicks: 0, impressions: 0, position: 0 };
    const got = gscDayRows(
      [{ keys: ['2026-11-01'], ...zero }],
      [{ keys: ['https://a.com/x'], ...zero }],
      [{ keys: ['https://a.com/x', 'foo'], ...zero }],
    );
    expect(got).toEqual({ site: null, pages: [], queries: [] });
  });

  it('merges URLs that normalize to one path with an impression-weighted position', () => {
    const got = gscDayRows(
      [{ keys: ['2026-11-01'], clicks: 9, impressions: 300, position: 4 }],
      [
        { keys: ['https://a.com/x/'], clicks: 3, impressions: 100, position: 2 },
        { keys: ['http://a.com/X'], clicks: 1, impressions: 300, position: 6 },
      ],
      [
        { keys: ['https://a.com/x', 'foo'], clicks: 2, impressions: 50, position: 3 },
        { keys: ['https://a.com/x/', 'foo'], clicks: 1, impressions: 50, position: 5 },
        { keys: ['https://a.com/', ''], clicks: 1, impressions: 1, position: 1 },
      ],
    );
    expect(got.site).toEqual({ clicks: 9, impressions: 300, position: 4 });
    expect(got.pages).toEqual([{ path: '/x', clicks: 4, impressions: 400, position: 5 }]);
    expect(got.queries).toEqual([
      { path: '/x', query: 'foo', clicks: 3, impressions: 100, position: 4 },
    ]);
  });
});

describe('gscAiDays', () => {
  it('groups date × page rows by day, merges URL variants and drops pages without impressions', () => {
    const got = gscAiDays([
      { keys: ['2026-06-01', 'https://a.example/x'], clicks: 2, impressions: 10 },
      { keys: ['2026-06-01', 'https://a.example/x?ref=1'], clicks: 1, impressions: 5 },
      { keys: ['2026-06-01', 'https://a.example/y'], clicks: 0, impressions: 0 },
      { keys: ['2026-06-02', 'https://a.example/'], clicks: 0, impressions: 3 },
    ]);
    expect(got).toEqual([
      {
        date: '2026-06-01',
        pages: [
          { appearance: 'generative_ai', path: '/x', clicks: 3, impressions: 15, position: null },
        ],
      },
      {
        date: '2026-06-02',
        pages: [
          { appearance: 'generative_ai', path: '/', clicks: 0, impressions: 3, position: null },
        ],
      },
    ]);
  });
});

describe('backfillPlan', () => {
  it('starts with 28 days ending two days ago, then whole months, and skips done days', () => {
    const plan = backfillPlan('2026-11-22', new Set(['2026-11-20', '2026-10-01']));
    const [recent, next] = plan.steps;
    expect(recent?.name).toBe('recent-28d');
    expect(recent?.days[0]).toBe('2026-11-19');
    expect(recent?.days.at(-1)).toBe('2026-10-24');
    expect(next).toEqual(expect.objectContaining({ name: 'month-2026-10' }));
    expect(next?.days).not.toContain('2026-10-01');
    expect(plan.steps.at(-1)?.name).toBe('month-2025-07');
    expect(plan.steps.flatMap((s) => s.days).length).toBe(plan.total - 2);
  });

  it('stops at the recent 28 days for a source with no history', () => {
    const plan = backfillPlan('2026-11-22', new Set(), 1, 0);
    expect(plan.steps.map((s) => s.name)).toEqual(['recent-28d']);
    expect(plan.total).toBe(28);
  });
});

describe('dailyDays', () => {
  it('re-reads the newest three days and catches up a gap of at most 14', () => {
    expect(dailyDays('2026-11-22', '2026-11-20')).toEqual([
      '2026-11-18',
      '2026-11-19',
      '2026-11-20',
    ]);
    expect(dailyDays('2026-11-22', '2026-11-10')).toHaveLength(10);
    expect(dailyDays('2026-11-22', '2025-01-01')).toHaveLength(14);
    expect(dailyDays('2026-11-22', null)).toHaveLength(3);
  });
});

describe('groupGscSites', () => {
  it('folds URL-prefix properties into their domain property or their host', () => {
    const got = groupGscSites([
      { siteUrl: 'sc-domain:a.com', permissionLevel: 'siteOwner' },
      { siteUrl: 'https://blog.a.com/', permissionLevel: 'siteFullUser' },
      { siteUrl: 'http://www.b.com/', permissionLevel: 'siteOwner' },
      { siteUrl: 'https://b.com/', permissionLevel: 'siteOwner' },
      { siteUrl: 'https://c.com/', permissionLevel: 'siteUnverifiedUser' },
    ]);
    expect(got).toEqual([
      { domain: 'a.com', property: 'sc-domain:a.com', merged: ['https://blog.a.com/'] },
      { domain: 'b.com', property: 'https://b.com/', merged: ['http://www.b.com/'] },
    ]);
  });
});

describe('gscFetch', () => {
  const failWith = (status: number, body: string) =>
    gscFetch<never>((async () => new Response(body, { status })) as typeof fetch, 't', 'u').catch(
      (e: SourceError) => e,
    );

  it('retries a 403 quota overrun but not a 403 without access', async () => {
    const quota = '{"error":{"code":403,"message":"Search Analytics QPS quota exceeded."}}';
    expect((await failWith(403, quota)).retryable).toBe(true);
    expect(
      (await failWith(403, '{"error":{"message":"User does not have sufficient permission"}}'))
        .retryable,
    ).toBe(false);
  });
});
