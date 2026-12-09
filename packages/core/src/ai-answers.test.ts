import { describe, expect, it } from 'vitest';
import {
  analyzeAnswer,
  brandProfile,
  cleanCitations,
  draftPrompts,
  isBrandPrompt,
  isOwnUrl,
  isSupportPrompt,
  ownUrlPrefixes,
  type Run,
  runDue,
  splitByBrand,
  topicPath,
  visibilityStats,
} from './ai-answers.ts';

const profile = brandProfile(
  'www.seoagent.example',
  'SEO Agent',
  'rival-one.example, https://www.rival-two.example/pricing\nseoagent.example',
);

describe('brandProfile', () => {
  it('names the brand without a call-to-action prefix in the domain', () => {
    expect(brandProfile('getfrostline.example', 'getfrostline.example', '').terms).toContain(
      'frostline',
    );
    expect(brandProfile('gopher.example', 'Gopher', '').terms).not.toContain('pher');
  });
});

describe('cleanCitations', () => {
  it('drops assistant hosts, fragments and utm, and merges repeats', () => {
    const out = cleanCitations([
      {
        url: 'https://www.old.reddit.com/r/seo/comments/1/?utm_source=chatgpt.com#top',
        title: 'Thread',
      },
      { url: 'https://old.reddit.com/r/seo/comments/1' },
      { url: 'https://chatgpt.com/c/abc' },
      { url: 'javascript:alert(1)' },
    ]);
    expect(out).toEqual([{ url: 'https://old.reddit.com/r/seo/comments/1', title: 'Thread' }]);
  });
});

describe('analyzeAnswer', () => {
  it('counts mention, citation and recommendation separately', () => {
    const a = analyzeAnswer(profile, {
      text: 'Use Rival-One for this. SEO Agent also exists.',
      citations: [
        { url: 'https://seoagent.example/pricing/' },
        { url: 'https://rival-one.example/' },
      ],
      brands: [
        { name: 'Rival-One', position: 1, recommended: true },
        { name: 'SEO Agent', position: 2, recommended: false },
      ],
    });
    expect(a).toMatchObject({
      mentioned: true,
      cited: true,
      recommended: false,
      competitors: ['rival-one.example'],
      ownPaths: ['/pricing'],
    });
  });

  it('counts a citation of an own_urls page as citing the site', () => {
    const own = brandProfile('seoagent.example', 'SEO Agent', '', '', 'github.com/seoagent-hq');
    const a = analyzeAnswer(own, {
      text: 'See the repo.',
      citations: [
        { url: 'https://github.com/seoagent-hq/cli' },
        { url: 'https://github.com/other/x' },
      ],
    });
    expect(a).toMatchObject({ cited: true, ownPaths: [] });
  });

  it('leaves recommended null without brands and does not match inside words', () => {
    const a = analyzeAnswer(profile, { text: 'seoagents are everywhere', citations: [] });
    expect(a).toMatchObject({ mentioned: false, cited: false, recommended: null });
  });
});

describe('brand split and shares', () => {
  it('classifies a prompt as brand by name or domain', () => {
    expect(isBrandPrompt('is seoagent.example worth it', profile)).toBe(true);
    expect(isBrandPrompt('best seo tool for startups', profile)).toBe(false);
  });

  it('keeps failed runs out of the share and reports coverage', () => {
    const s = visibilityStats([
      { status: 'ok', mentioned: true, cited: false, recommended: null },
      { status: 'ok', mentioned: false, cited: false, recommended: null },
      { status: 'signed_out', mentioned: false, cited: false, recommended: null },
      { status: 'timeout', mentioned: false, cited: false, recommended: null },
    ]);
    expect(s).toMatchObject({ runs: 4, ok: 2, coverage: 0.5, mention_share: 0.5 });
  });

  it('splits brand from non-brand', () => {
    const row = { status: 'ok', cited: false, recommended: null };
    const out = splitByBrand([
      { ...row, mentioned: true, brand: true },
      { ...row, mentioned: false, brand: false },
    ]);
    expect(out.brand.mention_share).toBe(1);
    expect(out.non_brand.mention_share).toBe(0);
  });
});

