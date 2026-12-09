// pnpm gsc-collect --site example.com [--from 2026-11-12 --to 2026-11-18] [--write]: pulls site totals
// from Search Console with the service account in apps/api/.dev.vars, compares clicks per day with
// what D1 already holds (the imported snapshot) and fails above 1%. --write then stores the days.
// --index instead runs today's URL inspections and sitemap pull, then prints pages that need work.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  addDays,
  eachDay,
  googleAccessToken,
  type ServiceAccount,
  searchAnalytics,
} from '@seoagentmcp/core';
import {
  collectGscDay,
  collectIndex,
  getIndexProblems,
  gscSiteTotals,
  listGscSources,
  tenant,
} from '@seoagentmcp/core/queries';
import { localDb } from '@seoagentmcp/db/local';

const { values } = parseArgs({
  options: {
    site: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    write: { type: 'boolean', default: false },
    index: { type: 'boolean', default: false },
  },
});
const raw = readFileSync('apps/api/.dev.vars', 'utf8').match(/^GSC_SERVICE_ACCOUNT=(.*)$/m)?.[1];
if (!raw)
  throw new Error('GSC_SERVICE_ACCOUNT=<json on one line> is missing in apps/api/.dev.vars');
const sa = JSON.parse(raw.replace(/^'|'$/g, '')) as ServiceAccount;

const { db, dispose } = await localDb();
const t = tenant(db);
const source = (await listGscSources(t)).find((s) => s.domain === values.site);
if (!source) throw new Error(`no gsc source for --site ${values.site}`);
if (values.index) {
  console.log(await collectIndex(t, source, await googleAccessToken(sa)));
  console.table(await getIndexProblems(t, source.domain));
  await dispose();
  process.exit(0);
}
const to = values.to ?? addDays(new Date().toISOString().slice(0, 10), -3);
const days = eachDay(values.from ?? addDays(to, -6), to);

const token = await googleAccessToken(sa);
const stored = new Map(
  (await gscSiteTotals(t, source.siteId, days)).map((r) => [r.date, r.clicks]),
);
let live = 0;
let had = 0;
for (const day of days) {
  const [row] = await searchAnalytics(token, source.property, day)(['date']);
  const clicks = row?.clicks ?? 0;
  const prior = stored.get(day);
  if (prior !== undefined) {
    live += clicks;
    had += prior;
  }
  console.log(`${day}  gsc ${clicks}  d1 ${prior ?? '- (new, not compared)'}`);
}
const drift = had ? Math.abs(live - had) / had : live ? 1 : 0;
console.log(`days in both: gsc ${live}  d1 ${had}  drift ${(drift * 100).toFixed(2)}%`);
if (values.write)
  for (const day of days) {
    const { rows } = await collectGscDay(
      t,
      source,
      day,
      searchAnalytics(token, source.property, day),
    );
    console.log(`wrote ${day}: ${rows} rows`);
  }
await dispose();
process.exitCode = drift > 0.01 ? 1 : 0;
