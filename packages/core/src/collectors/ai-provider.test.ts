import { describe, expect, it } from 'vitest';
import { fetchTask, postTask, providerAnswer, providerBody, runLive } from './ai-provider.ts';
import type { Market } from './treg.ts';

describe('providerBody', () => {
  it('splits the locale into language and DataForSEO location', () => {
    expect(providerBody('best crm', 'de-DE')).toEqual({
      keyword: 'best crm',
      language_code: 'de',
      location_code: 2276,
    });
  });

  it('is null for a country the table does not know', () => {
    expect(providerBody('best crm', 'en-XX')).toBeNull();
  });
});

describe('providerAnswer', () => {
  it('takes the text and the linked sources from a scraped answer', () => {
    const a = providerAnswer({
      model_name: 'gpt-5',
      items: [
        {
          markdown: 'Try Acme or Beta.',
          sources: [{ url: 'https://acme.example/pricing', title: 'Pricing' }, { url: null }],
        },
      ],
    });
    expect(a).toEqual({
      text: 'Try Acme or Beta.',
      citations: [{ url: 'https://acme.example/pricing', title: 'Pricing' }],
      model: 'gpt-5',
    });
  });

  it('is empty for no result', () => {
    expect(providerAnswer(null)).toEqual({ text: '', citations: [] });
  });
});

describe('queue and live calls', () => {
  const done = { items: [{ markdown: 'Answer', references: [{ url: 'https://rival.example/' }] }] };

  it('queues a task, then reads it once finished', async () => {
    const calls: string[] = [];
    const market: Market = async (path, body) => {
      calls.push(path);
      if (body) return { result: null, costUsd: 0.0012, id: 'T1' };
      return calls.length > 2
        ? { result: done, costUsd: 0 }
        : { result: null, costUsd: 0, pending: true };
    };
    expect(await postTask(market, {}, 0.01)).toEqual({ taskId: 'T1', costUsd: 0.0012 });
    expect(await fetchTask(market, 'T1')).toBeNull();
    expect((await fetchTask(market, 'T1'))?.citations).toEqual([{ url: 'https://rival.example/' }]);
  });

  it('answers a live call at once with its cost', async () => {
    const market: Market = async () => ({ result: done, costUsd: 0.004 });
    expect(await runLive(market, {}, 0.01)).toMatchObject({ text: 'Answer', costUsd: 0.004 });
  });
});
