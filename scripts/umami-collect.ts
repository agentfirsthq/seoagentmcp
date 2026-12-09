// pnpm umami-collect --connect: links every Umami website to the site with its domain.
// pnpm umami-collect --site example.com [--from 2026-11-12 --to 2026-11-18] [--write]: pulls those
// days with the UMAMI_* credentials in apps/api/.dev.vars, prints page and referrer totals, and with
// --write stores them in the local D1.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  addDays,
  eachDay,
  parseWebsiteId,
  umamiClient,
  umamiConfig,
  umamiDay,
} from '@seoagentmcp/core';
import {
  collectAnalyticsDay,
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
const env: Record<string, string> = Object.fromEntries(
  readFileSync('apps/api/.dev.vars', 'utf8')
    .split('\n')
    .flatMap((l) => {
      const m = /^(UMAMI_\w+)=(.*)$/.exec(l);
      return m?.[1] ? [[m[1], (m[2] ?? '').replace(/^['"]|['"]$/g, '')]] : [];
    }),
);
const client = (instance: string | null) => umamiClient(umamiConfig(env, instance));

const { db, dispose } = await localDb();
const t = tenant(db);
if (values.connect) {
  const instances = [
    null,
    ...Object.keys(env).flatMap((k) => /^UMAMI_URL_(\w+)$/.exec(k)?.[1]?.toLowerCase() ?? []),
  ];
  const websites = [];
  for (const instance of instances)
    for (const w of await client(instance).websites())
      websites.push({ externalId: instance ? `${instance}:${w.id}` : w.id, domain: w.domain });
  const { linked, unmatched } = await connectAnalytics(t, 'umami', websites);
  console.table(linked.map(({ domain }) => ({ domain })));
  if (unmatched.length) console.log(`no site for: ${unmatched.join(', ')}`);
  await dispose();
  process.exit(0);
}

const source = (await listSources(t, ['umami'])).find((s) => s.domain === values.site);
if (!source?.externalId) throw new Error(`no umami source for --site ${values.site}`);
const { instance, websiteId } = parseWebsiteId(source.externalId);
const umami = client(instance);
const to = values.to ?? addDays(new Date().toISOString().slice(0, 10), -1);
for (const day of eachDay(values.from ?? addDays(to, -6), to)) {
  const got = await umamiDay(umami, websiteId, day);
  const by = (g: string) =>
    got.refs.filter((r) => r.referrerGroup === g).reduce((n, r) => n + r.sessions, 0);
  console.log(
    `${day}  pages ${got.pages.length}  users ${got.pages.reduce((n, p) => n + p.users, 0)}  google ${by('google')}  ai ${by('ai')}`,
  );
  if (values.write)
    console.log(`  wrote ${(await collectAnalyticsDay(t, source, day, got)).rows} rows`);
}
await dispose();
