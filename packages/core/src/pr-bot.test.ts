import { describe, expect, it } from 'vitest';
import {
  COMMENT_MARKER,
  comparePages,
  pathsFromFiles,
  previewBase,
  readLinks,
  renderComment,
  viewOf,
} from './pr-bot.ts';

describe('pathsFromFiles', () => {
  it('maps pages, content and static files to URL paths, and skips what no visitor sees', () => {
    expect(
      pathsFromFiles([
        'src/pages/index.astro',
        'src/pages/pricing.astro',
        'src/pages/blog/[slug].astro',
        'src/content/blog/mileage-log.md',
        'src/app/(marketing)/about/page.tsx',
        'public/robots.txt',
        'public/logo.png',
        'README.md',
        'docs/specs/E19.md',
        'src/pages/pricing.test.ts',
        'package-lock.json',
        '.github/workflows/ci.yml',
        'src/pages/_layout.astro',
      ]),
    ).toEqual(['/', '/about', '/blog/mileage-log', '/pricing', '/robots.txt']);
  });

  it('takes extra roots from the repository hints before the built-in ones', () => {
    expect(
      pathsFromFiles(['site/guides/setup.md', 'site/guides/index.md'], ['site/guides']),
    ).toEqual(['/', '/setup']);
  });
});

describe('previewBase', () => {
  it('fills the PR number, short sha and a slug of the branch', () => {
    expect(
      previewBase('https://{branch}.site.pages.dev/', {
        number: 7,
        sha: 'abcdef1234567',
        branch: 'Feat/New Title',
      }),
    ).toBe('https://feat-new-title.site.pages.dev');
    expect(
      previewBase('https://pr-{pr}-{sha}.example.com', {
        number: 7,
        sha: 'abcdef1234567',
        branch: 'x',
      }),
    ).toBe('https://pr-7-abcdef12.example.com');
    expect(previewBase(undefined, { number: 1, sha: 'a', branch: 'b' })).toBeNull();
  });

  it('encodes what it fills in and drops an address that is not a public https host', () => {
    const pr = { number: 7, sha: 'a/b@c?#', branch: 'evil.example/x@127.0.0.1' };
    expect(previewBase('https://example.com/{sha}', pr)).toBe(
      'https://example.com/a%2Fb%40c%3F%23',
    );
    expect(previewBase('https://pr-{sha}.example.com', pr)).toBeNull();
    expect(previewBase('https://{branch}.example.com', pr)).toBe(
      'https://evil-example-x-127-0-0-1.example.com',
    );
    expect(previewBase('https://example.com/{branch}', pr)).toBe(
      'https://example.com/evil-example-x-127-0-0-1',
    );
    expect(previewBase('http://pr-{pr}.example.com', pr)).toBeNull();
    expect(previewBase('https://{pr}', pr)).toBeNull();
  });
});

const html = (head: string, body = '') => `<html><head>${head}</head><body>${body}</body></html>`;
const view = (host: string, head: string, body = '', status = 200) =>
  viewOf(html(head, body), status, `https://${host}/p`);
const HOSTS = { prod: 'site.example', preview: 'pr-7.site.example' };

