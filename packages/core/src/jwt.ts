// Node and Workers type JsonWebKey differently, so keys travel as plain records and are cast at
// the WebCrypto boundary.
type Jwk = Record<string, unknown>;
const asJwk = (k: Jwk) => k as never;

export const b64url = (bytes: Uint8Array | string) =>
  btoa(typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const unb64url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const ES256 = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGN = { name: 'ECDSA', hash: 'SHA-256' } as const;

export type JwtClaims = Record<string, unknown> & { exp: number };

export async function newSigningKey() {
  const pair = (await crypto.subtle.generateKey(ES256, true, ['sign', 'verify'])) as {
    privateKey: CryptoKey;
    publicKey: CryptoKey;
  };
  const kid: string = crypto.randomUUID();
  return {
    kid,
    privateJwk: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as unknown as Jwk,
    publicJwk: {
      ...((await crypto.subtle.exportKey('jwk', pair.publicKey)) as unknown as Jwk),
      kid,
      alg: 'ES256',
      use: 'sig',
    } as Jwk,
  };
}

export async function signJwt(privateJwk: Jwk, kid: string, claims: JwtClaims) {
  const key = await crypto.subtle.importKey('jwk', asJwk(privateJwk), ES256, false, ['sign']);
  const input = `${b64url(JSON.stringify({ alg: 'ES256', typ: 'at+jwt', kid }))}.${b64url(JSON.stringify(claims))}`;
  const sig = await crypto.subtle.sign(SIGN, key, new TextEncoder().encode(input));
  return `${input}.${b64url(new Uint8Array(sig))}`;
}

/** Claims of a valid, unexpired ES256 token for the audience and issuer, else null. */
export async function verifyJwt(
  publicJwk: Jwk,
  token: string,
  expect: { aud: string; iss: string; nowSec: number },
): Promise<JwtClaims | null> {
  const [head, body, sig] = token.split('.');
  if (!head || !body || !sig) return null;
  try {
    const key = await crypto.subtle.importKey('jwk', asJwk(publicJwk), ES256, false, ['verify']);
    const ok = await crypto.subtle.verify(
      SIGN,
      key,
      unb64url(sig),
      new TextEncoder().encode(`${head}.${body}`),
    );
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(unb64url(body))) as JwtClaims;
    const fits =
      claims.aud === expect.aud && claims.iss === expect.iss && claims.exp > expect.nowSec;
    return fits ? claims : null;
  } catch {
    return null;
  }
}
