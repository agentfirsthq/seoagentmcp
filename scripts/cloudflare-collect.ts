// pnpm cloudflare-collect --connect: links every zone of CF_ANALYTICS_TOKEN to the site with its domain.
// pnpm cloudflare-collect --site example.com [--from 2026-11-12 --to 2026-11-18] [--write]: pulls
// AI crawler requests for those days, prints totals per category, and with --write stores them.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { addDays, cloudflareClient, cloudflareToken, eachDay } from '@seoagentmcp/core';
import {
  collectCrawlerDay,
  connectAnalytics,
  listSources,
  tenant,
} from '@seoagentmcp/core/queries';
import { localDb } from '@seoagentmcp/db/local';

const { values } = parseArgs({
  options: {
    site: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    write: { type: 'boolean', default: false },
    connect: { type: 'boolean', default: false },
  },
});
const token = /^CF_ANALYTICS_TOKEN=(.*)$/m.exec(readFileSync('apps/api/.dev.vars', 'utf8'))?.[1];
const client = cloudflareClient(
  cloudflareToken({ CF_ANALYTICS_TOKEN: token?.replace(/^['"]|['"]$/g, '') }),
);

const { db, dispose } = await localDb();
const t = tenant(db);
if (values.connect) {
  const zones = (await client.zones()).map((z) => ({ externalId: z.id, domain: z.domain }));
  const { linked, unmatched } = await connectAnalytics(t, 'cloudflare', zones);
  console.table(linked.map(({ domain }) => ({ domain })));
  if (unmatched.length) console.log(`no site for: ${unmatched.join(', ')}`);
  await dispose();
  process.exit(0);
}

const source = (await listSources(t, ['cloudflare'])).find((s) => s.domain === values.site);
if (!source?.externalId) throw new Error(`no cloudflare source for --site ${values.site}`);
const to = values.to ?? addDays(new Date().toISOString().slice(0, 10), -1);
for (const day of eachDay(values.from ?? addDays(to, -6), to)) {
  const rows = await client.crawlerDay(source.externalId, day);
  const by = (c: string) =>
    rows.filter((r) => r.category === c).reduce((n, r) => n + r.requests, 0);
  console.log(
    `${day}  paths ${new Set(rows.map((r) => r.path)).size}  user ${by('user')}  index ${by('index')}  training ${by('training')}`,
  );
  if (values.write)
    console.log(`  wrote ${(await collectCrawlerDay(t, source, day, rows)).rows} rows`);
}
await dispose();
