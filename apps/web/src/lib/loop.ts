import { createServerFn } from '@tanstack/react-start';

export type LoopRunner = {
  domain: string;
  url: string;
  hasToken: boolean;
  lastDispatchAt: string | null;
  lastError: string | null;
};

export type LoopTemplate = { workflow: string; routine: string; prompt: string };

const call = async (path: string, init?: RequestInit) => {
  const { forward } = await import('./api.server.ts');
  const res = await forward(`/loop${path}`, init);
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as { message?: string } | null;
  throw new Error(body?.message ?? `The request failed (${res.status}).`);
};
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

/** Null in the fixtures mode, which has no runner to wake. */
export const getLoop = createServerFn({ method: 'GET' }).handler(async () => {
  const { env } = await import('cloudflare:workers');
  if (env.DATA_SOURCE !== 'db') return null;
  return ((await (await call('')).json()) as { runners: LoopRunner[] }).runners;
});

export const saveRunner = createServerFn({ method: 'POST' })
  .validator((d: { domain: string; url: string; token: string | null }) => d)
  .handler(async ({ data }) => {
    const { domain, ...body } = data;
    await call(`/runners/${encodeURIComponent(domain)}`, json('PUT', body));
  });

export const removeRunner = createServerFn({ method: 'POST' })
  .validator((d: { domain: string }) => d)
  .handler(async ({ data }) => {
    await call(`/runners/${encodeURIComponent(data.domain)}`, { method: 'DELETE' });
  });

export const buildTemplate = createServerFn({ method: 'POST' })
  .validator(
    (d: {
      site: string;
      agent: 'claude' | 'codex';
      automerge: boolean;
      ci: string;
      author: string;
    }) => d,
  )
  .handler(
    async ({ data }) =>
      (await (await call('/template', json('POST', data))).json()) as LoopTemplate,
  );
