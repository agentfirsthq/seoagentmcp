// GitHub App plumbing: webhook signature, app JWT, installation token and the few REST calls the
// PR bot makes. Secrets and tokens only travel in headers; nothing here logs or returns them.
import { b64url } from './jwt.ts';

const API = 'https://api.github.com';
const API_VERSION = '2022-11-28';

const hex = (s: string) => {
  const m = s.match(/^[0-9a-f]{64}$/i);
  return m ? Uint8Array.from(s.match(/../g) ?? [], (b) => Number.parseInt(b, 16)) : null;
};

export async function verifySignature(
  secret: string | undefined,
  body: string,
  header: string | null | undefined,
): Promise<boolean> {
  if (!secret) return false;
  const sig = header?.startsWith('sha256=') ? hex(header.slice(7)) : null;
  if (!sig) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  return crypto.subtle.verify('HMAC', key, sig, new TextEncoder().encode(body));
}

// GitHub hands out PKCS#1 keys ("BEGIN RSA PRIVATE KEY"); WebCrypto imports PKCS#8 only.
const der = (tag: number, body: Uint8Array) => {
  const n = body.length;
  const len = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
  return Uint8Array.from([tag, ...len, ...body]);
};
const RSA_ALGORITHM = Uint8Array.from([
  0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
]);

function pkcs8(pem: string): Uint8Array<ArrayBuffer> {
  const raw = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) =>
    c.charCodeAt(0),
  );
  if (!pem.includes('BEGIN RSA PRIVATE KEY')) return raw;
  return der(0x30, Uint8Array.from([0x02, 0x01, 0x00, ...RSA_ALGORITHM, ...der(0x04, raw)]));
}

export async function appJwt(appId: string, privateKey: string, nowSec: number) {
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pkcs8(privateKey.replace(/\\n/g, '\n')),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const input = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(
    JSON.stringify({ iss: appId, iat: nowSec - 60, exp: nowSec + 540 }),
  )}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(input));
  return `${input}.${b64url(new Uint8Array(sig))}`;
}

export class GithubError extends Error {}

export type GithubApp = { appId: string; privateKey: string };

async function call<T>(
  fetcher: typeof fetch,
  token: string,
  method: string,
  path: string,
  body?: object,
  timeoutMs = 15_000,
): Promise<T> {
  const res = await fetcher(`${API}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': 'seoagentmcp-pr-bot',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new GithubError(`GitHub ${method} ${path.split('?')[0]}: ${res.status}`);
  return (res.status === 204 ? null : await res.json()) as T;
}

export async function installationToken(
  app: GithubApp,
  installationId: number,
  fetcher: typeof fetch = fetch,
  nowSec = Math.floor(Date.now() / 1000),
) {
  const jwt = await appJwt(app.appId, app.privateKey, nowSec);
  const r = await call<{ token: string }>(
    fetcher,
    jwt,
    'POST',
    `/app/installations/${installationId}/access_tokens`,
  );
  return r.token;
}

const slugs = new Map<string, string>();

export async function appBotLogin(
  app: GithubApp,
  fetcher: typeof fetch = fetch,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<string | null> {
  let slug = slugs.get(app.appId);
  if (!slug) {
    try {
      const jwt = await appJwt(app.appId, app.privateKey, nowSec);
      slug = (await call<{ slug?: string }>(fetcher, jwt, 'GET', '/app', undefined, 3_000)).slug;
    } catch {
      return null;
    }
    if (!slug) return null;
    slugs.set(app.appId, slug);
  }
  return `${slug}[bot]`;
}

export type Repo = ReturnType<typeof repoClient>;

type IssueComment = { id: number; body?: string; user?: { login: string; type: string } | null };

const COMMENT_PAGES = 10;

export function repoClient(
  fetcher: typeof fetch,
  token: string,
  repo: string,
  botLogin: string | null,
) {
  return {
    async files(pr: number): Promise<string[]> {
      const out: string[] = [];
      for (let page = 1; page <= 3; page++) {
        const list = await call<{ filename: string; previous_filename?: string }[]>(
          fetcher,
          token,
          'GET',
          `/repos/${repo}/pulls/${pr}/files?per_page=100&page=${page}`,
        );
        out.push(
          ...list.flatMap((f) => [
            f.filename,
            ...(f.previous_filename ? [f.previous_filename] : []),
          ]),
        );
        if (list.length < 100) break;
      }
      return out;
    },
    /** Posts the comment, or edits the earlier one by this app that carries `marker`; without a known login it only posts. */
    async upsertComment(pr: number, marker: string, body: string) {
      let mine: { id: number } | undefined;
      for (let page = 1; botLogin && page <= COMMENT_PAGES && !mine; page++) {
        const list = await call<IssueComment[]>(
          fetcher,
          token,
          'GET',
          `/repos/${repo}/issues/${pr}/comments?per_page=100&page=${page}`,
        );
        mine = list.find(
          (c) => c.user?.type === 'Bot' && c.user.login === botLogin && c.body?.includes(marker),
        );
        if (list.length < 100) break;
      }
      if (mine)
        await call(fetcher, token, 'PATCH', `/repos/${repo}/issues/comments/${mine.id}`, { body });
      else await call(fetcher, token, 'POST', `/repos/${repo}/issues/${pr}/comments`, { body });
    },
  };
}
