import { schema } from '@seoagentmcp/db';
import { localDb } from '@seoagentmcp/db/local';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aiRunsDue, getAiVisibility, recordAiAnswers, saveAiPrompts } from './ai-answers.ts';
import { tenant } from './index.ts';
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

  it('rejects an unknown prompt and replaces a repeat in the same hour', async () => {
    const id = await prompt('zz test: which mileage tracker replaces a spreadsheet');
    const first = await recordAiAnswers(
      t,
      DOMAIN,
      [answer(id, '2026-12-07T08:05:00.000Z'), answer('nope', '2026-12-07T08:05:00.000Z')],
      agent,
      NOW,
    );
    expect(first?.saved).toBe(1);
    expect(first?.rejected).toEqual([{ index: 1, reason: 'unknown prompt_id' }]);
    await recordAiAnswers(
      t,
      DOMAIN,
      [answer(id, '2026-12-07T08:40:00.000Z', { text: 'Nothing relevant here.' })],
      agent,
      NOW,
    );
    const rows = await db.get<{ n: number; mentioned: number }>(
      sql`select count(*) n, max(mentioned) mentioned from ai_answers where prompt_id = ${id}`,
    );
    expect(rows).toEqual({ n: 1, mentioned: 0 });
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
