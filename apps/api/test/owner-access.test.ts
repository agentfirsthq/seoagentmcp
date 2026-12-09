import { describe, expect, it } from 'vitest';
import { claimOpen } from '../src/owner-access.ts';

const now = Date.parse('2026-11-25T12:00:00Z');
const env = (timestamp?: string) =>
  ({ VERSION_META: timestamp === undefined ? undefined : { timestamp } }) as Env;
const PUBLIC = 'https://seo.example.com/api/auth';

describe('claimOpen', () => {
  it('lets a public install be claimed for one hour after the deploy', () => {
    expect(claimOpen(env('2026-11-25T11:00:01Z'), PUBLIC, now)).toBe(true);
    expect(claimOpen(env('2026-11-25T11:00:00Z'), PUBLIC, now)).toBe(false);
  });

  it('stays closed without a deploy time, except on this machine', () => {
    expect(claimOpen(env(), PUBLIC, now)).toBe(false);
    expect(claimOpen(env(''), 'https://localhost.example.com', now)).toBe(false);
    expect(claimOpen(env(), 'http://localhost:5173', now)).toBe(true);
  });
});
