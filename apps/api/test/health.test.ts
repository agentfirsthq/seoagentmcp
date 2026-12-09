import { exports } from 'cloudflare:workers';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Runs inside workerd with the db client mocked, so the result never depends on the local D1.
const mocks = vi.hoisted(() => ({ query: vi.fn(), session: vi.fn() }));
vi.mock('../src/auth.ts', () => ({
  createAuth: () => ({ api: { getSession: mocks.session } }),
}));
vi.mock('@seoagentmcp/db', async (actual) => ({
  ...(await actual<object>()),
  createDb: () => ({ run: mocks.query, all: mocks.query }),
}));

type Health = { ok: boolean; version: string; db: string };

describe('GET /api/health', () => {
  beforeEach(() => {
    mocks.query.mockReset();
    mocks.session.mockResolvedValue({ user: { id: 'owner' } });
  });

  it('is 200 when the database answers', async () => {
    mocks.query.mockResolvedValue({ success: true });
    const res = await exports.default.fetch('http://api/api/health');
    expect(res.status).toBe(200);
    expect((await res.json()) as Health).toEqual({ ok: true, version: '0.0.0-dev', db: 'ok' });
  });

  it('is 503 when the database is down', async () => {
    mocks.query.mockRejectedValue(new Error('connection refused'));
    const res = await exports.default.fetch('http://api/api/health');
    expect(res.status).toBe(503);
    expect((await res.json()) as Health).toEqual({ ok: false, version: '0.0.0-dev', db: 'down' });
  });
});

describe('routing', () => {
  beforeEach(() => {
    mocks.session.mockResolvedValue({ user: { id: 'owner' } });
  });

  it('keeps /api closed without an owner session', async () => {
    mocks.session.mockResolvedValue(null);
    const res = await exports.default.fetch('http://api/api/sites');
    expect(res.status).toBe(401);
  });

  it('answers unexpected errors with a JSON 500 that names the request', async () => {
    mocks.query.mockRejectedValue(new Error('boom'));
    const res = await exports.default.fetch('http://api/api/sites');
    expect(res.status).toBe(500);
    const id = res.headers.get('x-request-id');
    expect(id).toBeTruthy();
    expect(await res.json()).toEqual({ error: 'internal', request_id: id });
  });
});

describe('POST /api/sites/:domain/import', () => {
  const post = (body: unknown) =>
    exports.default.fetch('http://api/api/sites/a.example/import', {
      method: 'POST',
      body: JSON.stringify(body),
    });

  it('names the format it expects and the path of every invalid field', async () => {
    const old = await post({ format: 'site-import@0', site: 'a.example' });
    expect(old.status).toBe(400);
    expect(await old.json()).toMatchObject({ error: 'unsupported_format' });

    const bad = await post({
      format: 'seoagentmcp/site-import@1',
      site: 'a.example',
      changes: [{ date: '2025-01-01', title: 'x', paths: ['no-slash'] }],
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({
      error: 'bad_request',
      issues: [{ path: 'changes.0.paths.0' }],
    });
  });
});
