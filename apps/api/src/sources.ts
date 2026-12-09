import { GscProperty } from '@seoagentmcp/contracts';
import {
  addDays,
  bingClient,
  bingKey,
  cruxClient,
  cruxKey,
  GSC_LAG_DAYS,
  ga4Properties,
  groupGscSites,
  gscTotals,
  listGscSites,
  umamiClient,
  umamiConfig,
} from '@seoagentmcp/core';
import * as q from '@seoagentmcp/core/queries';
import { cloudflareFor, ga4Token, gscToken } from './collect.ts';

export const backfill = async (env: Env, sourceId: string) =>
  (await env.BACKFILL.create({ id: `backfill-${sourceId}-${Date.now()}`, params: { sourceId } }))
    .id;

type Linkable = { externalId: string; domain: string };

async function link(
  env: Env,
  t: q.Tenant,
  kind: 'umami' | 'cloudflare' | 'bing' | 'crux' | 'ga4',
  found: Linkable[],
) {
  const { linked, unmatched } = await q.connectAnalytics(t, kind, found);
  const sources = [];
  for (const s of linked)
    sources.push({ domain: s.domain, source: s.id, workflow: await backfill(env, s.id) });
  return { sources, unmatched };
}

/** Links every website of the configured Umami instances to the site with its domain. */
export async function connectUmami(workerEnv: Env, t: q.Tenant) {
  const env = workerEnv as unknown as Record<string, unknown>;
  const instances = [
    null,
    ...Object.keys(env).flatMap((k) => /^UMAMI_URL_(\w+)$/.exec(k)?.[1]?.toLowerCase() ?? []),
  ];
  const websites: Linkable[] = [];
  for (const instance of instances)
    for (const w of await umamiClient(umamiConfig(env, instance)).websites())
      websites.push({ externalId: instance ? `${instance}:${w.id}` : w.id, domain: w.domain });
  return link(workerEnv, t, 'umami', websites);
}

export async function connectCloudflare(env: Env, t: q.Tenant) {
  const zones = await cloudflareFor(env).zones();
  const found = zones.map((z) => ({ externalId: z.id, domain: z.domain }));
  return link(env, t, 'cloudflare', found);
}

export async function connectBing(env: Env, t: q.Tenant) {
  const found = await bingClient(bingKey(env as unknown as Record<string, unknown>)).sites();
  return link(env, t, 'bing', found);
}

export async function connectCrux(env: Env, t: q.Tenant) {
  await cruxClient(cruxKey(env as unknown as Record<string, unknown>)).check();
  const sites = await q.listSites(t);
  return link(
    env,
    t,
    'crux',
    sites.map((s) => ({ externalId: `https://${s.domain}`, domain: s.domain })),
  );
}

export async function connectGa4(env: Env, t: q.Tenant) {
  return link(env, t, 'ga4', await ga4Properties(await ga4Token(env, t)));
}

export async function gscProperties(env: Env, t: q.Tenant) {
  const token = await gscToken(env, t);
  const sites = groupGscSites(await listGscSites(token));
  const added = new Set((await q.listGscSources(t)).map((s) => s.domain));
  const to = addDays(new Date().toISOString().slice(0, 10), -GSC_LAG_DAYS);
  const from = addDays(to, -27);
  const rows = await Promise.all(
    sites.map(async (s) => {
      const { clicks, impressions } = await gscTotals(token, s.property, from, to);
      return { ...s, clicks_28d: clicks, impressions_28d: impressions, added: added.has(s.domain) };
    }),
  );
  return GscProperty.array().parse(
    rows.sort((a, b) => b.clicks_28d - a.clicks_28d || b.impressions_28d - a.impressions_28d),
  );
}

/** Null when one of the properties is not among those Search Console returns. */
export async function connectGsc(env: Env, t: q.Tenant, properties: string[]) {
  const wanted = new Set(properties);
  const sites = groupGscSites(await listGscSites(await gscToken(env, t)));
  const chosen = sites.filter((s) => wanted.has(s.property));
  if (chosen.length !== wanted.size) return null;
  const sources = [];
  for (const s of chosen) {
    const id = await q.addGscSite(t, s.domain, s.property);
    sources.push({ domain: s.domain, source: id, workflow: await backfill(env, id) });
  }
  return sources;
}
