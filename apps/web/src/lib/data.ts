import type { DataSource } from '@seoagentmcp/contracts';
import { createServerFn } from '@tanstack/react-start';

/**
 * Screens read through `source()`: a typed DataSource whose calls run on the server, so the
 * fixtures and the api client never ship to the browser. `DATA_SOURCE=db` reads /api/*.
 * `?ds=empty` and `?ds=error` force the empty and error states for review and screenshots.
 */
export type Scenario = 'ok' | 'empty' | 'error';
type Call = { m: keyof DataSource; a: unknown[] };
type Result = { v: object | null } | { e: string };

const run = createServerFn({ method: 'POST' })
  .validator((d: { calls: Call[]; s: Scenario }) => d)
  .handler(async ({ data }): Promise<Result[]> => {
    const ds = await (await import('./data.server.ts')).serverSource(data.s);
    return Promise.all(
      data.calls.map(async ({ m, a }): Promise<Result> => {
        try {
          const fn = ds[m] as (...x: unknown[]) => Promise<object | null>;
          return { v: await fn.apply(ds, a) };
        } catch (err) {
          return { e: err instanceof Error ? err.message : String(err) };
        }
      }),
    );
  });

type Pending = Call & { resolve: (v: unknown) => void; reject: (e: Error) => void };
const queues = new Map<Scenario, Pending[]>();

function send(s: Scenario, batch: Pending[]) {
  run({ data: { calls: batch.map(({ m, a }) => ({ m, a })), s } }).then(
    (res) =>
      batch.forEach((p, i) => {
        const r = res[i];
        if (r && 'v' in r) p.resolve(r.v);
        else p.reject(new Error(r?.e ?? 'No response'));
      }),
    (err: Error) => {
      for (const p of batch) p.reject(err);
    },
  );
}

// A screen's loaders fire their calls in the same tick, so they travel as one request. The server
// never batches: requests share the isolate, and a batch runs under one request's cookies.
function enqueue(s: Scenario, m: keyof DataSource, a: unknown[]) {
  return new Promise((resolve, reject) => {
    const p = { m, a, resolve, reject };
    if (typeof window === 'undefined') return send(s, [p]);
    const q = queues.get(s);
    if (q) return void q.push(p);
    queues.set(s, [p]);
    setTimeout(() => {
      const batch = queues.get(s) ?? [p];
      queues.delete(s);
      send(s, batch);
    }, 0);
  });
}

export const scenarioOf = (search: { ds?: unknown }): Scenario =>
  search.ds === 'empty' || search.ds === 'error' ? search.ds : 'ok';

export const source = (search: { ds?: unknown } = {}): DataSource => {
  const s = scenarioOf(search);
  return new Proxy({} as DataSource, {
    get:
      (_, m) =>
      async (...a: unknown[]) => {
        const picked = typeof a[0] === 'string' && a[0].includes(',') ? a[0].split(',') : null;
        if (!picked || !String(m).startsWith('list')) return enqueue(s, m as keyof DataSource, a);
        const rows = await enqueue(s, m as keyof DataSource, [null, ...a.slice(1)]);
        return (rows as { site: string }[]).filter((r) => picked.includes(r.site));
      },
  });
};

/** Search params shared by list screens: `?site=a.com,b.com` filters by domains, `?ds=` picks a scenario. */
export type ListSearch = { site?: string; ds?: Scenario };
export const pickedSites = (site?: string) => (site ? site.split(',') : []);

export const listSearch = (s: Record<string, unknown>): ListSearch => {
  const ds = scenarioOf(s);
  return {
    ...(typeof s.site === 'string' && s.site ? { site: s.site } : {}),
    ...(ds === 'ok' ? {} : { ds }),
  };
};
