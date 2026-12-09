import { schema } from '@seoagentmcp/db';
import { localDb } from '@seoagentmcp/db/local';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_PROVIDER } from '../collectors/ai-provider.ts';
import { type Market, MarketError } from '../collectors/treg.ts';
import { saveAiPrompts } from './ai-answers.ts';
import { runAiProvider } from './ai-provider.ts';
import { tenant } from './index.ts';
import { hasTable, purgeSites } from './test-d1.ts';

const { db, dispose } = await localDb();
const up = await hasTable(db, 'ai_provider_tasks');

afterAll(() => dispose());

const DOMAIN = 'zzprov.example';
const KEYWORD = 'zz provider test: best mileage tracker';

describe.skipIf(!up)('AI provider run against the local D1', () => {
  const t = tenant(db);

  beforeAll(async () => {
    await purgeSites(db, DOMAIN);
    await db.insert(schema.sites).values({ domain: DOMAIN, displayName: 'ZZProv' });
    await saveAiPrompts(t, DOMAIN, [
      { text: KEYWORD, intent: 'choose', locales: ['en-US'], query: null, demand: null },
    ]);
  });

  afterAll(() => purgeSites(db, DOMAIN));

  it('logs the spend of a site even when a later call throws something unexpected', async () => {
    const market: Market = async (path, body) => {
      if ((body as { keyword?: string } | null)?.keyword !== KEYWORD)
        throw new MarketError('source_broken', 'not this test', 0);
      if (path === AI_PROVIDER.chatgpt.post)
        return { result: null, costUsd: AI_PROVIDER.chatgpt.usd, id: 'task-1' };
      throw new Error('boom');
    };

    await expect(runAiProvider(t, market, new Date('2026-12-08T10:00:00.000Z'))).rejects.toThrow(
      'boom',
    );
    const logged = await db.get<{ n: number; usd: number; summary: string }>(
      sql`select count(*) n, sum(cost_usd) usd, max(summary) summary from tool_calls
        where site = ${DOMAIN} and tool = 'ai_provider_run'`,
    );
    expect(logged?.n).toBe(1);
    expect(logged?.usd).toBeCloseTo(AI_PROVIDER.chatgpt.usd, 6);
    expect(logged?.summary).toBe('AI answers by provider: 1 requests');
  });
});
