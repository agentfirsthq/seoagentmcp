import type { ImportReport, SiteImport } from '@seoagentmcp/contracts';
import { now, schema } from '@seoagentmcp/db';
import { eq, getTableColumns, sql, type Table } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { addDays, toIsoDate } from '../dates.ts';
import { stableUuid } from '../ids.ts';
import { owned, type Tenant } from './tenant.ts';

type Section = ImportReport['skipped'][number]['section'];
type Plan<T> = { created: T[]; updated: T[] };

/**
 * Plans the bundle against what the site already has and, unless dryRun, writes it in one
 * atomic D1 batch. Re-running the same bundle creates nothing; keys a person locked are never touched.
 * Returns null when the site does not exist.
 */
export async function importSiteData(
  t: Tenant,
  bundle: SiteImport,
  opts: { dryRun: boolean; agent: string },
): Promise<ImportReport | null> {
  const { sites, siteContext, changes, tasks, trackedQueries } = schema;
  const [site] = await t.db.select({ id: sites.id }).from(sites).where(owned(t, bundle.site));
  if (!site) return null;
  const by = `import:${opts.agent}`;
  const skipped: ImportReport['skipped'] = [];
  const skip = (section: Section, index: number, reason: string) =>
    skipped.push({ section, index, reason });

  const [ctxRows, changeRows, taskRows, kwRows] = await Promise.all([
    t.db.select().from(siteContext).where(eq(siteContext.siteId, site.id)),
    t.db
      .select({
        id: changes.id,
        date: changes.date,
        title: changes.title,
        source: changes.source,
        note: changes.note,
        paths: changes.paths,
        commit: changes.commit,
      })
      .from(changes)
      .where(eq(changes.siteId, site.id)),
    t.db.select({ title: tasks.title }).from(tasks).where(eq(tasks.siteId, site.id)),
    t.db.select().from(trackedQueries).where(eq(trackedQueries.siteId, site.id)),
  ]);

  const ctx: Plan<{ key: string; value: string }> = { created: [], updated: [] };
  const ctxByKey = new Map(ctxRows.map((r) => [r.key, r]));
  Object.entries(bundle.context).forEach(([key, raw], index) => {
    if (raw === undefined) return;
    const value = Array.isArray(raw) ? raw.join('\n') : raw;
    const have = ctxByKey.get(key);
    if (have?.locked) skip('context', index, `key ${key} is locked by a person`);
    else if (have?.value === value) skip('context', index, `key ${key} is unchanged`);
    else ctx[have ? 'updated' : 'created'].push({ key, value });
  });

  type ChangeRow = typeof changes.$inferInsert & { id: string; date: string };
  const chg: Plan<ChangeRow> = { created: [], updated: [] };
  const logged = new Map(changeRows.map((r) => [`${r.date}|${r.title}`, r]));
  const seen = new Set<string>();
  for (const [index, c] of bundle.changes.entries()) {
    const key = `${c.date}|${c.title}`;
    const id = stableUuid(site.id, c.date, c.title);
    const have = logged.get(key);
    if (seen.has(key)) {
      skip('changes', index, 'duplicate date and title in the bundle');
      continue;
    }
    seen.add(key);
    if (have && have.id !== id) {
      skip('changes', index, `already logged on ${c.date} as a ${have.source} change`);
      continue;
    }
    const row = {
      id,
      siteId: site.id,
      date: c.date,
      title: c.title,
      note: c.note ?? null,
      paths: c.paths,
      commit: c.commit ?? null,
      source: 'import',
      createdBy: by,
    };
    const same =
      have?.note === row.note &&
      have.commit === row.commit &&
      have.paths.join('\n') === row.paths.join('\n');
    if (same) {
      skip('changes', index, `change on ${c.date} is already imported`);
      continue;
    }
    chg[have ? 'updated' : 'created'].push(row);
  }

  const taskTitles = new Set(taskRows.map((r) => r.title.toLowerCase()));
  const newTasks: (typeof tasks.$inferInsert)[] = [];
  const importedAt = new Date().toISOString();
  for (const [index, task] of bundle.tasks.entries()) {
    const key = task.title.toLowerCase();
    if (taskTitles.has(key)) {
      skip('tasks', index, 'a task with this title exists');
      continue;
    }
    taskTitles.add(key);
    newTasks.push({
      siteId: site.id,
      title: task.title,
      why: task.why,
      kind: 'change',
      createdBy: by,
      facts: task.paths?.length ? [{ label: 'Pages', value: task.paths.join(', ') }] : [],
      timeline: [{ who: by, at: importedAt, text: 'Imported' }],
    });
  }

  const kw: Plan<{ query: string; path: string | null }> = { created: [], updated: [] };
  const tracked = new Map(kwRows.map((r) => [r.query, r.path]));
  bundle.keywords.forEach((k, index) => {
    const path = k.path ?? null;
    if (!tracked.has(k.query)) kw.created.push({ query: k.query, path });
    else if (tracked.get(k.query) === path)
      skip('keywords', index, `"${k.query}" is already tracked`);
    else kw.updated.push({ query: k.query, path });
    tracked.set(k.query, path);
  });

  const batch: BatchItem<'sqlite'>[] = [];
  const ctxAll = [...ctx.created, ...ctx.updated].map((c) => ({
    siteId: site.id,
    ...c,
    updatedBy: by,
  }));
  for (const part of chunks(siteContext, ctxAll))
    batch.push(
      t.db
        .insert(siteContext)
        .values(part)
        .onConflictDoUpdate({
          target: [siteContext.siteId, siteContext.key],
          set: { value: sql`excluded.value`, updatedBy: by, updatedAt: now },
          setWhere: sql`not ${siteContext.locked}`,
        }),
    );
  for (const part of chunks(changes, [...chg.created, ...chg.updated]))
    batch.push(
      t.db
        .insert(changes)
        .values(part)
        .onConflictDoUpdate({
          target: changes.id,
          set: {
            note: sql`excluded.note`,
            paths: sql`excluded.paths`,
            commit: sql`excluded."commit"`,
          },
        }),
    );
  for (const part of chunks(tasks, newTasks)) batch.push(t.db.insert(tasks).values(part));
  const kwAll = [...kw.created, ...kw.updated].map((k) => ({
    siteId: site.id,
    ...k,
    createdBy: by,
  }));
  for (const part of chunks(trackedQueries, kwAll))
    batch.push(
      t.db
        .insert(trackedQueries)
        .values(part)
        .onConflictDoUpdate({
          target: [trackedQueries.siteId, trackedQueries.query],
          set: { path: sql`excluded.path` },
        }),
    );
  const [first, ...rest] = batch;
  if (!opts.dryRun && first) await t.db.batch([first, ...rest]);

  const verdictFrom = addDays(toIsoDate(new Date()), -14);
  const ready = [...chg.created, ...chg.updated].filter((c) => c.date <= verdictFrom);
  return {
    dry_run: opts.dryRun,
    created: {
      context: ctx.created.length,
      changes: chg.created.length,
      tasks: newTasks.length,
      keywords: kw.created.length,
    },
    updated: {
      context: ctx.updated.length,
      changes: chg.updated.length,
      tasks: 0,
      keywords: kw.updated.length,
    },
    skipped,
    verdict_ready: ready.length,
    verdict_change_ids: opts.dryRun ? [] : ready.map((c) => c.id),
  };
}

// D1 binds at most 100 parameters per statement, and drizzle binds every column of every row.
export function chunks<T>(table: Table, rows: T[]): T[][] {
  const per = Math.floor(100 / Object.keys(getTableColumns(table)).length);
  return Array.from({ length: Math.ceil(rows.length / per) }, (_, i) =>
    rows.slice(i * per, (i + 1) * per),
  );
}
