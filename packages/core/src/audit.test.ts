import { describe, expect, it } from 'vitest';
import { auditFixes, auditPage } from './audit.ts';

const site: Record<string, { status: number; body: string }> = {
  'https://a.example.com/pricing': {
    status: 200,
    body: '<html><head><title>Pricing</title><link rel="canonical" href="/"></head><body><div id="root"></div></body></html>',
  },
  'https://a.example.com/robots.txt': {
    status: 200,
    body: 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: PerplexityBot\nDisallow: /pricing\n\nUser-agent: *\nAllow: /\nSitemap: https://a.example.com/sitemap.xml',
  },
  'https://a.example.com/llms.txt': { status: 200, body: '<!doctype html><html>404</html>' },
};

const fetcher = (async (input: string) => {
  const hit = site[input];
  return new Response(hit?.body ?? 'nope', { status: hit?.status ?? 404 });
}) as typeof fetch;

describe('audit', () => {
  it('reads a page like a crawler and ranks what blocks it first', async () => {
    const facts = await auditPage('https://a.example.com/pricing', fetcher);
    expect(facts).toMatchObject({
      status: 200,
      title: 'Pricing',
      blockedBots: ['PerplexityBot'],
      llmsTxt: false,
      sitemap: true,
      schemaTypes: [],
    });
    expect(auditFixes(facts).map((f) => f.check)).toEqual([
      'robots',
      'canonical',
      'js_only',
      'h1',
      'meta_description',
      'schema',
      'llms_txt',
    ]);
  });
});
