import { readFileSync, writeFileSync } from 'node:fs';
import { addDays } from '@seoagentmcp/core';
import { tenant } from '@seoagentmcp/core/queries';
import { localDb } from '@seoagentmcp/db/local';
import { it } from 'vitest';
import { loadContext } from './load.ts';
import type { Data } from './types.ts';

type Label = { site: string; path: string | null; date: string };
const dir = new URL('../fixtures/', import.meta.url);

/** Query text and change titles are private Search Console data, so the snapshot replaces them. */
const anonymize = (d: Data, n: number): Data => ({
  ...d,
  queries: d.queries.map((q, i) => ({ ...q, query: `case${n}-q${i + 1}` })),
  changes: d.changes.map((c) => ({ ...c, title: `${c.kind} change` })),
});

it.skipIf(!process.env.EXPLAIN_SNAPSHOT)(
  'snapshots labeled cases from the local D1',
  async () => {
    const labels: Label[] = JSON.parse(readFileSync(new URL('labels.json', dir), 'utf8'));
    const { db, dispose } = await localDb();
    const out: Data[] = [];
    for (const [n, l] of labels.entries()) {
      const signal = {
        site: l.site,
        path: l.path,
        before: { from: addDays(l.date, -14), to: addDays(l.date, -1) },
        after: { from: l.date, to: addDays(l.date, 13) },
      };
      out.push(anonymize(await loadContext(tenant(db), signal), n));
    }
    writeFileSync(new URL('data.json', dir), `${JSON.stringify(out)}\n`);
    await dispose();
  },
  120_000,
);
