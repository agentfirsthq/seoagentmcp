import { describe, expect, it } from 'vitest';
import { brandProfile } from './ai-answers.ts';
import {
  citedSources,
  claimCounts,
  groupGain,
  judgeRuns,
  type MissEvidence,
  missCause,
  newCompetitors,
  openPromptIds,
  shareOfVoice,
  sourceHost,
} from './ai-insights.ts';

const profile = brandProfile('zzseo.example', 'ZZSeo', 'rival.example, other.example');
const run = (promptId: string, over: object = {}) => ({
  promptId,
  status: 'ok',
  mentioned: false,
  cited: false,
  competitors: [] as string[],
  citations: [] as { url: string; title?: string }[],
  ...over,
});

describe('cited sources', () => {
  it('folds www and subdomains of known sources into one domain', () => {
    expect(sourceHost('https://old.reddit.com/r/x/1')).toBe('reddit.com');
    expect(sourceHost('https://www.g2.com/products/a')).toBe('g2.com');
    expect(sourceHost('https://blog.rival.example/a')).toBe('blog.rival.example');
  });

  it('puts a listing with rivals and no site first, keeps forum threads, skips failed runs', () => {
    const list = citedSources(
      [
        run('p1', { competitors: ['Rival'], citations: [{ url: 'https://www.g2.com/best-x' }] }),
        run('p2', { competitors: ['Rival'], citations: [{ url: 'https://old.reddit.com/r/a/1' }] }),
        run('p3', { competitors: ['Rival'], citations: [{ url: 'https://reddit.com/r/a/1' }] }),
        run('p3', { status: 'failed', citations: [{ url: 'https://capterra.com/x' }] }),
        run('p4', { cited: true, citations: [{ url: 'https://zzseo.example/a' }] }),
      ],
      'zzseo.example',
      ['rival.example'],
    );
    expect(list.map((d) => [d.domain, d.type, d.prompts, d.competitors, d.site])).toEqual([
      ['g2.com', 'listing', 1, 1, 0],
      ['reddit.com', 'forum', 2, 2, 0],
    ]);
    expect(list[1]?.threads?.[0]).toMatchObject({
      url: 'https://old.reddit.com/r/a/1',
      prompts: 1,
    });
  });
});

describe('prompt group gain', () => {
  it('scales the missed share of answers by demand, with a floor of one click a week', () => {
    const g = { runs: 10, misses: 5, demand: 800, open: false, earn: false };
    expect(groupGain(g)).toBe(5);
    expect(groupGain({ ...g, open: true, earn: true })).toBeCloseTo(9);
    expect(groupGain({ ...g, demand: 0 })).toBe(1);
  });
});

describe('miss cause', () => {
  const PAGE = { indexed: true, blocked: false, jsOnly: false, position: 3 };
  const base: MissEvidence = {
    ok: 4,
    visible: 0,
    recommended: 0,
    citedNotRecommended: 0,
    thirdPartyOnly: false,
    page: PAGE,
  };
  it.each([
    ['cited_not_recommended', { citedNotRecommended: 2 }],
    ['not_indexed', { page: { ...PAGE, indexed: false } }],
    ['not_indexed', { page: { ...PAGE, blocked: true } }],
    ['js_only', { page: { ...PAGE, jsOnly: true } }],
    ['weak_page', { page: { ...PAGE, position: 14 } }],
    ['no_page', { page: null }],
    ['third_party', { page: null, thirdPartyOnly: true }],
    [null, { visible: 4 }],
    [null, { ok: 0 }],
  ] as const)('%s', (cause, over) => {
    expect(missCause({ ...base, ...over })).toBe(cause);
  });
});

