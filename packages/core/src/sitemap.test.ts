import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { onDomain, parseSitemap, readSitemapSet } from './sitemap.ts';

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/rivals/${name}`, import.meta.url));

/** Serves only the listed URLs; everything else is a 404. */
const site = (files: Record<string, Buffer | string>) => {
  const seen: string[] = [];
  const fetcher = (async (url: string) => {
    seen.push(url);
    const body = files[url];
    return body === undefined
      ? new Response('', { status: 404 })
      : new Response(new Uint8Array(Buffer.from(body)));
  }) as typeof fetch;
  return { fetcher, seen };
};

describe('parseSitemap', () => {
  it('reads CDATA locs, entities and a lastmod datetime', () => {
    const parsed = parseSitemap(fixture('sitemap-posts.xml').toString());
    expect(parsed).toMatchObject({
      kind: 'urlset',
      pages: [
        {
          loc: 'https://www.logbook-rival.example.com/blog/mileage-log?ref=a&b=1',
          lastmod: '2026-11-02T09:30:00+00:00',
        },
        { lastmod: '2026-10-01' },
        { loc: 'https://elsewhere.example.com/stray', lastmod: null },
      ],
    });
  });

  it('takes the kind from the first real element and the page URL from an unprefixed loc', () => {
    const urlset = `<?xml version="1.0"?><!-- <sitemapindex> --><urlset xmlns:image="i"><url><image:image><image:loc>https://s.example.com/pic.png</image:loc></image:image><loc>https://s.example.com/a</loc></url></urlset>`;
    expect(parseSitemap(urlset)).toEqual({
      kind: 'urlset',
      pages: [{ loc: 'https://s.example.com/a', lastmod: null }],
    });
    const index = `<!-- <urlset> --><sitemapindex><sitemap><loc>https://s.example.com/a.xml</loc></sitemap></sitemapindex>`;
    expect(parseSitemap(index)).toEqual({ kind: 'index', locs: ['https://s.example.com/a.xml'] });
  });

  it('scans a hostile doctype in linear time and gives up past the cap', async () => {
    const urlset = '<urlset><url><loc>https://s.example.com/a</loc></url></urlset>';
    const read = (prolog: string) =>
      readSitemapSet(
        's.example.com',
        site({ 'https://s.example.com/sitemap.xml': prolog + urlset }).fetcher,
      );
    for (const hostile of [
      `<!DOCTYPE x [${']'.repeat(100_000)}`,
      `<!DOCTYPE x [${'] '.repeat(50_000)}`,
      `<!DOCTYPE x [${' '.repeat(70_000)}]>`,
      '<?'.repeat(50_000),
      '<!--'.repeat(50_000),
      '<!DOCTYPE a>'.repeat(400_000),
      `<!DOCTYPE a>${' '.repeat(4_000_000)}[`,
    ]) {
      const started = performance.now();
      expect(await read(hostile)).toBeNull();
      expect(performance.now() - started).toBeLessThan(200);
    }
    expect(await read('<!DOCTYPE x [<!ENTITY a "b">] >')).not.toBeNull();
  });

  it('reads a prefixed root with its own loc and skips a doctype with an internal subset', () => {
    const xml = `<?xml version="1.0"?><!DOCTYPE sm:urlset [ <!ENTITY a "b"> <!-- > --> ]><sm:urlset xmlns:sm="s" xmlns:image="i"><sm:url><image:image><image:loc>https://s.example.com/pic.png</image:loc></image:image><sm:loc>https://s.example.com/a</sm:loc><sm:lastmod>2026-12-01</sm:lastmod></sm:url></sm:urlset>`;
    expect(parseSitemap(xml)).toEqual({
      kind: 'urlset',
      pages: [{ loc: 'https://s.example.com/a', lastmod: '2026-12-01' }],
    });
  });
});

