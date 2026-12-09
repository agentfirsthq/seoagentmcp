import { schema } from '@seoagentmcp/db';
import { localDb } from '@seoagentmcp/db/local';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AnswerRow,
  aiRunsDue,
  getAiVisibility,
  reanalyzeAiAnswers,
  recordAiAnswers,
  saveAiPrompts,
  visibilityTrend,
} from './ai-answers.ts';
import { tenant } from './index.ts';
import { setSiteContext } from './site-context.ts';
import { hasTable, purgeSites } from './test-d1.ts';

const { db, dispose } = await localDb();
const up = await hasTable(db, 'ai_prompts');

afterAll(() => dispose());

const DOMAIN = 'zzseo.example';
const NOW = new Date('2026-12-08T10:00:00.000Z');
const agent = { collector: 'agent', surface: 'ui', costUsd: 0 } as const;
const provider = { collector: 'provider', surface: 'api', costUsd: 0.01 } as const;

const answer = (promptId: string, answeredAt: string, over: object = {}) => ({
  prompt_id: promptId,
  engine: 'chatgpt' as const,
  answered_at: answeredAt,
  status: 'ok' as const,
  text: 'ZZSeo is an SEO reporting tool for freelancers.',
  citations: [],
  ...over,
});

describe.skipIf(!up)('AI answers against the local D1', () => {
  const t = tenant(db);

  beforeAll(async () => {
    await purgeSites(db, DOMAIN);
    await db.insert(schema.sites).values({ domain: DOMAIN, displayName: 'ZZSeo' });
  });

  afterAll(() => purgeSites(db, DOMAIN));

  const prompt = async (text: string, intent: 'choose' | 'brand' = 'choose') => {
    const r = await saveAiPrompts(t, DOMAIN, [{ text, intent, query: null, demand: null }]);
    const id = r?.saved[0]?.id;
    if (!id) throw new Error(`prompt not saved: ${text}`);
    return id;
  };

  it('rejects an answered_at in the future or older than two years', async () => {
    const id = await prompt('zz test: best mileage app with a future date');
    const r = await recordAiAnswers(
      t,
      DOMAIN,
      [
        answer(id, '2026-12-10T00:00:00.000Z'),
        answer(id, '2024-01-01T00:00:00.000Z'),
        answer(id, 'not a date'),
        answer(id, '2026-12-09T09:00:00.000Z'),
      ],
      agent,
      NOW,
    );
    expect(r?.saved).toBe(1);
    expect(r?.rejected.map((x) => x.index)).toEqual([0, 1, 2]);
  });

  it('stores the source of a saved prompt', async () => {
    const r = await saveAiPrompts(t, DOMAIN, [
      { text: 'zz test: what do founders ask in forums', intent: 'how', source: 'community' },
    ]);
    const row = await db.get<{ source: string }>(
      sql`select source from ai_prompts where id = ${r?.saved[0]?.id ?? ''}`,
    );
    expect(row?.source).toBe('community');
  });

  it('rejects an unknown prompt and replaces a provider repeat in the same hour', async () => {
    const id = await prompt('zz test: which mileage tracker replaces a spreadsheet');
    const first = await recordAiAnswers(
      t,
      DOMAIN,
      [answer(id, '2026-12-07T08:05:00.000Z'), answer('nope', '2026-12-07T08:05:00.000Z')],
      provider,
      NOW,
    );
    expect(first?.saved).toBe(1);
    expect(first?.rejected).toEqual([{ index: 1, reason: 'unknown prompt_id' }]);
    await recordAiAnswers(
      t,
      DOMAIN,
      [answer(id, '2026-12-07T08:40:00.000Z', { text: 'Nothing relevant here.' })],
      provider,
      NOW,
    );
    const rows = await db.get<{ n: number; mentioned: number }>(
      sql`select count(*) n, max(mentioned) mentioned from ai_answers where prompt_id = ${id}`,
    );
    expect(rows).toEqual({ n: 1, mentioned: 0 });
  });

  it('keeps back-to-back agent passes and reports hits out of passes', async () => {
    const id = await prompt('zz test: app that logs trips for tax');
    const miss = { text: 'Nothing relevant here.' };
    await recordAiAnswers(
      t,
      DOMAIN,
      [
        answer(id, '2026-12-08T09:01:00.000Z'),
        answer(id, '2026-12-08T09:02:00.000Z', miss),
        answer(id, '2026-12-08T09:03:00.000Z', miss),
      ],
      agent,
      NOW,
    );
    const v = await getAiVisibility(t, DOMAIN, '2026-12-08');
    expect(v?.prompts.find((p) => p.id === id)).toMatchObject({
      result: { chatgpt: 'mentioned' },
      rate: { chatgpt: { hits: 1, passes: 3 } },
    });
  });

  it('splits a rival brand site from a third-party source that names rivals but not you', async () => {
    const id = await prompt('zz test: mileage tracker for couriers');
    await recordAiAnswers(
      t,
      DOMAIN,
      [
        answer(id, '2026-12-08T09:10:00.000Z', {
          text: 'Try Rivalo Mileage.',
          brands: [{ name: 'Rivalo Mileage', position: 1, recommended: true }],
          citations: [
            { url: 'https://rivalo.example/pricing' },
            { url: 'https://milesreview.example/x' },
          ],
        }),
      ],
      agent,
      NOW,
    );
    const v = await getAiVisibility(t, DOMAIN, '2026-12-08');
    const by = new Map(v?.sources.map((s) => [s.domain, s]));
    expect(by.get('rivalo.example')?.type).toBe('competitor');
    expect(by.get('milesreview.example')).toMatchObject({ type: 'other', competitors: 1, site: 0 });
  });

  it('owes a repeat two days after the last run, and a provider one day later than the agent', async () => {
    const id = await prompt('zz test: how often is a run due');
    await recordAiAnswers(t, DOMAIN, [answer(id, '2026-12-01T10:00:00.000Z')], agent, NOW);
    const due = async (now: string, collector: 'agent' | 'provider') =>
      (await aiRunsDue(t, DOMAIN, { engines: ['chatgpt'], collector, now }))?.find(
        (d) => d.prompt_id === id,
      )?.reason ?? null;

    expect(await due('2026-12-02T10:00:00.000Z', 'agent')).toBeNull();
    expect(await due('2026-12-03T10:00:00.000Z', 'agent')).toBe('repeat');
    expect(await due('2026-12-03T10:00:00.000Z', 'provider')).toBeNull();
    expect(await due('2026-12-04T10:00:00.000Z', 'provider')).toBe('repeat');
  });

  it('keeps every engine of a prompt on one day and counts only ok answers', async () => {
    const generic = await prompt('zz test: top mileage apps for contractors');
    const brand = await prompt('zz test: is zzseo worth it', 'brand');
    await recordAiAnswers(
      t,
      DOMAIN,
      [
        answer(generic, '2026-12-07T09:00:00.000Z', { engine: 'perplexity' }),
        answer(generic, '2026-12-07T09:00:00.000Z', {
          engine: 'gemini',
          status: 'timeout',
          text: '',
        }),
        answer(brand, '2026-12-07T09:00:00.000Z', { engine: 'perplexity' }),
      ],
      provider,
      NOW,
    );
    const v = await getAiVisibility(t, DOMAIN, '2026-12-08');
    expect(v?.prompts.find((p) => p.id === generic)?.result).toEqual({
      perplexity: 'mentioned',
      gemini: 'timeout',
    });
    expect(v?.prompts.find((p) => p.id === brand)?.brand).toBe(true);
    expect(v?.engines.find((e) => e.engine === 'gemini')?.latest.prompts).toBe(0);
    expect(v?.headline.brand).toMatchObject({ runs: 1, ok: 1 });
  });
});