describe('comparePages', () => {
  const prod = view(
    'site.example',
    '<title>Mileage log</title><meta name="description" content="Track trips"><link rel="canonical" href="https://site.example/p">',
    '<a href="/pricing">Pricing</a><a href="/blog">Blog</a><a href="/docs">Docs</a><a href="https://other.example/">x</a>',
  );

  it('finds nothing when the preview only lives on another host', () => {
    const same = view(
      'pr-7.site.example',
      '<title>Mileage log</title><meta name="description" content="Track trips"><link rel="canonical" href="https://pr-7.site.example/p">',
      '<a href="https://pr-7.site.example/pricing">Pricing</a><a href="/blog">Blog</a><a href="/docs">Docs</a>',
    );
    expect(comparePages(prod, same, HOSTS)).toEqual([]);
  });

  it('compares relative canonicals by path, ignoring the trailing slash', () => {
    const head = (href: string) => `<title>t</title><link rel="canonical" href="${href}">`;
    const prodRel = view('site.example', head('/pricing/'));
    expect(comparePages(prodRel, view('pr-7.site.example', head('/pricing')), HOSTS)).toEqual([]);
    expect(
      comparePages(prodRel, view('pr-7.site.example', head('/plans')), HOSTS).map((d) => d.field),
    ).toEqual(['canonical']);
  });

  it('resolves protocol-relative and dot-relative canonicals against the page path', () => {
    const head = (href: string) => `<title>t</title><link rel="canonical" href="${href}">`;
    const prodAbs = view('site.example', head('https://site.example/docs/setup'));
    const diff = (href: string, page?: string) =>
      comparePages(prodAbs, view('pr-7.site.example', head(href)), HOSTS, page).map((d) => d.field);
    expect(diff('//site.example/docs/setup')).toEqual([]);
    expect(diff('//pr-7.site.example/docs/setup')).toEqual([]);
    expect(diff('//elsewhere.example/docs/setup')).toEqual(['canonical']);
    expect(diff('./setup', '/docs/intro')).toEqual([]);
    expect(diff('../docs/setup', '/blog/post')).toEqual([]);
    expect(diff('./other', '/docs/intro')).toEqual(['canonical']);
    expect(diff('setup')).toEqual([]);
    expect(diff('other')).toEqual(['canonical']);
  });

  it('accepts a preview whose canonical points at the production host with the same path', () => {
    const abs = view(
      'pr-7.site.example',
      '<title>Mileage log</title><meta name="description" content="Track trips"><link rel="canonical" href="https://site.example/p">',
      '<a href="/pricing">Pricing</a><a href="/blog">Blog</a><a href="/docs">Docs</a>',
    );
    expect(comparePages(prod, abs, HOSTS)).toEqual([]);
  });

  it('flags a lost title, a noindex, a dropped canonical and removed links as risks', () => {
    const bad = view(
      'pr-7.site.example',
      '<meta name="robots" content="noindex, nofollow"><meta name="description" content="Track trips and miles">',
      '<a href="/pricing">Pricing</a>',
    );
    const diffs = comparePages(prod, bad, HOSTS);
    expect(diffs.map((d) => [d.field, d.risk])).toEqual([
      ['title', true],
      ['meta_description', false],
      ['robots', true],
      ['canonical', true],
      ['internal_links', false],
    ]);
    expect(diffs.find((d) => d.field === 'internal_links')?.before).toMatch(/^2 removed/);
  });

  it('flags JSON-LD types the preview lost or broke', () => {
    const ld = (body: string) => `<script type="application/ld+json">${body}</script>`;
    const withLd = (head: string) => view('site.example', `<title>Mileage log</title>${head}`, '');
    const was = withLd(ld('{"@graph":[{"@type":"Organization"},{"@type":["FAQPage"]}]}'));
    expect(comparePages(was, withLd(ld('[{"@type":"Organization"}]')), HOSTS)).toContainEqual({
      field: 'schema',
      before: 'FAQPage, Organization',
      after: 'Organization',
      risk: true,
    });
    expect(comparePages(was, withLd(ld('{"@type": "FAQPage",}')), HOSTS)).toContainEqual(
      expect.objectContaining({ field: 'schema', after: 'invalid', risk: true }),
    );
  });

  it('reports a preview that does not answer', () => {
    const down = viewOf(null, 401, 'https://pr-7.site.example/p');
    expect(comparePages(prod, down, HOSTS)[0]).toEqual({
      field: 'status',
      before: '200',
      after: '401',
      risk: true,
    });
  });
});

it('readLinks keeps same-site links once, as paths, without anchors or mail links', () => {
  expect(
    readLinks(
      '<a href="/a/">1</a><a href="/a?x=1#top">2</a><a href="mailto:a@b.example">3</a><a href="#x">4</a><a href="https://www.site.example/c">5</a><a href="https://o.example/d">6</a>',
      'https://site.example/p',
    ),
  ).toEqual(['/a', '/c']);
});

it('readLinks and viewOf stay linear on a megabyte of unclosed tags', () => {
  for (const unit of ['<a ', '<a href="', '<meta ', '<link ', '<title ', '<h1 ', '<h1>x<']) {
    const hostile = unit.repeat(Math.ceil(1_000_000 / unit.length));
    const start = performance.now();
    readLinks(hostile, 'https://site.example/p');
    viewOf(hostile, 200, 'https://site.example/p');
    expect(performance.now() - start).toBeLessThan(1500);
  }
});

