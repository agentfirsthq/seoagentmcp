import { siteImportExample as example, SiteImport } from '@seoagentmcp/contracts';
import { schema } from '@seoagentmcp/db';
import { localDb } from '@seoagentmcp/db/local';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as q from './index.ts';

// Runs against the local D1 after `pnpm db:migrate`; skipped when the tables are missing.
const { db, dispose } = await localDb();
const up = await db
  .run(sql`select 1 from sites limit 1`)
  .then(() => true)
  .catch(() => false);
const mine = q.tenant(db);
const SITE = `import-test-${process.pid}.example`;
const bundle = SiteImport.parse({ ...example, site: SITE });
const run = (t: q.Tenant, dryRun = false) =>
  q.importSiteData(t, bundle, { dryRun, agent: 'claude' });

const counts = async (siteId: string) => {
  const [c, t, k] = await Promise.all([
    db.$count(schema.changes, eq(schema.changes.siteId, siteId)),
    db.$count(schema.tasks, eq(schema.tasks.siteId, siteId)),
    db.$count(schema.trackedQueries, eq(schema.trackedQueries.siteId, siteId)),
  ]);
  return { changes: c, tasks: t, keywords: k };
};

afterAll(() => dispose());

describe.skipIf(!up)('importSiteData', () => {
  let siteId = '';

  beforeAll(async () => {
    const [site] = await db
      .insert(schema.sites)
      .values({ domain: SITE, displayName: 'Import test' })
      .returning();
    if (!site) throw new Error('site not inserted');
    siteId = site.id;
    await db
      .insert(schema.siteContext)
      .values({ siteId, key: 'audience', value: 'Set by the owner', locked: true });
  });
  afterAll(() => db.delete(schema.sites).where(eq(schema.sites.domain, SITE)));

  it('dry run plans without writing', async () => {
    const plan = await run(mine, true);
    expect(plan?.created).toEqual({ context: 6, changes: 2, tasks: 1, keywords: 2 });
    expect(plan?.skipped).toEqual([
      { section: 'context', index: 1, reason: 'key audience is locked by a person' },
    ]);
    expect(await counts(siteId)).toEqual({ changes: 0, tasks: 0, keywords: 0 });
  });

  it('writes once, re-running the bundle changes nothing and keeps locked keys', async () => {
    const first = await run(mine);
    expect(first?.created.changes).toBe(2);
    expect(first?.verdict_ready).toBe(2);
    const after = await counts(siteId);
    expect(after).toEqual({ changes: 2, tasks: 1, keywords: 2 });

    const again = await run(mine);
    expect(again?.created).toEqual({ context: 0, changes: 0, tasks: 0, keywords: 0 });
    expect(again?.updated).toEqual({ context: 0, changes: 0, tasks: 0, keywords: 0 });
    expect(again?.skipped).toHaveLength(6 + 1 + 2 + 1 + 2);
    expect(await counts(siteId)).toEqual(after);

    const [audience] = await db
      .select()
      .from(schema.siteContext)
      .where(and(eq(schema.siteContext.siteId, siteId), eq(schema.siteContext.key, 'audience')));
    expect(audience?.value).toBe('Set by the owner');
    const changes = await q.listChanges(mine, SITE);
    expect(changes.every((c) => c.source === 'import' && c.created_by === 'import:claude')).toBe(
      true,
    );
  });

  it('a site that does not exist gets nothing', async () => {
    expect(
      await q.importSiteData(
        mine,
        { ...bundle, site: 'missing.example' },
        { dryRun: false, agent: 'claude' },
      ),
    ).toBeNull();
  });
});
