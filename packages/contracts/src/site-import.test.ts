import { describe, expect, it } from 'vitest';
import example from '../fixtures/site-import.example.json' with { type: 'json' };
import { SiteImport, siteImportJsonSchema } from './index.ts';

const issues = (bundle: unknown) => {
  const r = SiteImport.safeParse(bundle);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.code}`);
};

describe('SiteImport', () => {
  it('accepts the example bundle and fills omitted sections', () => {
    expect(issues(example)).toEqual([]);
    const bare = SiteImport.parse({ format: example.format, site: 'trailgear.example' });
    expect(bare).toMatchObject({ context: {}, changes: [], tasks: [], keywords: [] });
  });

  it('rejects with a path to the field', () => {
    const future = new Date(Date.now() + 86_400_000 * 2).toISOString().slice(0, 10);
    const change = example.changes[0];
    expect(issues({ ...example, extra: 1 })).toEqual([': unrecognized_keys']);
    expect(issues({ ...example, context: { about: 'x' } })).toEqual(['context: unrecognized_keys']);
    expect(issues({ ...example, changes: [{ ...change, date: future }] })).toEqual([
      'changes.0.date: custom',
    ]);
    expect(issues({ ...example, changes: [{ ...change, paths: [] }] })).toEqual([
      'changes.0.paths: too_small',
    ]);
    expect(issues({ ...example, changes: [{ ...change, paths: ['de/app'] }] })).toEqual([
      'changes.0.paths.0: invalid_format',
    ]);
    expect(issues({ ...example, format: 'seoagentmcp/site-import@2' })).toEqual([
      'format: invalid_value',
    ]);
  });

  it('enforces section limits', () => {
    const keywords = Array.from({ length: 501 }, (_, i) => ({ query: `q${i}` }));
    expect(issues({ ...example, keywords })).toEqual(['keywords: too_big']);
    const money_pages = Array.from({ length: 51 }, (_, i) => `/p${i}`);
    expect(issues({ ...example, context: { money_pages } })).toEqual([
      'context.money_pages: too_big',
    ]);
  });

  it('publishes a JSON Schema where every section but format and site is optional', () => {
    const schema = siteImportJsonSchema() as { required: string[]; additionalProperties: boolean };
    expect(schema.required.sort()).toEqual(['format', 'site']);
    expect(schema.additionalProperties).toBe(false);
  });
});