describe('share of voice, open prompts, new competitors', () => {
  const brand = (name: string, recommended = false) => ({ name, position: 0, recommended });
  const answer = (promptId: string, names: string[], over: object = {}) => ({
    promptId,
    status: 'ok',
    collector: 'agent',
    brands: names.map((n) => brand(n)),
    ...over,
  });

  it('counts every named brand and always lists the site, ignoring failed runs', () => {
    const sov = shareOfVoice(
      [
        answer('p1', ['ZZSeo', 'Rival']),
        answer('p2', ['Rival', 'Newcomer']),
        answer('p3', ['Rival'], { status: 'timeout' }),
      ],
      profile,
    );
    expect(sov.map((r) => [r.name, r.own, r.share])).toEqual([
      ['Rival', false, 1],
      ['Newcomer', false, 0.5],
      ['zzseo.example', true, 0.5],
    ]);
  });

  it('keeps the own site in the list when ten rivals out-rank it', () => {
    const runs = Array.from({ length: 11 }, (_, i) => answer(`p${i}`, [`Rival${i}`, 'Rival']));
    const sov = shareOfVoice(runs, profile);
    expect(sov).toHaveLength(10);
    expect(sov.at(-1)).toMatchObject({ name: 'zzseo.example', own: true });
  });

  it('reports a brand named for three prompts that is not in the competitors context', () => {
    const runs = ['p1', 'p2', 'p3'].map((p) => answer(p, ['Newcomer', 'Rival']));
    expect(newCompetitors(runs, profile)).toEqual([{ name: 'Newcomer', prompts: 3, answers: 3 }]);
    expect(newCompetitors(runs.slice(0, 2), profile)).toEqual([]);
  });

  it('a prompt is open when agent runs labelled brands and none was recommended', () => {
    const runs = [
      answer('open', ['Rival']),
      answer('taken', [], { brands: [brand('Rival', true)] }),
      answer('unlabelled', []),
      answer('provider', ['Rival'], { collector: 'provider' }),
    ];
    expect(openPromptIds(runs, new Set())).toEqual(['open']);
  });
});

describe('wrong claims', () => {
  it('counts answers per fact and tells an own source from a third-party one', () => {
    const claim = (fact_key: string, source_url?: string) => ({
      text: `says ${fact_key}`,
      fact_key,
      verdict: 'wrong',
      ...(source_url ? { source_url } : {}),
    });
    const counts = claimCounts(
      [
        { status: 'ok', engine: 'chatgpt', claims: [claim('price', 'https://g2.com/zzseo')] },
        {
          status: 'ok',
          engine: 'gemini',
          claims: [claim('price'), claim('free_plan', 'https://zzseo.example/pricing')],
        },
        { status: 'failed', engine: 'gemini', claims: [claim('price')] },
      ],
      'zzseo.example',
    );
    expect(counts.map((c) => [c.fact_key, c.answers, c.engines, c.source])).toEqual([
      ['price', 2, ['chatgpt', 'gemini'], 'third_party'],
      ['free_plan', 1, ['gemini'], 'own'],
    ]);
  });
});

describe('verdict on the share of runs', () => {
  const runs = (n: number, hits: number, over: object = {}) =>
    Array.from({ length: n }, (_, i) => ({
      collector: 'agent',
      engine: 'chatgpt',
      model: 'gpt-a',
      hit: i < hits,
      ...over,
    }));

  it('calls a clear rise helped', () => {
    expect(judgeRuns(runs(20, 5), runs(20, 17)).outcome).toBe('helped');
  });

  it('does not compare answers of different engines', () => {
    expect(judgeRuns(runs(20, 5), runs(20, 17, { engine: 'gemini' }))).toMatchObject({
      outcome: 'inconclusive',
      reason: expect.stringContaining('engines'),
    });
  });

  it('is inconclusive with fewer than 8 runs on a side', () => {
    expect(judgeRuns(runs(7, 1), runs(20, 19)).outcome).toBe('inconclusive');
  });

  it('is inconclusive when the model or the collector changed between the sides', () => {
    expect(judgeRuns(runs(20, 5), runs(20, 17, { model: 'gpt-b' }))).toMatchObject({
      outcome: 'inconclusive',
      reason: expect.stringContaining('model'),
    });
    expect(judgeRuns(runs(20, 5), runs(20, 17, { collector: 'provider' })).outcome).toBe(
      'inconclusive',
    );
  });
});
