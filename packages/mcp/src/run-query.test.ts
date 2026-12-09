import type { Site } from '@seoagentmcp/contracts';
import { describe, expect, it, vi } from 'vitest';
import { API_TYPES, createSeoHost, readStatus, runQuery, wrapCode } from './run-query.ts';

vi.mock('@seoagentmcp/core/queries', async (original) => ({
  ...(await original<object>()),
  listChanges: async () => Array.from({ length: 30_000 }, () => ({ id: 'c' })),
}));

const site = (over: Partial<Site> = {}) =>
  ({
    domain: 'a.example',
    data_from: '2026-01-01',
    data_to: '2026-12-05',
    sources: [{ kind: 'gsc', status: 'ok' }],
    ...over,
  }) as Site;

describe('readStatus', () => {
  const today = '2026-12-07';

  it('is ok when the data covers the period', () => {
    expect(readStatus(site(), { from: '2026-11-01', to: '2026-12-05' }, today)).toBe('ok');
  });

  it('is partial when the period ends after the data, stale when the data lags', () => {
    expect(readStatus(site(), { from: '2026-11-01', to: '2026-12-07' }, today)).toBe('partial');
    expect(
      readStatus(site({ data_to: '2026-11-20' }), { from: '2026-11-01', to: '2026-12-07' }, today),
    ).toBe('stale');
  });

  it('puts a backfilling source and an empty site above the data span', () => {
    const loading = site({ sources: [{ kind: 'gsc', status: 'backfilling' }] as Site['sources'] });
    expect(readStatus(loading, null, today)).toBe('backfilling');
    expect(readStatus(site({ data_to: null }), null, today)).toBe('no_data');
  });
});

describe('wrapCode', () => {
  it('starts the agent code on line 2, the line reported minus one', () => {
    const lines = wrapCode('first();\nsecond();', ['sites']).split('\n');
    expect(lines[1]).toBe('first();');
    expect(lines[2]).toBe('second();');
  });
});

it('documents every seo method in the types file', () => {
  const host = createSeoHost({} as never, { sites: [], allowed: new Set(), all: [] }, undefined);
  for (const method of host.methods) expect(API_TYPES).toMatch(new RegExp(`\\b${method}\\(`));
});

it('fails a forged or empty sandbox outcome instead of throwing', async () => {
  const scope = { sites: async () => [], allowed: new Set<string>(), all: [] };
  for (const outcome of [null, undefined, 'x', { ok: true }, { ok: true, json: { a: 1 } }]) {
    const ctx = { sandbox: async () => outcome } as never;
    const res = await runQuery({ code: 'return 1;' }, undefined, ctx, scope);
    expect(res.error?.code).toBe('query_error');
  }
});

it('hides the text of an unexpected host error from the agent code', async () => {
  const scope = { sites: [site()], allowed: new Set(['a.example']), all: ['a.example'] };
  const t = new Proxy(
    {},
    {
      get() {
        throw new Error('D1_ERROR: no such table secret');
      },
    },
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const host = createSeoHost({ t } as never, scope, undefined);
  const res = await host.call('siteDaily', { from: '2026-11-01', to: '2026-11-02' });
  expect(res).toEqual({ error: 'internal error: the read failed, try again later' });
});

it('stops serving calls once the run has ended', async () => {
  const host = createSeoHost({} as never, { sites: [], allowed: new Set(), all: [] }, undefined);
  host.close();
  expect(await host.call('sites', {})).toEqual({ error: 'The run has ended.' });
});

it('fails the call that pushes a run past its total row budget', async () => {
  const scope = { sites: [site()], allowed: new Set(['a.example']), all: ['a.example'] };
  const host = createSeoHost({} as never, scope, 'a.example');
  expect(await host.call('changes', {})).toHaveProperty('value');
  expect(await host.call('changes', {})).toEqual({
    error: expect.stringMatching(/^query_limit: more than 50000 rows/),
  });
  expect(host.state.over).toMatch(/50000 rows/);
});