describe('visibilityTrend', () => {
  const row = (at: string, over: Partial<AnswerRow>) =>
    ({
      promptId: 'p',
      engine: 'chatgpt',
      locale: 'en-US',
      collector: 'agent',
      status: 'ok',
      at,
      mentioned: false,
      cited: false,
      recommended: false,
      brand: false,
      ...over,
    }) as AnswerRow;

  it('counts non-brand ok answers per engine and run day', () => {
    expect(
      visibilityTrend([
        row('2026-11-01T09:00:00Z', { promptId: 'a', mentioned: true }),
        row('2026-11-01T09:00:00Z', { promptId: 'b', cited: true }),
        row('2026-11-01T09:00:00Z', { promptId: 'c' }),
        row('2026-11-01T09:00:00Z', { promptId: 'd', status: 'timeout' }),
        row('2026-11-01T09:00:00Z', { promptId: 'e', brand: true, mentioned: true }),
        row('2026-11-01T09:00:00Z', { engine: 'perplexity', mentioned: true }),
      ]),
    ).toEqual([
      { engine: 'chatgpt', date: '2026-11-01', prompts: 3, visible: 2, cited: 1 },
      { engine: 'perplexity', date: '2026-11-01', prompts: 1, visible: 1, cited: 0 },
    ]);
  });
});

describe.skipIf(!up)('AI answers history against the local D1', () => {
  const t = tenant(db);
  const OLD = 'zzold.example';

  beforeAll(async () => {
    await purgeSites(db, OLD);
    await db.insert(schema.sites).values({ domain: OLD, displayName: OLD });
  });

  afterAll(() => purgeSites(db, OLD));

  it('keeps the last answer of any age and flags it stale', async () => {
    const r = await saveAiPrompts(t, OLD, [
      { text: 'zz test: best studio for ai video', intent: 'choose', query: null, demand: null },
      { text: 'zz test: is jutsu studio any good', intent: 'how', query: null, demand: null },
    ]);
    const [generic, named] = (r?.saved ?? []).map((x) => x.id);
    if (!generic || !named) throw new Error('prompts not saved');
    const text = 'Jutsu Studio is the pick for agencies.';
    await recordAiAnswers(
      t,
      OLD,
      [
        answer(generic, '2026-10-01T09:00:00.000Z', { text: 'Try any studio.' }),
        answer(generic, '2026-10-23T09:00:00.000Z', { text }),
        answer(named, '2026-10-23T09:00:00.000Z', { text }),
      ],
      agent,
      NOW,
    );
    const v = await getAiVisibility(t, OLD, '2026-12-08');
    expect(v).toMatchObject({ checked_at: '2026-10-23', stale: true });
    expect(v?.prompts.find((p) => p.id === generic)).toMatchObject({
      checked: '2026-10-23',
      result: { chatgpt: 'absent' },
    });
    expect(v?.trend.map((p) => p.date)).toEqual(['2026-10-01', '2026-10-23']);

    await setSiteContext(t, OLD, 'brand_names', 'Jutsu Studio', 'test');
    expect(await reanalyzeAiAnswers(t, OLD)).toEqual({ answers: 2, prompts: 1 });
    const after = await getAiVisibility(t, OLD, '2026-12-08');
    expect(after?.prompts.find((p) => p.id === generic)?.result).toEqual({ chatgpt: 'mentioned' });
    expect(after?.prompts.find((p) => p.id === named)?.brand).toBe(true);
  });
});
