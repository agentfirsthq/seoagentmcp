import { describe, expect, it } from 'vitest';
import { cruxClient, parseCruxRecord, vitalRating } from './crux.ts';
import { SourceError } from './gsc.ts';

const metric = (p75: number | string, good: number, ni: number, poor: number) => ({
  histogram: [{ density: good }, { density: ni }, { density: poor }],
  percentiles: { p75 },
});
const RECORD = {
  record: {
    metrics: {
      largest_contentful_paint: metric(2300, 0.78, 0.15, 0.07),
      interaction_to_next_paint: metric(180, 0.85, 0.1, 0.05),
      cumulative_layout_shift: metric('0.04', 0.9, 0.06, 0.04),
    },
    collectionPeriod: { lastDate: { year: 2026, month: 11, day: 7 } },
  },
};

/** Answers per request body; anything not listed is a 404 like a URL without enough visits. */
function fakeCrux(answers: Record<string, unknown>, fail?: { status: number; body: unknown }) {
  const sent: { url?: string; origin?: string; formFactor: string }[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push(body);
    if (fail) return new Response(JSON.stringify(fail.body), { status: fail.status });
    const hit = answers[`${body.url ?? body.origin} ${body.formFactor}`];
    return hit ? Response.json(hit) : new Response('{"error":{"code":404}}', { status: 404 });
  }) as typeof fetch;
  return { client: cruxClient('fake-key', fetcher), sent };
}

describe('crux record', () => {
  it('reads p75 and the three shares of each vital, CLS p75 arriving as a string', () => {
    expect(parseCruxRecord(RECORD)).toEqual({
      periodTo: '2026-11-07',
      lcp: { p75: 2300, good: 0.78, needsImprovement: 0.15, poor: 0.07 },
      inp: { p75: 180, good: 0.85, needsImprovement: 0.1, poor: 0.05 },
      cls: { p75: 0.04, good: 0.9, needsImprovement: 0.06, poor: 0.04 },
    });
  });

  it('keeps the vitals CrUX reports and drops a record with none', () => {
    const lcpOnly = {
      record: { metrics: { largest_contentful_paint: metric(3000, 0.5, 0.3, 0.2) } },
    };
    expect(parseCruxRecord(lcpOnly)).toMatchObject({ lcp: { p75: 3000 }, inp: null, cls: null });
    expect(parseCruxRecord({ record: { metrics: {} } })).toBeNull();
  });

  it('rates a p75 against the web.dev boundaries, the boundary itself being good', () => {
    expect(vitalRating('lcp', 2500)).toBe('good');
    expect(vitalRating('lcp', 4000)).toBe('needs_improvement');
    expect(vitalRating('inp', 501)).toBe('poor');
    expect(vitalRating('cls', 0.1)).toBe('good');
    expect(vitalRating('cls', 0.26)).toBe('poor');
  });
});

describe('crux client', () => {
  it('asks for the form factor in capitals and retries a URL with a trailing slash', async () => {
    const { client, sent } = fakeCrux({ 'https://x.test/pricing/ PHONE': RECORD });
    expect(await client.page('https://x.test', '/pricing', 'phone')).toMatchObject({
      lcp: { p75: 2300 },
    });
    expect(sent.map((s) => s.url)).toEqual(['https://x.test/pricing', 'https://x.test/pricing/']);
    expect(sent[0]?.formFactor).toBe('PHONE');
  });

  it('answers null for a page without data and does not retry the root', async () => {
    const { client, sent } = fakeCrux({});
    expect(await client.page('https://x.test', '/', 'desktop')).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it('fails a rejected key as fatal and a quota hit as retryable', async () => {
    const bad = fakeCrux(
      {},
      {
        status: 400,
        body: { error: { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } },
      },
    );
    expect(await bad.client.check().catch((e: unknown) => e)).toMatchObject({
      status: 401,
      retryable: false,
    });
    const other = fakeCrux({}, { status: 400, body: { error: { status: 'INVALID_ARGUMENT' } } });
    expect(await other.client.check().catch((e: unknown) => e)).toMatchObject({ status: 400 });
    const quota = fakeCrux({}, { status: 429, body: {} });
    const err = await quota.client.check().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SourceError);
    expect(err).toMatchObject({ status: 429, retryable: true });
  });
});
