import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  diffFingerprint,
  diffSitemap,
  fingerprintOf,
  parseCompetitors,
  topicalMatch,
} from './rivals.ts';
import { captureDay, captureHtml, captures } from './wayback.ts';

const page = (name: string) =>
  readFileSync(new URL(`../fixtures/rivals/${name}`, import.meta.url), 'utf8');

describe('fingerprint diff', () => {
  const before = fingerprintOf(page('page-before.html'));
  const after = fingerprintOf(page('page-after.html'));

  it('reports an edited title and body text, and ignores a changed menu and footer', () => {
    expect(diffFingerprint(before, after).map((d) => d.field)).toEqual(['title', 'content']);
    const chromeOnly = page('page-before.html')
      .replace('Home Pricing Blog', 'Home Blog')
      .replace('newsletter', 'weekly newsletter');
    expect(diffFingerprint(before, fingerprintOf(chromeOnly))).toEqual([]);
  });

  it('does not take a custom element for a nav or main block', () => {
    const text =
      'The main body text of this page is long enough to be fingerprinted by the text hash.';
    const fp = fingerprintOf(
      `<title>t</title><nav-item>menu</nav-item><p>${text}</p><nav>links</nav>`,
    );
    expect(fp.textHash).not.toBeNull();
  });

  it('reads a megabyte of unclosed tags, comments and tag starts in linear time', () => {
    const started = performance.now();
    for (const unit of [
      '<nav ',
      '<!-- ',
      '<main ',
      '<<',
      '<aside><script>',
      '<meta ',
      '<link ',
      '<title ',
      '<h1 ',
      '<h1>x<',
      '<nav></nav>',
      '<main><nav>',
      '</main>',
      '<!--a>',
      '<script>',
      '<style>',
      '<nav>',
      '<script ',
      '<style ',
      '<svg><!--',
    ])
      fingerprintOf(`<title>t</title>${unit.repeat(1_000_000 / unit.length)}`);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('does not call a page with too little text an edited one', () => {
    const thin = fingerprintOf('<title>x</title><main>hi</main>');
    expect(thin.textHash).toBeNull();
    expect(diffFingerprint(before, { ...thin, title: before.title, h1: before.h1 })).toEqual([]);
  });
});

describe('diffSitemap', () => {
  it('splits new pages from known pages whose lastmod moved', () => {
    const known = new Map([
      ['https://a.example/old', '2026-01-01'],
      ['https://a.example/same', '2026-01-01'],
      ['https://a.example/no-date', null],
    ]);
    const { added, moved } = diffSitemap(known, [
      { loc: 'https://a.example/old', lastmod: '2026-02-01' },
      { loc: 'https://a.example/same', lastmod: '2026-01-01' },
      { loc: 'https://a.example/no-date', lastmod: null },
      { loc: 'https://a.example/new', lastmod: null },
    ]);
    expect(added.map((p) => p.loc)).toEqual(['https://a.example/new']);
    expect(moved.map((p) => p.loc)).toEqual(['https://a.example/old']);
  });
});

describe('parseCompetitors', () => {
  it('takes domains from lines, commas and URLs, and drops the own site and junk', () => {
    expect(
      parseCompetitors(
        'https://www.Rival.example/pricing, other.example\nme.example\nnot a domain',
        'me.example',
      ),
    ).toEqual(['rival.example', 'other.example']);
    expect(parseCompetitors(null)).toEqual([]);
  });
});

it('topicalMatch is the share of query words found in title, H1 and URL', () => {
  const p = { url: 'https://r.example/blog/mileage-log', title: 'Mileage log app', h1: null };
  expect(topicalMatch('best mileage log', p)).toBe(1);
  expect(topicalMatch('mileage tax deduction', p)).toBeCloseTo(1 / 3);
  expect(topicalMatch('the of', p)).toBe(0);
  const bad = { url: 'https://r.example/100%-wool/%zz', title: null, h1: null };
  expect(topicalMatch('wool', bad)).toBe(1);
});

describe('wayback', () => {
  const cdx = readFileSync(new URL('../fixtures/rivals/wayback-cdx.json', import.meta.url), 'utf8');

  it('lists captures oldest first, skipping rows without a digest', async () => {
    let asked = '';
    const fetcher = (async (url: string) => {
      asked = url;
      return new Response(cdx);
    }) as typeof fetch;
    expect(await captures('https://r.example/a', fetcher)).toEqual([
      { timestamp: '20260110101500', digest: 'SHA1AAAA' },
      { timestamp: '20260312101500', digest: 'SHA1BBBB' },
    ]);
    expect(asked).toContain('collapse=digest');
    expect(captureDay('20260312101500')).toBe('2026-03-12');
  });

  it('turns a failed request into no captures and no html', async () => {
    const down = (async () => new Response('', { status: 503 })) as typeof fetch;
    expect(await captures('https://r.example/a', down)).toEqual([]);
    expect(await captureHtml('https://r.example/a', '20260110101500', down)).toBeNull();
  });
});
