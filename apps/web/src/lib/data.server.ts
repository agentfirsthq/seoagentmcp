import type { DataSource } from '@seoagentmcp/contracts';
import type { Scenario } from './data';

export async function serverSource(s: Scenario): Promise<DataSource> {
  const { env } = await import('cloudflare:workers');
  const ds: DataSource =
    env.DATA_SOURCE === 'db'
      ? (await import('./db-source.ts')).dbSource((await import('./api.server.ts')).forward)
      : (await import('@seoagentmcp/contracts/fixtures')).fixtures;
  if (s === 'ok') return ds;
  return new Proxy(ds, {
    // `then` must stay undefined: this Proxy is returned from an async function, and a thenable would be awaited forever.
    get: (target, m: keyof DataSource | 'then') =>
      m === 'then'
        ? undefined
        : async (...a: unknown[]) => {
            if (s === 'error') throw new Error('Data source unavailable');
            if (m === 'getBudget') return (target[m] as (...x: unknown[]) => unknown)(...a);
            return m.startsWith('list') ? [] : null;
          },
  });
}
