import { describe, expect, it } from 'vitest';
import { page } from './respond.ts';
import { toolJsonSchema } from './server.ts';
import { resolveSite } from './site.ts';
import { tools } from './tools.ts';

describe('resolveSite', () => {
  const all = ['a.com', 'b.com', 'c.com'];

  it('takes the only allowed site when none is asked for', () => {
    expect(resolveSite(undefined, ['a.com'], all)).toEqual({ site: 'a.com' });
  });

  it('asks to choose when the key reads several sites', () => {
    const r = resolveSite(undefined, ['a.com', 'b.com'], all);
    expect('error' in r && r.error).toMatchObject({
      code: 'site_ambiguous',
      candidates: ['a.com', 'b.com'],
    });
  });

  it('matches a URL or www form of an allowed site', () => {
    expect(resolveSite('https://www.B.com/pricing', ['a.com', 'b.com'], all)).toEqual({
      site: 'b.com',
    });
  });

  it('tells a site outside the key from a site that does not exist', () => {
    const forbidden = resolveSite('c.com', ['a.com'], all);
    const missing = resolveSite('d.com', ['a.com'], all);
    expect('error' in forbidden && forbidden.error.code).toBe('forbidden_site');
    expect('error' in missing && missing.error.code).toBe('site_not_found');
  });
});

describe('page', () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({ i, text: 'x'.repeat(100) }));

  it('continues from the cursor and stops the cursor at the end', () => {
    const first = page(rows, { limit: 3, maxTokens: 10_000 });
    const second = page(rows, { limit: 3, cursor: first.cursor, maxTokens: 10_000 });
    expect(first.items.map((r) => r.i)).toEqual([0, 1, 2]);
    expect(second.items.map((r) => r.i)).toEqual([3, 4]);
    expect(second.cursor).toBeUndefined();
  });

  it('cuts at the token limit but always returns one row', () => {
    expect(page(rows, { limit: 5, maxTokens: 60 }).items).toHaveLength(2);
    expect(page(rows, { limit: 5, maxTokens: 1 }).items).toHaveLength(1);
  });
});

it('keeps all tool descriptions under 17,100 characters', () => {
  const size = tools.reduce(
    (n, t) => n + t.description.length + JSON.stringify(toolJsonSchema(t.input)).length,
    0,
  );
  expect(size).toBeLessThan(17_100);
});
