// Node scripts and tests reach the same local D1 as `wrangler dev` and `vite dev`: miniflare state
// under apps/api/.wrangler/state, created by `pnpm db:migrate`.
import type { AnyD1Database } from 'drizzle-orm/d1';
import { getPlatformProxy } from 'wrangler';
import { createDb } from './index.ts';

const api = new URL('../../../apps/api/', import.meta.url).pathname;

export async function localDb() {
  const proxy = await getPlatformProxy<{ DB: AnyD1Database }>({
    configPath: `${api}wrangler.jsonc`,
    persist: { path: `${api}.wrangler/state/v3` },
    remoteBindings: false,
  });
  return { db: createDb(proxy.env.DB), d1: proxy.env.DB, dispose: proxy.dispose };
}
