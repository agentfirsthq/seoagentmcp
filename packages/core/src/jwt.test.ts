import { describe, expect, it } from 'vitest';
import { b64url, newSigningKey, signJwt, verifyJwt } from './jwt.ts';

describe('verifyJwt', () => {
  it('accepts only an untouched, unexpired token for this audience and issuer', async () => {
    const k = await newSigningKey();
    const other = await newSigningKey();
    const want = { aud: 'https://a.test/mcp', iss: 'https://a.test', nowSec: 1000 };
    const token = await signJwt(k.privateJwk, k.kid, { ...want, sub: 'c1', exp: 2000 });
    const [head, , sig] = token.split('.');
    const forged = `${head}.${b64url(JSON.stringify({ ...want, sub: 'c2', exp: 2000 }))}.${sig}`;

    expect(await verifyJwt(k.publicJwk, token, want)).toMatchObject({ sub: 'c1' });
    expect(await verifyJwt(k.publicJwk, forged, want)).toBeNull();
    expect(await verifyJwt(other.publicJwk, token, want)).toBeNull();
    expect(await verifyJwt(k.publicJwk, token, { ...want, aud: 'https://b.test/mcp' })).toBeNull();
    expect(await verifyJwt(k.publicJwk, token, { ...want, iss: 'https://b.test' })).toBeNull();
    expect(await verifyJwt(k.publicJwk, token, { ...want, nowSec: 2000 })).toBeNull();
    expect(await verifyJwt(k.publicJwk, 'not.a.jwt', want)).toBeNull();
  });
});
