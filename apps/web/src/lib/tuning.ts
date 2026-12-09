import type { TUNING_DEFAULTS, Tuning } from '@seoagentmcp/contracts';
import { createServerFn } from '@tanstack/react-start';

export type TuningState = { tuning: Tuning; defaults: typeof TUNING_DEFAULTS; sites: string[] };

/** Null in the fixtures mode, which keeps no settings. */
export const getTuning = createServerFn({ method: 'GET' }).handler(async () => {
  const { env } = await import('cloudflare:workers');
  if (env.DATA_SOURCE !== 'db') return null;
  const { api } = await import('./api.server.ts');
  return (await (await api('/tuning')).json()) as TuningState;
});

export const saveTuning = createServerFn({ method: 'POST' })
  .validator((d: Tuning) => d)
  .handler(async ({ data }) => {
    const { forward } = await import('./api.server.ts');
    const res = await forward('/tuning', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as {
        issues?: { path: (string | number)[]; message: string }[];
      };
      const first = body.issues?.[0];
      throw new Error(
        first ? `${first.path.join('.')}: ${first.message}` : `Not saved (${res.status})`,
      );
    }
  });
