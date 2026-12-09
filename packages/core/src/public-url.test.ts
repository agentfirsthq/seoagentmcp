import { describe, expect, it } from 'vitest';
import { runnerUrl } from './agent-loop.ts';
import { isPublicHttpsUrl, publicFetch, publicHttpsUrl } from './public-url.ts';

describe('isPublicHttpsUrl', () => {
  it('accepts a public https host with a path', () => {
    expect(isPublicHttpsUrl('https://pr-7.site.pages.dev')).toBe(true);
    expect(isPublicHttpsUrl('https://Preview.Example.com/a/b')).toBe(true);
    expect(isPublicHttpsUrl('https://xn--80ak6aa92e.xn--p1ai/')).toBe(true);
  });

  it.each([
    'http://site.example.com',
    'ftp://site.example.com',
    'https://localhost',
    'https://app.localhost',
    'https://db.internal',
    'https://metadata.google.internal/computeMetadata',
    'https://printer.local',
    'https://router.lan',
    'https://wiki.corp',
    'https://ci.test',
    'https://runner.example',
    'https://nas.home',
    'https://router.home.arpa',
    'https://host.internal.',
    'https://intranet',
    'https://127.0.0.1',
    'https://127.1',
    'https://2130706433',
    'https://0x7f000001',
    'https://0177.0.0.1',
    'https://169.254.169.254/latest',
    'https://10.0.0.5',
    'https://[::1]',
    'https://[::ffff:127.0.0.1]',
    'https://[2001:db8::1]',
    'https://user:pass@site.example.com',
    'https://user@site.example.com',
    'https://site.example.com:8443',
    'not a url',
    '',
  ])('rejects %s', (url) => {
    expect(isPublicHttpsUrl(url)).toBe(false);
  });
});

describe('runner addresses', () => {
  it('share the public rule and normalise the host', () => {
    expect(publicHttpsUrl('https://Runner.Example.com.')?.hostname).toBe('runner.example.com');
    expect(publicHttpsUrl('https://runner。example.com/x')?.hostname).toBe('runner.example.com');
    expect(runnerUrl('https://wiki.corp/hook')).toBeNull();
    expect(runnerUrl('https://runner.example.com/hook')?.href).toBe(
      'https://runner.example.com/hook',
    );
  });

  it('turn owner/repo into the GitHub dispatch endpoint and refuse path tricks', () => {
    expect(runnerUrl('acme/site')?.href).toBe('https://api.github.com/repos/acme/site/dispatches');
    expect(runnerUrl('acme/..')).toBeNull();
  });
});

describe('publicFetch', () => {
  it('rechecks every redirect hop and refuses a hop to a private host', async () => {
    const hops: Record<string, Response> = {
      'https://a.example.com/': new Response(null, { status: 301, headers: { location: '/b' } }),
      'https://a.example.com/b': new Response('ok'),
      'https://c.example.com/': new Response(null, {
        status: 302,
        headers: { location: 'https://169.254.169.254/' },
      }),
    };
    const fetcher = (async (u: string) =>
      hops[u] ?? new Response('', { status: 404 })) as typeof fetch;
    expect((await publicFetch('https://a.example.com/', {}, fetcher))?.url).toBe(
      'https://a.example.com/b',
    );
    expect(await publicFetch('https://c.example.com/', {}, fetcher)).toBeNull();
  });
});