describe('runDue', () => {
  const run = (at: string, mentioned = false, status = 'ok'): Run => ({
    at,
    status,
    mentioned,
    cited: false,
  });
  it('asks three runs on the first day, then every two days', () => {
    expect(runDue([], '2026-12-01T10:00:00Z')).toBe('new');
    const first = [run('2026-12-01T08:00:00Z'), run('2026-12-01T09:00:00Z', true)];
    expect(runDue(first, '2026-12-01T10:00:00Z')).toBe('new');
    const three = [...first, run('2026-12-01T10:00:00Z')];
    expect(runDue(three, '2026-12-02T10:00:00Z')).toBeNull();
    expect(runDue(three, '2026-12-03T10:00:00Z')).toBe('repeat');
  });

  it('moves to weekly once the last three answers agree, and waits out a fallback grace', () => {
    const same = ['2026-12-01', '2026-12-03', '2026-12-05'].map((d) => run(`${d}T08:00:00Z`));
    expect(runDue(same, '2026-12-10T08:00:00Z')).toBeNull();
    expect(runDue(same, '2026-12-12T08:00:00Z')).toBe('repeat');
    expect(runDue(same, '2026-12-12T08:00:00Z', 1)).toBeNull();
  });
});

describe('draftPrompts', () => {
  it('drafts choice, compare, alternatives and brand prompts, ties them to queries and skips duplicates', () => {
    const drafts = draftPrompts({
      name: 'SEO Agent',
      product: 'SEO monitoring for small teams, built on Search Console',
      audience: 'startup founders',
      competitors: ['rival-one.example'],
      queries: [
        { query: 'seo monitoring for small teams', impressions: 900 },
        { query: 'how to track ai overview citations', impressions: 120 },
      ],
      existing: ['Alternatives to the rival-one'],
    });
    expect(drafts.map((d) => d.intent)).toEqual(['choose', 'compare', 'brand', 'how']);
    expect(drafts[0]).toMatchObject({
      query: 'seo monitoring for small teams',
      demand: 900,
      origin: 'generated',
    });
    expect(drafts[3]).toMatchObject({ origin: 'observed', source: 'gsc' });
  });

  it('shortens a long product line at a word boundary', () => {
    const [first] = draftPrompts({
      name: 'SEO Agent',
      product: 'automated search engine optimization reporting platform for distributed teams',
      audience: '',
      competitors: [],
      queries: [],
      existing: [],
    });
    expect(first?.text).toBe('Best automated search engine optimization reporting platform');
  });
});

describe('own URLs and topic pages', () => {
  it('counts listed hosts, path prefixes and wildcards as the site, and nothing that only starts alike', () => {
    const own = ownUrlPrefixes(
      'https://github.com/acmehq\napps.apple.com/*/app/*/id123\nacme-docs.example',
    );
    const mine = (url: string) => isOwnUrl(url, 'acme.example', own);
    expect(
      [
        'https://blog.acme.example/x',
        'https://github.com/acmehq/repo?tab=readme',
        'https://apps.apple.com/us/app/acme/id123',
        'https://www.acme-docs.example/start',
      ].every(mine),
    ).toBe(true);
    expect(
      [
        'https://github.com/acmehq-fork/repo',
        'https://apps.apple.com/us/app/other/id1234',
        'https://github.com/rival',
      ].some(mine),
    ).toBe(false);
  });

  it('picks the page whose slug words the prompt covers best, plurals included', () => {
    const paths = ['/', '/lock-screen-widgets', '/draw-on-each-others-lock-screen', '/endings'];
    expect(topicPath("App to draw on my partner's lock screen", paths)).toBe(
      '/draw-on-each-others-lock-screen',
    );
    expect(topicPath('How many ending does the game have', paths)).toBe('/endings');
    expect(topicPath('gta 6 how to fish', ['/fishing', '/'])).toBe('/fishing');
    expect(topicPath('Shared wishlist for couples', paths)).toBeNull();
    expect(topicPath('Best widgets for couples', paths)).toBeNull();
  });

  it('tells support questions from buyer questions', () => {
    expect(
      ['Acme download failed', 'Acme API rate limit 429', 'Acme API webhook signature'].every(
        isSupportPrompt,
      ),
    ).toBe(true);
    expect(['Acme desktop app download', 'Acme price per second'].some(isSupportPrompt)).toBe(
      false,
    );
  });
});