describe('renderComment', () => {
  it('stays under the GitHub comment limit with long link paths and many pages', () => {
    const long = (n: number) => `/${'x'.repeat(7900)}${n}`;
    const prod = view('site.example', '<title>t</title>', [1, 2, 3].map(a).join(''));
    const bad = view('pr-7.site.example', '<title>t</title>', [4, 5, 6].map(a).join(''));
    function a(n: number) {
      return `<a href="${long(n)}">x</a>`;
    }
    const diffs = comparePages(prod, bad, HOSTS);
    const pages = Array.from({ length: 10 }, (_, i) => ({ path: `/p${i}`, share: 0.1, diffs }));
    const text = renderComment({ pages, hidden: 0, total: 1, previewUrl: 'https://p.example' });
    expect(text.length).toBeLessThan(10_000);

    const many = Array.from({ length: 3000 }, (_, i) => ({ path: `/p${i}`, share: 0.1, diffs }));
    const cut = renderComment({ pages: many, hidden: 0, total: 1, previewUrl: null });
    expect(cut.length).toBeLessThan(65_536);
    expect(cut.startsWith(COMMENT_MARKER)).toBe(true);
    expect(cut).toContain('truncated');
  });

  it('neutralises mentions, links, code and HTML in what the page and the PR control', () => {
    const evil =
      'GH-123 @octocat @org/team [x](https://e.example) `tick` <img src=x onerror=1> #12 www.e.example';
    const text = renderComment({
      pages: [
        {
          path: '/a`b<img>@octocat',
          share: 0.5,
          diffs: [{ field: 'title', before: evil, after: 'ok', risk: false }],
        },
      ],
      hidden: 0,
      total: 0.5,
      previewUrl: 'https://pr-7.site.example',
    });
    const row = text.split('\n').find((l) => l.startsWith('| `')) ?? '';
    expect(row.startsWith('| ``/a`b<img>@octocat`` |')).toBe(true);
    const cell = row.split('|')[3] ?? '';
    expect(cell).not.toMatch(/@(?!​)\w/);
    expect(cell).not.toMatch(/(?<!\\)[<`[\]()]/);
    expect(cell).not.toContain('https://e.example');
    expect(cell).not.toMatch(/(?<!\\)#\d/);
    expect(cell).not.toMatch(/GH-\d/);
  });

  it('breaks issue keys of any case, keeps URLs in code spans and cuts by code points', () => {
    const emoji = '😀'.repeat(200);
    const text = renderComment({
      pages: [
        {
          path: `/top-10-seo-tips/${emoji}`,
          share: 0.5,
          diffs: [
            { field: 'title', before: 'Q4-2025 gh-12', after: 'top-10-seo GH-12', risk: false },
            {
              field: 'canonical',
              before: 'https://site.example/a?x=1',
              after: 'https://www.site.example/b',
              risk: true,
            },
          ],
        },
      ],
      hidden: 0,
      total: 0.5,
      previewUrl: null,
    });
    expect(text).toContain('"Q4-2025 gh-​12"');
    expect(text).toContain('"top-10-seo GH-​12"');
    expect(text).toContain('`https://site.example/a?x=1` → `https://www.site.example/b`');
    expect(text).toContain(`/top-10-seo-tips/${'😀'.repeat(120 - 17)}\``);
    expect(text).not.toMatch(
      /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/,
    );
  });

  it('states the click share, marks risks in bold and carries the marker for the next update', () => {
    const text = renderComment({
      pages: [
        { path: '/pricing', share: 0.231, diffs: [] },
        {
          path: '/blog/a',
          share: 0.004,
          diffs: [{ field: 'robots', before: 'index', after: 'noindex', risk: true }],
        },
      ],
      hidden: 2,
      total: 0.231,
      previewUrl: 'https://pr-7.site.example',
    });
    expect(text.startsWith(COMMENT_MARKER)).toBe(true);
    expect(text).toContain('changes 4 pages, 23% of the site');
    expect(text).toContain('| `/pricing` | 23% | no change in title');
    expect(text).toContain('| `/blog/a` | 0.4% | **robots: "index" → "noindex"** |');
    expect(text).toContain('1 of them needs a look');
    expect(text).toContain('2 more pages not shown.');
  });

  it('says so when the preview was not compared', () => {
    const text = renderComment({
      pages: [{ path: '/a', share: 0.5, diffs: null }],
      hidden: 0,
      total: 0.5,
      previewUrl: null,
    });
    expect(text).toContain('preview not compared');
    expect(text).toContain('No preview URL is set');
  });
});