describe('readSitemapSet', () => {
  const files = {
    'https://www.logbook-rival.example.com/sitemap.xml': fixture('sitemap-index.xml'),
    'https://www.logbook-rival.example.com/sitemap-posts.xml.gz': gzipSync(
      fixture('sitemap-posts.xml'),
    ),
    'https://www.logbook-rival.example.com/sitemap-pages.xml': fixture('sitemap-pages.xml'),
    'https://elsewhere.example.com/sitemap-evil.xml': fixture('sitemap-posts.xml'),
  };

  it('falls back to the www host, follows an index with a gzip child and stays on the domain', async () => {
    const { fetcher, seen } = site(files);
    const set = await readSitemapSet('logbook-rival.example.com', fetcher);
    expect(set?.host).toBe('www.logbook-rival.example.com');
    expect(set?.pages.map((p) => p.loc)).toEqual([
      'https://www.logbook-rival.example.com/blog/mileage-log?ref=a&b=1',
      'https://www.logbook-rival.example.com/blog/tax-deduction',
      'https://www.logbook-rival.example.com/pricing',
    ]);
    expect(seen).not.toContain('https://elsewhere.example.com/sitemap-evil.xml');
  });

  it('returns null when no host serves a sitemap', async () => {
    expect(await readSitemapSet('nothing.example.com', site({}).fetcher)).toBeNull();
  });

  it('treats an index whose children all failed, or a set with no page of its own, as no sitemap', async () => {
    const index = `<sitemapindex><sitemap><loc>https://dead.example.com/a.xml</loc></sitemap><sitemap><loc>https://dead.example.com/b.xml</loc></sitemap></sitemapindex>`;
    expect(
      await readSitemapSet(
        'dead.example.com',
        site({ 'https://dead.example.com/sitemap.xml': index }).fetcher,
      ),
    ).toBeNull();
    const half = `<sitemapindex><sitemap><loc>https://half.example.com/a.xml</loc></sitemap><sitemap><loc>https://half.example.com/b.xml</loc></sitemap></sitemapindex>`;
    expect(
      await readSitemapSet(
        'half.example.com',
        site({
          'https://half.example.com/sitemap.xml': half,
          'https://half.example.com/a.xml':
            '<urlset><url><loc>https://half.example.com/a</loc></url></urlset>',
        }).fetcher,
      ),
    ).toBeNull();
    expect(
      await readSitemapSet(
        'stub.example.com',
        site({
          'https://stub.example.com/sitemap.xml': half.replaceAll('half', 'stub'),
          'https://stub.example.com/a.xml':
            '<urlset><url><loc>https://stub.example.com/a</loc></url></urlset>',
          'https://stub.example.com/b.xml': '<html><body>Not found</body></html>',
        }).fetcher,
      ),
    ).toBeNull();
    expect(
      await readSitemapSet(
        'html.example.com',
        site({ 'https://html.example.com/sitemap.xml': '<html>hello</html>' }).fetcher,
      ),
    ).toBeNull();
    const empty = '<urlset></urlset>';
    expect(
      await readSitemapSet(
        'empty.example.com',
        site({ 'https://empty.example.com/sitemap.xml': empty }).fetcher,
      ),
    ).toBeNull();
  });

  it('refuses a body over the size cap', async () => {
    const big = 'x'.repeat(5_000_001);
    expect(
      await readSitemapSet(
        'big.example.com',
        site({ 'https://big.example.com/sitemap.xml': big }).fetcher,
      ),
    ).toBeNull();
  });

  it('abandons a gzip bomb once it inflates past the cap, without holding it in memory', async () => {
    const bomb = gzipSync(Buffer.alloc(300_000_000));
    expect(bomb.length).toBeLessThan(1_000_000);
    const started = performance.now();
    expect(
      await readSitemapSet(
        'bomb.example.com',
        site({ 'https://bomb.example.com/sitemap.xml': bomb }).fetcher,
      ),
    ).toBeNull();
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('abandons a body that streams past the cap with no content-length', async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1_000_000;
        controller.enqueue(new Uint8Array(1_000_000));
      },
    });
    const fetcher = (async () => new Response(endless)) as typeof fetch;
    expect(await readSitemapSet('endless.example.com', fetcher)).toBeNull();
    expect(sent).toBeLessThan(20_000_000);
  });
});

describe('unclosed tags', () => {
  it('parses a megabyte of them in linear time', () => {
    const started = performance.now();
    expect(parseSitemap(`<urlset>${'<url><loc>'.repeat(110_000)}`)).toEqual({
      kind: 'urlset',
      pages: [],
    });
    expect(parseSitemap(`<urlset>${'<url '.repeat(250_000)}`)).toEqual({
      kind: 'urlset',
      pages: [],
    });
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

it('onDomain accepts subdomains and rejects look-alike hosts', () => {
  expect(onDomain('https://blog.a.example.com/x', 'a.example.com')).toBe(true);
  expect(onDomain('https://www.a.example.com/x', 'a.example.com')).toBe(true);
  expect(onDomain('https://nota.example.com/x', 'a.example.com')).toBe(false);
  expect(onDomain('https://a.example.evil.example.com/x', 'a.example.com')).toBe(false);
  expect(onDomain('ftp://a.example.com/x', 'a.example.com')).toBe(false);
  expect(onDomain('javascript://a.example.com/%0aalert(1)', 'a.example.com')).toBe(false);
});
