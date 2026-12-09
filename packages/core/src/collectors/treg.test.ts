import { describe, expect, it } from 'vitest';
import { estimateCost, keywordRows, MarketError, serpOf, spendCheck, tregClient } from './treg.ts';

describe('estimateCost', () => {
  it('rounds up to a tenth of a cent', () => {
    expect(estimateCost('keyword_metrics', { keywords: ['a', 'b', 'c'] })).toBe(0.026);
    expect(estimateCost('serp_snapshot', { depth: 10 })).toBe(0.004);
    expect(estimateCost('serp_snapshot', { depth: 25 })).toBe(0.012);
  });
});

describe('spendCheck', () => {
  const base = { estimate: 0.03, maxCost: 0.05, perCall: 0.25, perDay: 2, spentToday: 0 };

  it('lets a call within max_cost and both limits run', () => {
    expect(spendCheck(base)).toBeNull();
  });

  it('asks for max_cost when it is missing or below the price', () => {
    expect(spendCheck({ ...base, maxCost: undefined })?.code).toBe('cost_estimate');
    expect(spendCheck({ ...base, maxCost: 0.02 })?.code).toBe('cost_estimate');
  });

  it('holds a call over the per-call or the daily limit', () => {
    expect(spendCheck({ ...base, estimate: 0.3, maxCost: 1 })?.code).toBe('held_for_approval');
    expect(spendCheck({ ...base, spentToday: 1.98 })?.code).toBe('held_for_approval');
  });
});

describe('serpOf', () => {
  const result = {
    items: [
      { type: 'featured_snippet', rank_group: 1 },
      {
        type: 'organic',
        rank_group: 1,
        url: 'https://rival.com/a',
        domain: 'rival.com',
        title: 'A',
      },
      { type: 'people_also_ask', rank_group: 2 },
      {
        type: 'organic',
        rank_group: 2,
        url: 'https://blog.example.com/x',
        domain: 'blog.example.com',
        title: 'X',
      },
      {
        type: 'organic',
        rank_group: 3,
        url: 'https://notexample.com/',
        domain: 'notexample.com',
        title: 'N',
      },
    ],
  };

  it('finds the site on a subdomain and lists features once', () => {
    const s = serpOf(result, 'example.com');
    expect(s.position).toBe(2);
    expect(s.url).toBe('https://blog.example.com/x');
    expect(s.features).toEqual(['featured_snippet', 'people_also_ask']);
    expect(s.results).toHaveLength(3);
  });

  it('does not take a domain that only ends with the same letters', () => {
    expect(serpOf(result, 'otexample.com').position).toBeNull();
  });

  it('reads the AI Overview sources and whether the site is among them', () => {
    const withOverview = {
      items: [
        {
          type: 'ai_overview',
          references: [
            { url: 'https://rival.com/a', domain: 'rival.com' },
            { url: 'https://www.example.com/guide', domain: 'www.example.com', title: 'Guide' },
          ],
        },
      ],
    };
    const s = serpOf(withOverview, 'example.com');
    expect(s.ai_overview).toMatchObject({ cited: true, url: 'https://www.example.com/guide' });
    expect(s.ai_overview?.sources).toHaveLength(2);
    expect(serpOf(result, 'example.com').ai_overview).toBeNull();
  });
});

it('orders the keyword trend oldest first', () => {
  const [row] = keywordRows({
    items: [
      {
        keyword: 'k',
        keyword_info: {
          search_volume: 30,
          monthly_searches: [{ search_volume: 30 }, { search_volume: 20 }],
        },
      },
    ],
  });
  expect(row?.trend).toEqual([20, 30]);
});

describe('tregClient', () => {
  const reply =
    (status: number, body: object, cost = '0') =>
    async () =>
      new Response(JSON.stringify(body), { status, headers: { 'x-treg-cost-micro': cost } });

  it('returns the first result and the charged cost', async () => {
    const call = tregClient(
      't',
      reply(200, { tasks: [{ status_code: 20000, result: [{ items: [] }] }] }, '24120'),
    );
    expect(await call('/p', {}, 0.03)).toEqual({ result: { items: [] }, costUsd: 0.02412 });
  });

  it('maps an empty balance and a refused ceiling to their codes', async () => {
    const empty = tregClient('t', reply(402, { error: 'insufficient_balance' }));
    const ceiling = tregClient('t', reply(402, { error: 'route_max_cost' }));
    await expect(empty('/p', {}, 1)).rejects.toMatchObject({ code: 'insufficient_balance' });
    await expect(ceiling('/p', {}, 1)).rejects.toBeInstanceOf(MarketError);
    await expect(ceiling('/p', {}, 1)).rejects.toMatchObject({ code: 'cost_estimate' });
  });

  it('reports a created or queued task as pending with its id', async () => {
    const queued = tregClient('t', reply(200, { tasks: [{ id: 'T1', status_code: 40602 }] }));
    expect(await queued('/p', null, 0)).toEqual({
      result: null,
      costUsd: 0,
      pending: true,
      id: 'T1',
    });
    const created = tregClient(
      't',
      reply(200, { tasks: [{ id: 'T2', status_code: 20100 }] }, '1200'),
    );
    expect(await created('/p', {}, 0.01)).toMatchObject({ id: 'T2', costUsd: 0.0012 });
  });
});
