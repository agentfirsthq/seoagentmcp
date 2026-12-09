import { createHmac, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { appBotLogin, appJwt, installationToken, repoClient, verifySignature } from './github.ts';

const SECRET = 'fake-webhook-secret';
const body = '{"action":"opened"}';
const sign = (secret: string, text: string) =>
  `sha256=${createHmac('sha256', secret).update(text).digest('hex')}`;

describe('verifySignature', () => {
  it('accepts the HMAC of the exact body', async () => {
    expect(await verifySignature(SECRET, body, sign(SECRET, body))).toBe(true);
  });

  it('rejects a changed body, another secret and a malformed header', async () => {
    expect(await verifySignature(SECRET, `${body} `, sign(SECRET, body))).toBe(false);
    expect(await verifySignature(SECRET, body, sign('other', body))).toBe(false);
    expect(
      await verifySignature(SECRET, body, sign(SECRET, body).replace('sha256=', 'sha1=')),
    ).toBe(false);
    expect(await verifySignature(SECRET, body, 'sha256=zz')).toBe(false);
    expect(await verifySignature(SECRET, body, null)).toBe(false);
  });

  it('rejects everything while the secret is missing, even an HMAC made with an empty key', async () => {
    expect(await verifySignature(undefined, body, sign('', body))).toBe(false);
    expect(await verifySignature('', body, sign('', body))).toBe(false);
  });
});

describe('appJwt', () => {
  const claims = (jwt: string) =>
    JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString());

  it.each(['pkcs1', 'pkcs8'] as const)(
    'signs RS256 with a %s key, as GitHub issues them',
    async (type) => {
      const { privateKey, publicKey } = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type, format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });
      const jwt = await appJwt('12345', privateKey.replace(/\n/g, '\\n'), 1_800_000_000);
      const [head, payload, sig] = jwt.split('.');
      expect(claims(jwt)).toEqual({ iss: '12345', iat: 1_800_000_000 - 60, exp: 1_800_000_540 });
      const { createVerify } = await import('node:crypto');
      expect(
        createVerify('RSA-SHA256')
          .update(`${head}.${payload}`)
          .verify(publicKey, Buffer.from(sig ?? '', 'base64url')),
      ).toBe(true);
    },
  );
});

describe('github client', () => {
  const calls: { method: string; url: string; auth: string | null; body: unknown }[] = [];
  const fetcher = (async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    calls.push({
      method: init.method ?? 'GET',
      url,
      auth: headers.get('authorization'),
      body: init.body ? JSON.parse(String(init.body)) : null,
    });
    if (url.endsWith('/access_tokens'))
      return Response.json({ token: 'fake-installation-token' }, { status: 201 });
    if (url.includes('/pulls/7/files'))
      return Response.json([
        { filename: 'src/pages/pricing.astro' },
        { filename: 'a.md', previous_filename: 'b.md' },
      ]);
    if (url.includes('/issues/7/comments?'))
      return Response.json([
        { id: 1, body: 'hello' },
        { id: 3, body: '<!-- marker -->', user: { login: 'mallory', type: 'User' } },
        { id: 4, body: '<!-- marker -->', user: { login: 'other-app[bot]', type: 'Bot' } },
        { id: 2, body: 'x <!-- marker --> y', user: { login: 'app[bot]', type: 'Bot' } },
      ]);
    return Response.json({}, { status: 200 });
  }) as typeof fetch;

  it('exchanges the app JWT for a token and uses that token afterwards', async () => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const token = await installationToken({ appId: '1', privateKey }, 99, fetcher);
    expect(token).toBe('fake-installation-token');
    expect(calls[0]?.url).toBe('https://api.github.com/app/installations/99/access_tokens');

    const repo = repoClient(fetcher, token, 'me/site', 'app[bot]');
    expect(await repo.files(7)).toEqual(['src/pages/pricing.astro', 'a.md', 'b.md']);
    await repo.upsertComment(7, '<!-- marker -->', 'new text');
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.url).toBe('https://api.github.com/repos/me/site/issues/comments/2');
    expect(patch?.auth).toBe('Bearer fake-installation-token');
  });

  it('finds its comment past the first 100 and ignores a human copy of the marker', async () => {
    const patched: string[] = [];
    const paged = (async (url: string, init: RequestInit = {}) => {
      if (init.method === 'PATCH') patched.push(url);
      if (!url.includes('/issues/9/comments?')) return Response.json({});
      const page = Number(new URL(url).searchParams.get('page'));
      return Response.json(
        page === 1
          ? Array.from({ length: 100 }, (_, id) => ({
              id,
              body: id === 5 ? '<!-- marker -->' : 'x',
              user: { login: id === 5 ? 'someone' : 'app[bot]', type: id === 5 ? 'User' : 'Bot' },
            }))
          : [{ id: 500, body: '<!-- marker -->', user: { login: 'app[bot]', type: 'Bot' } }],
      );
    }) as typeof fetch;
    await repoClient(paged, 't', 'me/site', 'app[bot]').upsertComment(9, '<!-- marker -->', 'text');
    expect(patched).toEqual(['https://api.github.com/repos/me/site/issues/comments/500']);
  });

  it('posts a new comment when the app login is unknown, and reads the slug once', async () => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const methods: string[] = [];
    const answer = (async (url: string, init: RequestInit = {}) => {
      methods.push(`${init.method ?? 'GET'} ${new URL(url).pathname}`);
      return Response.json(url.endsWith('/app') ? { slug: 'seo-bot' } : []);
    }) as typeof fetch;
    await repoClient(answer, 't', 'me/site', null).upsertComment(7, '<!-- marker -->', 'text');
    expect(methods).toEqual(['POST /repos/me/site/issues/7/comments']);

    const app = { appId: '77', privateKey };
    expect(await appBotLogin(app, answer)).toBe('seo-bot[bot]');
    expect(await appBotLogin(app, answer)).toBe('seo-bot[bot]');
    expect(methods.filter((m) => m === 'GET /app')).toHaveLength(1);
    const down = (async () => new Response('', { status: 500 })) as typeof fetch;
    expect(await appBotLogin({ appId: '78', privateKey }, down)).toBeNull();
  });

  it('keeps tokens out of error messages', async () => {
    const down = (async () => new Response('', { status: 403 })) as typeof fetch;
    await expect(repoClient(down, 'secret-token-value', 'me/site', null).files(1)).rejects.toThrow(
      /403/,
    );
    await repoClient(down, 'secret-token-value', 'me/site', null)
      .files(1)
      .catch((e) => expect(String(e)).not.toContain('secret-token-value'));
  });
});
